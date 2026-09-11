"""T053 — quickstart US5 품질 루프 시나리오의 로컬 리허설 (FR-013·028·029·030, SC-008).

T072 방식 그대로다: 실제 PostgreSQL(임시 스키마 + 001 schema.sql + 48종목 시드)에
`process_partition`(ai-batch)과 `report.run.run`(report-generate)을 **실제 코드**로 돌리고,
임베딩만 결정적 가짜 인코더, LLM만 목으로 바꾼다.

| quickstart 시나리오 | 여기서 확인하는 것 |
| --- | --- |
| 블랙리스트 | 등록 → 다음 배치 대표 키워드·`topic_keyword`에서 소멸 |
| 재현성 | 같은 입력·시드 2회 → `topics` Parquet 행 동일, PG 고아 삭제 0 |
| 프롬프트 버전 | 프롬프트 파일 변경 → 기존 행 4필드 불변, 새 토픽만 새 버전 |
| QA(FR-029) | 고의 중복 주입 → `pipeline_qa_violations` ≥ 1 방출. Grafana 표시는 pm |
| 지표 방출 | ai-batch 7개 지표가 emit으로 나간다. report-generate 사용량 방출은 실 호출 경로라 pm |

quickstart의 다섯째 "캐시(FR-019)"는 GMS 경유에서 캐싱이 동작하지 않아 지표 자체가
삭제됐다(`common/metrics.py`) — 리허설 대상에서 빠지고 지표 방출 확인으로 대체한다.
"""

import shutil
from datetime import date, timedelta
from pathlib import Path

import pytest

pytest.importorskip("pyarrow")
psycopg = pytest.importorskip("psycopg")

from batch.persist import read_topics_parquet  # noqa: E402
from batch.run import process_partition  # noqa: E402
from common import config, metrics  # noqa: E402
from report import run as report  # noqa: E402
from tests.test_run_partition import (  # noqa: E402
    DICT_DIR,
    FakeEncoder,
    _macro_rows,
    generate,
    write_raw_news_partitions,
)

pytestmark = pytest.mark.integration

COUNTRY = "us"
DAY2 = "2026-08-28"
DAY1 = str(date.fromisoformat(DAY2) - timedelta(days=1))


@pytest.fixture
def us5(tmp_path, pg_dsn, monkeypatch):
    """raw/news 2일치 + macro_daily 적재, 배치·리포트가 임시 스키마를 보게 PG_DSN 주입."""
    monkeypatch.setattr(config, "PG_DSN", pg_dsn)
    monkeypatch.setattr(config, "PUSHGATEWAY_URL", "")
    warehouse = tmp_path / "wh"
    monkeypatch.setattr(config, "WAREHOUSE_ROOT", str(warehouse))  # report-generate가 읽는다
    mock = generate(tmp_path / "mock", days=2, end=DAY2)
    dates = write_raw_news_partitions(warehouse, mock, [COUNTRY])
    assert {DAY1, DAY2} <= dates
    with psycopg.connect(pg_dsn) as conn, conn.cursor() as cur:
        cur.executemany(
            "INSERT INTO macro_daily (variable, obs_date, value, change_pct) "
            "VALUES (%s, %s, 1.0, %s)",
            [(r["variable"], r["obs_date"], r["change_pct"])
             for r in _macro_rows(date.fromisoformat(DAY2))],
        )
        conn.commit()
    return warehouse


def _batch(warehouse: Path, day: str) -> dict:
    return process_partition(
        COUNTRY, day, str(warehouse), str(DICT_DIR), None, encoder=FakeEncoder()
    )


def _reset_partition(warehouse: Path, day: str) -> None:
    """`_SUCCESS`를 지워 같은 파티션을 "다음 배치"처럼 다시 돌릴 수 있게 한다."""
    shutil.rmtree(warehouse / "topics" / f"country={COUNTRY}" / f"date={day}")


def _query(dsn: str, sql: str, params=()) -> list[tuple]:
    with psycopg.connect(dsn) as conn, conn.cursor() as cur:
        cur.execute(sql, params)
        return cur.fetchall()


# ── 1. 블랙리스트 (FR-013) ─────────────────────────────────────


def test_blacklisted_keyword_disappears_in_next_batch(us5, pg_dsn):
    first = _batch(us5, DAY2)
    assert first["topics"] > 0
    topics = read_topics_parquet(str(us5), COUNTRY, DAY2)
    term = topics[0]["rep_keywords"][0][0]
    assert _query(pg_dsn, "SELECT count(*) FROM topic_keyword tk JOIN keyword k "
                  "ON k.id = tk.keyword_id WHERE k.term = %s", (term,))[0][0] > 0

    with psycopg.connect(pg_dsn) as conn, conn.cursor() as cur:
        cur.execute("INSERT INTO keyword_blacklist (term, reason) VALUES (%s, '리허설')", (term,))
        conn.commit()
    _reset_partition(us5, DAY2)
    _batch(us5, DAY2)

    reps = {t for topic in read_topics_parquet(str(us5), COUNTRY, DAY2)
            for t, _ in topic["rep_keywords"]}
    assert term not in reps, "블랙리스트 등록 후에도 대표 키워드에 남았다 (FR-013)"
    assert _query(pg_dsn, "SELECT count(*) FROM topic_keyword tk JOIN keyword k "
                  "ON k.id = tk.keyword_id WHERE k.term = %s", (term,))[0][0] == 0


# ── 2. 재현성 (SC-008) ─────────────────────────────────────────


