"""PG에 없는 군집에 제목을 생성하면 크레딧만 버린다 (T082, 2026-09-09 실측).

요청 목록은 Parquet에서, 결과는 PostgreSQL에 쓴다. 두 곳이 어긋나면 LLM은 정상
호출되고 `UPDATE`가 0행을 갱신한다 — 로그는 "붙음 N"으로 성공처럼 보인다.
2026-09-09에 6월 10~16일 파티션의 PG 행이 지워진 상태로 돌려 992건을 호출하고
약 1,000크레딧을 결과 없이 잃었다.
"""


from report import run as report_run

DAY = "2026-06-15"
COUNTRY = "kr"


class _Cur:
    """cluster_id 목록과 라벨 진척을 돌려주는 최소 커서.

    `labeled` = (제목 대상 중 제목이 없는 수, 제목 대상 수) — T011의 완료 판정이 읽는 두 값.
    기본값 (0, 0)은 "PG에 라벨 행이 하나도 없다"는 뜻이고, 이 파일의 사고 재현이 그 상태다.
    """

    def __init__(self, rows, labeled=(0, 0)):
        self._rows = rows
        self._labeled = labeled
        self._one = None
        self.updates = 0
        self.day_status_rows = []

    def execute(self, sql, params=None):
        self._last = sql
        head = sql.lstrip().upper()
        if "NEWS_DAY_STATUS" in head:
            self.day_status_rows.append(dict(params))
        elif head.startswith("UPDATE"):
            self.updates += 1
        elif "FILTER (WHERE TITLE IS NULL)" in head:
            self._one = self._labeled

    def fetchone(self):
        return self._one

    def fetchall(self):
        return [(c,) for c in self._rows]

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


class _Conn:
    def __init__(self, cur):
        self._cur = cur

    def cursor(self):
        return self._cur

    def commit(self):
        pass

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def _wire(monkeypatch, pg_clusters, parquet_clusters, labeled=(0, 0)):
    """PG에는 `pg_clusters`, Parquet에는 `parquet_clusters` 가 있는 상태."""
    cur = _Cur(pg_clusters, labeled)
    monkeypatch.setattr(report_run.pg, "connect", lambda dsn: _Conn(cur))
    monkeypatch.setattr(report_run.config, "PG_DSN", "postgresql://x/y")
    monkeypatch.setattr(report_run, "is_complete", lambda *a: True)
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
    called = []
    monkeypatch.setattr(report_run, "_call_llm", lambda reqs: called.append(reqs) or {})
    return cur, called


def test_pg_partition_empty_skips_llm(monkeypatch, caplog):
    """PG 행이 없으면 LLM을 부르지 않는다 — 이번 사고의 재발 방지."""
    cur, called = _wire(monkeypatch, pg_clusters=[], parquet_clusters=["c1", "c2", "c3"])
    with caplog.at_level("WARNING"):
        report_run.run(DAY, mock=False, countries=[COUNTRY])
    assert called == [], "PG에 쓸 행이 없으면 호출하지 않는다"
    assert cur.updates == 0
    assert any("PG" in r.message or "적재" in r.message for r in caplog.records), caplog.text
    assert cur.day_status_rows == [], "행이 지워진 파티션을 토픽 0건으로 적지 않는다(T011)"


def test_requests_limited_to_clusters_present_in_pg(monkeypatch):
    """일부만 지워진 파티션도 남은 것만 부른다."""
    _cur, called = _wire(monkeypatch, pg_clusters=["c2"], parquet_clusters=["c1", "c2", "c3"])
    report_run.run(DAY, mock=False, countries=[COUNTRY])
    assert len(called) == 1
    assert [r["custom_id"].rsplit(":", 1)[-1] for r in called[0]] == ["c2"]


def test_already_titled_still_excluded(monkeypatch):
    """기존 동작 유지 — 제목이 있는 군집은 재생성하지 않는다(FR-018).

    `title IS NULL` 조건이 쿼리에 있으므로 제목이 붙은 군집은 PG 조회에서 빠진다.
    """
    _cur, called = _wire(monkeypatch, pg_clusters=[], parquet_clusters=["c1"], labeled=(0, 1))
    report_run.run(DAY, mock=False, countries=[COUNTRY])
    assert called == []


def test_mock_path_also_guarded(monkeypatch):
    """목 경로도 같은 가드를 지난다 — 크레딧은 안 들지만 무의미한 쓰기를 막는다."""
    cur, _called = _wire(monkeypatch, pg_clusters=[], parquet_clusters=["c1"])
    report_run.run(DAY, mock=True, countries=[COUNTRY])
    assert cur.updates == 0
