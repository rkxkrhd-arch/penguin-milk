"""과거 뉴스 백필 체인 (009 FR-005, tasks T012·T013).

체인이 지켜야 하는 것은 넷이다.

1. **명령을 손으로 재구성하지 않는다** — ETL은 새벽 체인과 같은 `spark-submit` 인자를 쓴다.
   2026-09-06에 `spark.jars.ivy`와 kafka 커넥터를 빠뜨려 두 번 죽은 전례가 있다.
2. **이미 끝난 것은 다시 하지 않는다** — 파티션 `_SUCCESS`와 날짜 기록으로 건너뛴다.
3. **어느 단계에서 죽어도 이어서 돈다** — 끝난 날짜는 기록에 남고 다음 실행이 건너뛴다.
4. **새벽 체인과 겹치지 않는다** — 05:30~07:00은 기다리거나 시작하지 않는다.

도커도 HDFS도 부르지 않는다. 모든 명령은 주입한 대역이 받는다.
"""

import json
from datetime import date, datetime
from datetime import time as dtime

import pytest

from backfill import chain, guards

GIB = 2**30
COUNTRIES = ["kr", "us"]


class FakeRunner:
    """명령을 받아 기록하고 정해 둔 답을 준다. `_SUCCESS` 확인도 여기서 흉내 낸다."""

    def __init__(self, done_partitions=(), fail_on=None, outputs=None):
        self.done = set(done_partitions)
        self.fail_on = fail_on
        self.outputs = outputs or {}
        self.calls: list[list[str]] = []

    def __call__(self, cmd, timeout):
        self.calls.append(cmd)
        if cmd[0].endswith("hdfs"):
            return (0 if cmd[-1] in self.done else 1), ""
        label = self.label(cmd)
        if self.fail_on and self.fail_on in label:
            return 1, f"boom {label}"
        return 0, self.outputs.get(label, "")

    @staticmethod
    def label(cmd: list[str]) -> str:
        if any(part.endswith("etl_news.py") for part in cmd):
            return f"etl:{cmd[-1]}"
        if "batch.run" in cmd:
            return f"batch:{cmd[-1]}:{cmd[-3]}"
        if "report.run" in cmd:
            return f"report:{cmd[-1]}"
        if "backfill.gdelt_archive" in cmd:
            return f"archive:{cmd[cmd.index('--from') + 1]}~{cmd[cmd.index('--to') + 1]}"
        return " ".join(cmd)

    def labels(self) -> list[str]:
        return [self.label(c) for c in self.calls if not c[0].endswith("hdfs")]


def _chain(tmp_path, runner, **kw):
    kw.setdefault("countries", COUNTRIES)
    kw.setdefault("state_dir", str(tmp_path))
    kw.setdefault("hdfs_free", lambda: 500 * GIB)
    kw.setdefault("local_free", lambda: 500 * GIB)
    kw.setdefault("clock", lambda: datetime(2026, 6, 10, 14, 0))
    kw.setdefault("sleeper", lambda _s: None)
    return chain.run_chain(
        kw.pop("from_date", date(2026, 6, 10)), kw.pop("to_date", date(2026, 6, 11)),
        runner=runner, **kw
    )


# ── 명령 구성 ───────────────────────────────────────────────────────────────────


def test_etl_command_matches_the_nightly_chain(monkeypatch):
    monkeypatch.setenv("SPARK_JARS", "--jars /x/kafka.jar")
    monkeypatch.setenv("SPARK_PY", "--conf spark.jars.ivy=/tmp/.ivy")
    monkeypatch.setenv("SPARK_DRIVER_HOST", "172.26.6.120")
    cmd = chain.spark_submit("2026-06-10")
    assert cmd[:3] == ["docker", "exec", f"{chain.PROJECT}-spark-client-1"]
    assert cmd[3:6] == ["timeout", "-k", "60"]
    joined = " ".join(cmd)
    assert "/opt/spark/bin/spark-submit --master yarn" in joined
    assert "--jars /x/kafka.jar" in joined and "spark.jars.ivy=/tmp/.ivy" in joined
    assert "spark.driver.host=172.26.6.120" in joined and "spark.driver.port=7078" in joined
    assert joined.endswith("/opt/spark-jobs/etl_news.py --date 2026-06-10")


