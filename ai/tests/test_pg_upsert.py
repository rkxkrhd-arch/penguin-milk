"""T016 통합 테스트 — data-model.md §2 upsert 규약 (실제 PostgreSQL 필요).

실행: PG_DSN 환경 변수 + `pytest -m integration`
스키마는 매 실행 임시 스키마에 specs/001-foundation/schema.sql을 적용해 격리한다.
"""

import os
import pathlib
import uuid
from datetime import UTC, date

import pytest

psycopg = pytest.importorskip("psycopg")
pytest.importorskip("pyarrow")  # batch.persist가 모듈 수준에서 import

from batch import persist  # noqa: E402
from common import pg  # noqa: E402

pytestmark = pytest.mark.integration

SCHEMA_SQL = pathlib.Path(__file__).parents[2] / "specs" / "001-foundation" / "schema.sql"


@pytest.fixture
def conn():
    dsn = os.environ.get("PG_DSN")
    if not dsn:
        pytest.skip("PG_DSN 없음 — data 프로파일에서 실행")
    schema = f"t007_{uuid.uuid4().hex[:8]}"
    # `search_path`에 **public을 함께** 둔다. 테이블은 임시 스키마에 만들되(앞에 있으니
    # 그쪽이 이긴다) `pg_trgm`의 `gin_trgm_ops`는 확장이 설치된 스키마에서 찾아야 한다.
    #
    # 임시 스키마만 두면 **확장이 미리 없는 DB에서만 통과한다** — 그때는
    # `CREATE EXTENSION`이 search_path의 임시 스키마에 확장을 만들어 우연히 보인다.
    # 실서버처럼 `public`에 이미 설치돼 있으면 `IF NOT EXISTS`가 건너뛰고
    # `operator class "gin_trgm_ops" does not exist`로 8건 전부 깨진다
    # (2026-09-03 관통 검증에서 실제로 겪었다).
    path = f"{schema}, public"
    with psycopg.connect(dsn) as c:
        with c.cursor() as cur:
            cur.execute(f"CREATE SCHEMA {schema}")
            cur.execute(f"SET search_path TO {path}")
            cur.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm")
            cur.execute(SCHEMA_SQL.read_text(encoding="utf-8"))
        c.commit()
        with c.cursor() as cur:
            cur.execute(f"SET search_path TO {path}")
            yield cur
        c.rollback()
        with c.cursor() as cur:
            cur.execute(f"DROP SCHEMA {schema} CASCADE")
        c.commit()


def _topic_row(**over):
    row = {
        "cluster_id": "abc123def4567890",
        "country_code": "us",
        "occurred_on": date(2026, 8, 28),
        "industry": "semiconductor",
        "direction": "down",
        "impact": "direct",
        "confidence": 0.45,
        "title": None,
        "summary": None,
        "prompt_version": None,
        "generated_at": None,
    }
    row.update(over)
    return row


def test_topic_rerun_is_idempotent(conn):
    id1 = pg.upsert_topic(conn, _topic_row())
    id2 = pg.upsert_topic(conn, _topic_row(confidence=0.5))
    assert id1 == id2  # 같은 (cluster_id, industry) = 같은 행 (SC-008, 002 핀 안정)


def test_title_preserved_after_official_generation(conn):
    from datetime import datetime

    now = datetime.now(UTC)
    pg.upsert_topic(conn, _topic_row(title="정식 제목", summary="요약",
                                     prompt_version="v1+aaaa", generated_at=now))
    # 파티션 재실행이 폴백(title=None)으로 다시 upsert해도 정식 제목은 불변 (FR-018, SC-012)
    tid = pg.upsert_topic(conn, _topic_row())
    conn.execute("SELECT title, prompt_version FROM topic WHERE id = %s", (tid,))
    title, pv = conn.fetchone()
    assert title == "정식 제목" and pv == "v1+aaaa"


def test_multi_industry_same_cluster(conn):
    a = pg.upsert_topic(conn, _topic_row())
    b = pg.upsert_topic(conn, _topic_row(industry="auto", direction="up", impact="indirect"))
    assert a != b  # 다중 업종 = 같은 cluster_id로 행 복수 (007 엣지, 001 결정)