def test_same_seed_rerun_has_zero_diff(us5, pg_dsn, caplog):
    _batch(us5, DAY2)
    first = read_topics_parquet(str(us5), COUNTRY, DAY2)
    rows_before = _query(pg_dsn, "SELECT cluster_id, industry, confidence FROM topic "
                                 "ORDER BY cluster_id, industry")

    _reset_partition(us5, DAY2)
    with caplog.at_level("INFO", logger="ai-batch"):
        _batch(us5, DAY2)

    assert read_topics_parquet(str(us5), COUNTRY, DAY2) == first, "topics Parquet diff ≠ 0"
    assert _query(pg_dsn, "SELECT cluster_id, industry, confidence FROM topic "
                          "ORDER BY cluster_id, industry") == rows_before
    assert "고아 topic 정리: 0건 삭제" in caplog.text


# ── 3. 프롬프트 버전 (FR-018·028) ──────────────────────────────


def test_prompt_change_leaves_existing_titles_intact(us5, pg_dsn, tmp_path, monkeypatch):
    _batch(us5, DAY1)
    _batch(us5, DAY2)
    report.run(DAY1, mock=True, countries=[COUNTRY])
    v1 = report.prompt_version()
    day1_before = _query(pg_dsn, "SELECT cluster_id, title, summary, prompt_version, generated_at "
                                 "FROM topic WHERE occurred_on = %s AND title IS NOT NULL "
                                 "ORDER BY cluster_id, industry", (DAY1,))
    assert day1_before and {r[3] for r in day1_before} == {v1}

    # 프롬프트 수정 = 파일 내용 변경 → 해시가 바뀐다
    new_prompt = tmp_path / "topic_report_v2.md"
    new_prompt.write_text(report.PROMPT_PATH.read_text(encoding="utf-8") + "\n(v2)\n",
                          encoding="utf-8")
    monkeypatch.setattr(report, "PROMPT_PATH", new_prompt)
    v2 = report.prompt_version()
    assert v2 != v1

    report.run(DAY1, mock=True, countries=[COUNTRY])  # 같은 날 재실행 — 이미 정식 제목
    report.run(DAY2, mock=True, countries=[COUNTRY])  # 새 토픽

    assert _query(pg_dsn, "SELECT cluster_id, title, summary, prompt_version, generated_at "
                          "FROM topic WHERE occurred_on = %s AND title IS NOT NULL "
                          "ORDER BY cluster_id, industry", (DAY1,)) == day1_before
    day2_versions = {r[0] for r in _query(
        pg_dsn, "SELECT prompt_version FROM topic WHERE occurred_on = %s AND title IS NOT NULL",
        (DAY2,))}
    assert day2_versions == {v2}


# ── 4·5. QA 위반 · 지표 방출 (FR-029·030) ──────────────────────


@pytest.fixture
def emitted(monkeypatch):
    """`metrics.emit` 호출을 기록한다 — 실제 방출(log 경로)도 그대로 일어난다."""
    calls: list[tuple[str, dict, dict]] = []
    original = metrics.emit

    def record(job, values, labels=None, by_reason=None):
        calls.append((job, values, labels or {}))
        return original(job, values, labels, by_reason)

    monkeypatch.setattr(metrics, "emit", record)
    return calls


def test_qa_violation_is_emitted_when_duplicate_injected(us5, emitted, monkeypatch):
    """고의 중복 주입 — 같은 cluster_id 토픽을 하나 더 끼워 넣으면 `dup` 위반이 잡혀야 한다."""
    import batch.run as batch_run

    original = batch_run.run_partition

    def duplicated(*args, **kwargs):
        topics, doc_counts, aliases = original(*args, **kwargs)
        return topics + [dict(topics[0])], doc_counts, aliases

    monkeypatch.setattr(batch_run, "run_partition", duplicated)
    _batch(us5, DAY2)

    ai_batch = [v for job, v, _ in emitted if job == "ai-batch"]
    assert len(ai_batch) == 1
    assert ai_batch[0][metrics.QA_VIOLATIONS] >= 1


def test_batch_emits_quality_metrics_and_mock_report_titles_all(us5, pg_dsn, emitted):
    _batch(us5, DAY2)
    report.run(DAY2, mock=True, countries=[COUNTRY])

    jobs = {job: (values, labels) for job, values, labels in emitted}
    values, labels = jobs["ai-batch"]
    assert set(values) == {
        metrics.BATCH_DURATION_SECONDS, metrics.CLUSTER_NOISE_RATIO,
        metrics.INDUSTRY_COVERAGE_RATIO, metrics.COUNTRY_INDUSTRY_CELL_RATIO,
        metrics.INDUSTRY_TERM_RETENTION_RATIO, metrics.MEDIA_EXCLUDED_ENTITIES,
        metrics.QA_VIOLATIONS,
    }
    assert labels == {"country": COUNTRY, "date": DAY2}
    assert 0.0 <= values[metrics.CLUSTER_NOISE_RATIO] <= 1.0

    # report-generate는 목 경로에서 사용량을 방출하지 않는다(`_emit_usage`는 실 호출 안).
    # 대신 결과로 확인한다 — 목 LLM은 근거 ID를 입력에서 고르므로 라벨 토픽 전부 정식 제목.
    assert "report-generate" not in jobs
    untitled, titled = _query(
        pg_dsn,
        "SELECT count(*) FILTER (WHERE title IS NULL), count(*) FILTER (WHERE title IS NOT NULL) "
        "FROM topic WHERE occurred_on = %s AND industry IS NOT NULL", (DAY2,),
    )[0]
    assert titled > 0 and untitled == 0