def test_stage_commands_go_to_the_right_containers(tmp_path):
    runner = FakeRunner()
    _chain(tmp_path, runner)
    services = [c[2] for c in runner.calls if c[0] == "docker"]
    assert f"{chain.PROJECT}-collector-news-gdelt-1" in services
    assert f"{chain.PROJECT}-spark-client-1" in services
    assert f"{chain.PROJECT}-ai-batch-1" in services
    assert f"{chain.PROJECT}-report-generate-1" in services


def test_stage_order_is_archive_then_etl_then_batch_then_report(tmp_path):
    runner = FakeRunner()
    _chain(tmp_path, runner)
    assert runner.labels()[:5] == [
        "archive:2026-06-09~2026-06-11",
        "etl:2026-06-10", "batch:kr:2026-06-10", "batch:us:2026-06-10",
        "report:2026-06-10",
    ]


def test_chunks_never_exceed_kafka_retention(tmp_path):
    runner = FakeRunner()
    _chain(tmp_path, runner, from_date=date(2026, 6, 1), to_date=date(2026, 6, 20), chunk_days=7)
    archives = [line for line in runner.labels() if line.startswith("archive:")]
    assert archives == [
        "archive:2026-05-31~2026-06-07",
        "archive:2026-06-07~2026-06-14",
        "archive:2026-06-14~2026-06-20",
    ]


def test_cli_refuses_a_chunk_longer_than_retention():
    with pytest.raises(SystemExit):
        chain.main(["--from", "2026-06-01", "--to", "2026-06-20", "--chunk-days", "14"])


# ── 건너뛰기와 재개 ─────────────────────────────────────────────────────────────


def test_finished_partitions_are_skipped(tmp_path):
    """이미 끝난 구간에 돌리면 단계를 부르지 않는다(T012 완료 조건)."""
    done = [f"/warehouse/{kind}/country={c}/date=2026-06-10/_SUCCESS"
            for kind in ("raw/news", "topics") for c in COUNTRIES]
    runner = FakeRunner(done_partitions=done)
    _chain(tmp_path, runner, to_date=date(2026, 6, 10), skip_archive=True)
    assert runner.labels() == ["report:2026-06-10"]  # 제목만 확인하고 끝난다


def test_dates_already_recorded_are_not_processed_again(tmp_path):
    first = FakeRunner()
    _chain(tmp_path, first)
    second = FakeRunner()
    summary = _chain(tmp_path, second)
    assert second.labels() == []
    assert summary["processed"] == 0 and summary["skipped"] == 2


def test_a_failed_stage_stops_the_run_and_keeps_earlier_days(tmp_path):
    runner = FakeRunner(fail_on="batch:kr:2026-06-11")
    with pytest.raises(chain.StageFailed, match="군집 실패"):
        _chain(tmp_path, runner)
    recorded = [json.loads(x) for x in open(tmp_path / "news-backfill.jsonl", encoding="utf-8")]
    assert [r["date"] for r in recorded] == ["2026-06-10"]  # 앞 날짜는 남는다

    resumed = FakeRunner()
    _chain(tmp_path, resumed)
    assert "etl:2026-06-10" not in resumed.labels()  # 끝난 날짜는 건너뛴다
    assert "etl:2026-06-11" in resumed.labels()


def test_broken_lines_in_the_record_do_not_block_dates(tmp_path):
    (tmp_path / "news-backfill.jsonl").write_text("깨진 줄\n{}\n", encoding="utf-8")
    assert chain.already_recorded(str(tmp_path / "news-backfill.jsonl")) == set()


# ── 새벽 체인 회피 ──────────────────────────────────────────────────────────────


def test_waits_out_the_nightly_window(tmp_path):
    times = [datetime(2026, 6, 10, 5, 40), datetime(2026, 6, 10, 6, 30),
             datetime(2026, 6, 10, 7, 1)]
    slept = []
    runner = FakeRunner()
    _chain(tmp_path, runner, clock=lambda: times.pop(0) if len(times) > 1 else times[0],
           sleeper=slept.append)
    assert slept == [300, 300]  # 두 번 자고 창이 지나면 시작한다


