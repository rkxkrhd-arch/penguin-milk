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

from common import pg  # noqa: E402

pytestmark = pytest.mark.integration

SCHEMA_SQL = pathlib.Path(__file__).parents[2] / "specs" / "001-foundation" / "schema.sql"


@pytest.fixture
def conn():
    dsn = os.environ.get("PG_DSN")
    if not dsn:
        pytest.skip("PG_DSN 없음 — data 프로파일에서 실행")
    schema = f"t007_{uuid.uuid4().hex[:8]}"
    with psycopg.connect(dsn) as c:
        with c.cursor() as cur:
            cur.execute(f"CREATE SCHEMA {schema}")
            cur.execute(f"SET search_path TO {schema}")
            cur.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm")
            cur.execute(SCHEMA_SQL.read_text(encoding="utf-8"))
        c.commit()
        with c.cursor() as cur:
            cur.execute(f"SET search_path TO {schema}")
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