def _seed_topic_with_children(cur, cluster_id, **over):
    """topic 한 행 + topic_article·topic_keyword 자식 각 1건. 반환: topic.id."""
    tid = pg.upsert_topic(cur, _topic_row(cluster_id=cluster_id, **over))
    cur.execute(
        "INSERT INTO topic_article (topic_id, article_key, title, source, published_at, url) "
        "VALUES (%s, %s, '기사', 'src', now(), %s) ON CONFLICT DO NOTHING",
        (tid, f"https://x.test/{cluster_id}", f"https://x.test/{cluster_id}"),
    )
    kid = pg.upsert_keyword(cur, {"term": f"kw-{cluster_id}", "lang": "en", "term_jamo": None,
                                  "first_seen_on": date(2026, 8, 28), "doc_freq": 1})
    cur.execute(
        "INSERT INTO topic_keyword (topic_id, keyword_id, weight) VALUES (%s, %s, 1.0) "
        "ON CONFLICT DO NOTHING",
        (tid, kid),
    )
    return tid


def test_orphan_delete_zero_on_same_set(conn):
    # 같은 집합 재적재 = 삭제 0건 (SC-008 멱등 불변, S15P21E103-130)
    _seed_topic_with_children(conn, "c1")
    _seed_topic_with_children(conn, "c2", industry="auto")
    deleted = persist.delete_orphan_topics(conn, "us", date(2026, 8, 28), ["c1", "c2"])
    assert deleted == 0
    conn.execute("SELECT count(*) FROM topic")
    assert conn.fetchone()[0] == 2


def test_orphan_delete_removes_missing_cluster_and_children(conn):
    from datetime import datetime

    keep = _seed_topic_with_children(conn, "c1")
    # 남는 군집엔 정식 제목 — 삭제가 FR-018 보존을 건드리지 않는지 확인
    pg.upsert_topic(conn, _topic_row(cluster_id="c1", title="정식 제목", summary="s",
                                     prompt_version="v1+aaaa",
                                     generated_at=datetime.now(UTC)))
    gone = _seed_topic_with_children(conn, "c2", industry="auto")

    deleted = persist.delete_orphan_topics(conn, "us", date(2026, 8, 28), ["c1"])
    assert deleted == 1
    for table in ("topic_article", "topic_keyword"):
        conn.execute(f"SELECT count(*) FROM {table} WHERE topic_id = %s", (gone,))
        assert conn.fetchone()[0] == 0  # FK ON DELETE CASCADE
    conn.execute("SELECT count(*) FROM topic WHERE id = %s", (gone,))
    assert conn.fetchone()[0] == 0
    conn.execute("SELECT title FROM topic WHERE id = %s", (keep,))
    assert conn.fetchone()[0] == "정식 제목"


def test_orphan_delete_applies_to_unlabeled_rows(conn):
    # 라벨 NULL(미노출) 행도 같은 규칙으로 정리
    gone = _seed_topic_with_children(conn, "c3", industry=None, direction=None,
                                     impact=None, confidence=None)
    deleted = persist.delete_orphan_topics(conn, "us", date(2026, 8, 28), ["other"])
    assert deleted == 1
    conn.execute("SELECT count(*) FROM topic_keyword WHERE topic_id = %s", (gone,))
    assert conn.fetchone()[0] == 0


def test_keyword_doc_freq_accumulates(conn):
    k1 = pg.upsert_keyword(conn, {"term": "반도체", "lang": "ko", "term_jamo": "ㅂㅏㄴㄷㅗㅊㅔ",
                                  "first_seen_on": date(2026, 8, 28), "doc_freq": 3})
    k2 = pg.upsert_keyword(conn, {"term": "반도체", "lang": "ko", "term_jamo": None,
                                  "first_seen_on": date(2026, 8, 20), "doc_freq": 2})
    assert k1 == k2
    conn.execute("SELECT doc_freq, first_seen_on, term_jamo FROM keyword WHERE id = %s", (k1,))
    freq, first, jamo = conn.fetchone()
    assert freq == 5 and first == date(2026, 8, 20) and jamo == "ㅂㅏㄴㄷㅗㅊㅔ"


def test_keyword_related_full_replace(conn):
    ka = pg.upsert_keyword(conn, {"term": "a", "lang": "en", "term_jamo": None,
                                  "first_seen_on": date(2026, 8, 28), "doc_freq": 1})
    kb = pg.upsert_keyword(conn, {"term": "b", "lang": "en", "term_jamo": None,
                                  "first_seen_on": date(2026, 8, 28), "doc_freq": 1})
    pg.replace_keyword_related(conn, [{"keyword_id": ka, "related_keyword_id": kb,
                                       "score": 0.9, "rank": 1}])
    pg.replace_keyword_related(conn, [{"keyword_id": kb, "related_keyword_id": ka,
                                       "score": 0.8, "rank": 1}])
    conn.execute("SELECT count(*) FROM keyword_related")
    assert conn.fetchone()[0] == 1  # 누적이 아니라 교체 (FR-012)