def test_no_wait_refuses_inside_the_window(tmp_path):
    runner = FakeRunner()
    with pytest.raises(chain.StageFailed, match="새벽 체인"):
        _chain(tmp_path, runner, wait_window=False,
               clock=lambda: datetime(2026, 6, 10, 5, 45))
    assert runner.labels() == []


@pytest.mark.parametrize(
    "when,inside",
    [(dtime(5, 29), False), (dtime(5, 30), True), (dtime(6, 59), True), (dtime(7, 0), False)],
)
def test_window_boundaries(when, inside):
    assert chain.in_avoid_window(datetime(2026, 6, 10, when.hour, when.minute)) is inside


# ── 가드와 기록 ─────────────────────────────────────────────────────────────────


def test_guards_run_before_the_first_download(tmp_path):
    runner = FakeRunner()
    with pytest.raises(guards.BudgetExceeded):
        _chain(tmp_path, runner, budget_credits=1)
    assert runner.calls == []


def test_disk_guard_runs_before_the_first_download(tmp_path):
    runner = FakeRunner()
    with pytest.raises(guards.DiskInsufficient):
        _chain(tmp_path, runner, hdfs_free=lambda: 1)
    assert runner.calls == []


def test_unknown_free_space_refuses(tmp_path):
    runner = FakeRunner()
    with pytest.raises(guards.DiskInsufficient, match="확인할 수 없다"):
        _chain(tmp_path, runner, local_free=lambda: -1)


def test_counts_and_ledger_come_from_stage_output(tmp_path):
    runner = FakeRunner(outputs={
        "batch:kr:2026-06-10": "토픽 22 · 라벨 20",
        "batch:us:2026-06-10": "토픽 102 · 라벨 90",
        "report:2026-06-10": "LLM 100건 — 성공 98 · 실패 2",
        "batch:kr:2026-06-11": "토픽 20",
        "batch:us:2026-06-11": "토픽 90",
        "report:2026-06-11": "LLM 95건 — 성공 95 · 실패 0",
    })
    summary = _chain(tmp_path, runner)
    assert summary["topics"] == 234 and summary["llm_requests"] == 195
    assert summary["actual_credits"] == 195  # gemini-2.5-flash-lite = 토픽당 1

    ledger = [json.loads(x) for x in open(tmp_path / "credit-ledger.jsonl", encoding="utf-8")]
    assert ledger[-1]["actual"]["credits"] == 195
    assert ledger[-1]["source"] == "chain"
    assert ledger[-1]["days"] == {"requested": 2, "processed": 2, "already_done": 0}

    days = [json.loads(x) for x in open(tmp_path / "news-backfill.jsonl", encoding="utf-8")]
    assert days[0]["topics"] == 124 and days[0]["llm_requests"] == 100
    assert days[0]["stages"]["report"] == "ok"


def test_ledger_is_written_even_when_a_stage_fails(tmp_path):
    """실패해도 그때까지 쓴 크레딧은 남아야 한다 — 다음 실행의 `--used-credits` 입력이다."""
    runner = FakeRunner(fail_on="report:2026-06-11",
                        outputs={"report:2026-06-10": "LLM 40건 — 성공 40"})
    with pytest.raises(chain.StageFailed):
        _chain(tmp_path, runner)
    ledger = [json.loads(x) for x in open(tmp_path / "credit-ledger.jsonl", encoding="utf-8")]
    assert ledger[-1]["actual"]["credits"] == 40


def test_archive_reaches_back_one_day_for_after_close_articles(tmp_path):
    """`etl_news.py`는 마감 뒤 기사를 다음 거래일로 귀속한다.

    D의 파티션을 채우려면 D-1 마감 뒤 기사가 Kafka에 있어야 한다. 하루를 더 받지 않으면
    청크 첫날이 오전치만 담긴 채 `_SUCCESS`가 붙고, 그 뒤로는 끝난 날로 보인다.
    """
    runner = FakeRunner()
    _chain(tmp_path, runner, from_date=date(2026, 6, 10), to_date=date(2026, 6, 10))
    assert runner.labels()[0] == "archive:2026-06-09~2026-06-10"

    runner = FakeRunner()
    _chain(tmp_path, runner, from_date=date(2026, 6, 10), to_date=date(2026, 6, 10),
           archive_lead_days=0, state_dir=str(tmp_path / "other"))
    assert runner.labels()[0] == "archive:2026-06-10~2026-06-10"
