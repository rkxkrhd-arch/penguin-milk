"""제목 단계가 끝난 국가 × 날짜에만 완료 기록을 남긴다 (T011, 009 FR-008 · plan R7).

네트워크도 PostgreSQL도 없이 돈다 — 커서를 가짜로 세우고 `report.run`이 무엇을 쓰는지만 본다.
표 자체의 제약과 멱등은 `test_news_day_status.py`(integration)가 본다.

**완료 판정의 분모는 "업종 라벨이 있는 행"이다**(FR-015). 라벨 없는 군집은 애초에 제목 대상이
아니라 `title IS NULL`로 남으므로, 그것까지 세면 완료가 영영 오지 않는다. 1일치 E2E에서
2026-07-15 토픽 행 331건 중 82건이 여기에 해당했다.
"""

import pytest

from report import run as report_run

DAY = "2026-07-15"
COUNTRY = "us"


class _Cur:
    """제목 없는 군집 목록과 라벨 진척 두 값을 돌려주는 최소 커서.

    `labeled` = (제목 대상 중 제목이 없는 수, 제목 대상 수).
    """

    def __init__(self, pending, labeled):
        self._pending = pending
        self._labeled = labeled
        self.updates = 0
        self.day_status_rows = []
        self._next_one = None

    def execute(self, sql, params=None):
        head = sql.lstrip().upper()
        if "NEWS_DAY_STATUS" in head:
            self.day_status_rows.append(dict(params))
        elif head.startswith("UPDATE"):
            self.updates += 1
        elif "FILTER (WHERE TITLE IS NULL)" in head:
            self._next_one = self._labeled

    def fetchall(self):
        return [(c,) for c in self._pending]

    def fetchone(self):
        return self._next_one

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


class _Conn:
    def __init__(self, cur):
        self._cur = cur
        self.commits = 0

    def cursor(self):
        return self._cur

    def commit(self):
        self.commits += 1

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def _wire(monkeypatch, pending, labeled, parquet_clusters=(), topics_complete=True):
    cur = _Cur(pending, labeled)
    monkeypatch.setattr(report_run.pg, "connect", lambda dsn: _Conn(cur))
    monkeypatch.setattr(report_run.config, "PG_DSN", "postgresql://x/y")
    monkeypatch.setattr(report_run, "is_complete", lambda *a: topics_complete)
    monkeypatch.setattr(
        report_run,
        "read_topics_parquet",
        lambda *a: [
            {
                "cluster_id": c,
                "industry_labels": [{"industry": "semiconductor"}],
                "article_keys": ["https://a.example/1"],
                "rep_keywords": [("반도체", 1.0)],
            }
            for c in parquet_clusters
        ],
    )
    monkeypatch.setattr(
        report_run,
        "read_raw_news_parquet",
        lambda *a: {"https://a.example/1": {"title": "제목", "summary": ""}},
    )
    return cur


def test_records_when_every_labeled_topic_has_a_title(monkeypatch):
    """제목이 다 붙은 날을 다시 돌리면 완료 기록이 남는다 — 재실행이 기록을 만든다."""
    cur = _wire(monkeypatch, pending=[], labeled=(0, 188), parquet_clusters=["c1"])

    report_run.run(DAY, mock=True, countries=[COUNTRY])

    assert len(cur.day_status_rows) == 1
    row = cur.day_status_rows[0]
    assert row["country_code"] == COUNTRY
    assert row["occurred_on"] == DAY
    assert row["topic_count"] == 188
    assert row["completed_at"] is not None


def test_records_a_day_that_produced_no_topic(monkeypatch):
    """토픽이 0건이어도 끝났으면 기록한다 — 이 행이 있어야 미백필과 구분된다(SC-005)."""
    cur = _wire(monkeypatch, pending=[], labeled=(0, 0), parquet_clusters=[])

    report_run.run(DAY, mock=True, countries=[COUNTRY])

    assert len(cur.day_status_rows) == 1
    assert cur.day_status_rows[0]["topic_count"] == 0


def test_no_record_while_titles_are_still_missing(monkeypatch):
    """제목이 2건 비어 있으면 기록하지 않는다.

    1일치 E2E에서 재개 실행이 종료코드 0으로 끝났는데 라벨 군집 194개 중 2개가 제목 없이
    남아 있었다. **"`report.run`이 0으로 끝났는가"가 아니라 "제목이 다 붙었는가"가 기준이다.**
    """
    cur = _wire(monkeypatch, pending=[], labeled=(2, 194), parquet_clusters=["c1"])

    report_run.run(DAY, mock=True, countries=[COUNTRY])

    assert cur.day_status_rows == []


def test_no_record_when_the_topics_partition_is_absent(monkeypatch):
    """산출물이 없는 날은 손대지 않는다 — 행이 없어야 미백필로 읽힌다."""
    cur = _wire(monkeypatch, pending=[], labeled=(0, 0), topics_complete=False)

    report_run.run(DAY, mock=True, countries=[COUNTRY])

    assert cur.day_status_rows == []


def test_no_record_when_pg_rows_were_wiped(monkeypatch, caplog):
    """Parquet에 라벨 군집이 있는데 PG가 비었으면 기록하지 않는다.

    2026-09-09에 PG 행이 지워진 파티션을 돌려 992건을 결과 없이 잃었다(T082). 그 상태에
    `topic_count = 0`을 적으면 화면이 **토픽 188건이던 날을 "뉴스가 없었다"로 말한다.**
    """
    cur = _wire(monkeypatch, pending=[], labeled=(0, 0), parquet_clusters=["c1", "c2", "c3"])

    with caplog.at_level("WARNING"):
        report_run.run(DAY, mock=True, countries=[COUNTRY])

    assert cur.day_status_rows == []
    assert any("PG" in r.message for r in caplog.records), caplog.text


def test_records_after_generating_the_missing_titles(monkeypatch):
    """제목을 붙인 실행도 끝나면 기록한다 — 기록 경로가 재실행에만 있지 않다."""
    cur = _wire(monkeypatch, pending=["c1"], labeled=(0, 1), parquet_clusters=["c1"])

    report_run.run(DAY, mock=True, countries=[COUNTRY])

    assert cur.updates == 1
    assert len(cur.day_status_rows) == 1
    assert cur.day_status_rows[0]["topic_count"] == 1


@pytest.mark.parametrize("source", ["daily", "backfill"])
def test_source_comes_from_the_caller(monkeypatch, source):
    """새벽 체인은 `daily`, 백필 체인은 `backfill`을 적는다."""
    cur = _wire(monkeypatch, pending=[], labeled=(0, 5), parquet_clusters=["c1"])

    report_run.run(DAY, mock=True, countries=[COUNTRY], source=source)

    assert cur.day_status_rows[0]["source"] == source


def test_source_defaults_to_daily(monkeypatch):
    """`pipeline-daily.sh`는 008 소관이라 고치지 않는다 — 인자를 안 주면 `daily`다."""
    cur = _wire(monkeypatch, pending=[], labeled=(0, 5), parquet_clusters=["c1"])

    report_run.run(DAY, mock=True, countries=[COUNTRY])

    assert cur.day_status_rows[0]["source"] == "daily"
