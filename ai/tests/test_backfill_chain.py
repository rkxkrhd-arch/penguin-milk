"""과거 뉴스 백필 체인 (009 FR-005, tasks T012·T013).

체인이 지켜야 하는 것은 넷이다.

1. **명령을 손으로 재구성하지 않는다** — ETL은 새벽 체인과 같은 `spark-submit` 인자를 쓴다.
   2026-09-06에 `spark.jars.ivy`와 kafka 커넥터를 빠뜨려 두 번 죽은 전례가 있다.
2. **이미 끝난 것은 다시 하지 않는다** — 파티션 `_SUCCESS`와 날짜 기록으로 건너뛴다.
3. **어느 단계에서 죽어도 이어서 돈다** — 끝난 날짜는 기록에 남고 다음 실행이 건너뛴다.
4. **새벽 체인과 겹치지 않는다** — 05:30~07:00 **KST**는 기다리거나 시작하지 않는다.
5. **창을 건너뛰어도 조용히 비지 않는다** — 아카이브 오프셋은 창마다 따로 두고, 파일을
   받고도 한 건도 발행하지 않으면 그 자리에서 멈춘다.

도커도 HDFS도 부르지 않는다. 모든 명령은 주입한 대역이 받는다.
"""

import json
import pathlib
from datetime import UTC, date, datetime
from datetime import time as dtime

import pytest

from backfill import chain, guards

GIB = 2**30
COUNTRIES = ["kr", "us"]


class FakeRunner:
    """명령을 받아 기록하고 정해 둔 답을 준다. `_SUCCESS` 확인도 여기서 흉내 낸다."""

    def __init__(self, done_partitions=(), fail_on=None, outputs=None, closed_days=(),
                 driver_port_line="172.26.6.120:7082"):
        self.done = set(done_partitions)
        self.fail_on = fail_on
        self.outputs = outputs or {}
        self.closed_days = set(closed_days)
        self.driver_port_line = driver_port_line
        self.calls: list[list[str]] = []

    def __call__(self, cmd, timeout):
        self.calls.append(cmd)
        if cmd[0].endswith("hdfs"):
            return (0 if cmd[-1] in self.done else 1), ""
        if cmd[:2] == ["docker", "port"]:
            return 0, self.driver_port_line
        if "backfill.trading_day" in cmd:
            # 기본은 "둘 다 열림". 닫힌 날짜는 `closed_days`로 준다.
            markets = {"KR": cmd[-1] not in self.closed_days,
                       "US": cmd[-1] not in self.closed_days}
            return 0, json.dumps(markets)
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
        if cmd[:2] == ["docker", "port"]:
            return "env:docker-port"
        if "printenv" in cmd:
            return f"env:{cmd[-1]}"
        if "backfill.trading_day" in cmd:
            return f"market:{cmd[-1]}"
        if "zipfile.ZipFile" in " ".join(cmd):
            return "zip"
        return " ".join(cmd)

    NOISE = ("env:", "zip", "market:")

    def labels(self) -> list[str]:
        """단계 순서를 보는 목록. 환경 조회·zip 생성·달력 조회는 단계가 아니라 준비다."""
        out = [self.label(c) for c in self.calls if not c[0].endswith("hdfs")]
        return [line for line in out if not line.startswith(self.NOISE)]


def _chain(tmp_path, runner, **kw):
    kw.setdefault("countries", COUNTRIES)
    kw.setdefault("state_dir", str(tmp_path))
    kw.setdefault("hdfs_free", lambda: 500 * GIB)
    kw.setdefault("local_free", lambda: 500 * GIB)
    kw.setdefault("clock", lambda: datetime(2026, 6, 10, 14, 0, tzinfo=chain.KST))
    kw.setdefault("sleeper", lambda _s: None)
    return chain.run_chain(
        kw.pop("from_date", date(2026, 6, 10)), kw.pop("to_date", date(2026, 6, 11)),
        runner=runner, **kw
    )


# ── 명령 구성 ───────────────────────────────────────────────────────────────────


def test_etl_command_carries_the_jars_the_nightly_chain_uses(monkeypatch):
    """인자를 환경 변수에서 받지 않는다 — `pipeline-daily.sh`의 그 변수들은 쉘 지역 변수다.

    2026-09-14 1일치 E2E에서 `SPARK_JARS`·`PY_FILES`가 호스트에 없어 인자 없이 제출됐고,
    ETL이 33초 만에 죽었다. 이제 값을 직접 만들고, scheduler 컨테이너에서 주소를 읽는다.
    """
    monkeypatch.delenv("SPARK_DRIVER_HOST", raising=False)
    monkeypatch.delenv("SPARK_EXECUTOR_PYTHON", raising=False)
    env = {"SPARK_DRIVER_HOST": "172.26.6.120", "SPARK_EXECUTOR_PYTHON": "/usr/bin/python3.10"}

    def runner(cmd, timeout):
        if "printenv" in cmd:
            return 0, env.get(cmd[-1], "")
        return 0, ""

    cmd = chain.spark_submit("2026-06-10", runner)
    assert cmd[:3] == ["docker", "exec", f"{chain.PROJECT}-spark-client-1"]
    assert cmd[3:6] == ["timeout", "-k", "60"]
    joined = " ".join(cmd)
    assert "/opt/spark/bin/spark-submit --master yarn" in joined
    assert "org.postgresql:postgresql:42.7.4" in joined          # ClassNotFoundException 방지
    assert "spark-sql-kafka-0-10_2.12:3.5.7" in joined           # Failed to find data source: kafka
    assert "--conf spark.jars.ivy=/opt/ivy" in joined            # 매일 다시 받지 않는다
    assert "--py-files /opt/ivy/ai-common.zip" in joined         # executor의 ModuleNotFoundError
    assert "spark.pyspark.python=/usr/bin/python3.10" in joined  # PYTHON_VERSION_MISMATCH
    assert "spark.driver.host=172.26.6.120" in joined and "spark.driver.port=7078" in joined
    assert joined.endswith("/opt/spark-jobs/etl_news.py --date 2026-06-10")


def test_driver_ports_follow_the_environment(monkeypatch):
    """백필을 별도 프로젝트로 돌릴 때 드라이버가 **다른 포트로 자기를 광고**해야 한다.

    컨테이너를 따로 띄우는 것만으로는 격리가 안 된다(009 T015 · S15P21E103-243).
    드라이버는 `spark.driver.host:포트`로 자기를 알리고 executor가 그 주소로 되붙으므로,
    포트가 운영과 같으면 **executor가 운영 드라이버에 연결된다.** 컨테이너만 나눠 놓고
    이 값을 안 바꾸면 조용히 그렇게 된다 — 잡은 돌고 결과만 섞인다.
    """
    import importlib

    monkeypatch.setenv("SPARK_DRIVER_PORT_NUM", "7082")
    monkeypatch.setenv("SPARK_BLOCKMANAGER_PORT_NUM", "7083")
    reloaded = importlib.reload(chain)
    try:
        env = {"SPARK_DRIVER_HOST": "172.26.6.120", "SPARK_EXECUTOR_PYTHON": "/usr/bin/python3.10"}

        def runner(cmd, timeout):
            if "printenv" in cmd:
                return 0, env.get(cmd[-1], "")
            return 0, ""

        joined = " ".join(reloaded.spark_submit("2026-06-10", runner))
        assert "spark.driver.port=7082" in joined
        assert "spark.driver.blockManager.port=7083" in joined
        assert "spark.driver.port=7078" not in joined
    finally:
        monkeypatch.delenv("SPARK_DRIVER_PORT_NUM", raising=False)
        monkeypatch.delenv("SPARK_BLOCKMANAGER_PORT_NUM", raising=False)
        importlib.reload(chain)


def test_driver_conf_is_omitted_when_the_scheduler_has_no_address(monkeypatch):
    """주소가 없으면 아무것도 붙이지 않는다 — `local[*]`로 도는 pma에는 필요 없다."""
    monkeypatch.delenv("SPARK_DRIVER_HOST", raising=False)
    monkeypatch.delenv("SPARK_EXECUTOR_PYTHON", raising=False)
    joined = " ".join(chain.spark_submit("2026-06-10", lambda cmd, t: (0, "")))
    assert "spark.driver.host" not in joined
    assert "spark.pyspark.python" not in joined
    assert "spark-sql-kafka-0-10" in joined  # 커넥터는 주소와 무관하게 항상 붙는다


def test_spark_defaults_match_the_nightly_script():
    """`pipeline-daily.sh`가 버전을 올리면 이 테스트가 먼저 실패한다.

    두 곳이 같은 값을 따로 적고 있다. 어긋나면 새벽 뉴스와 백필 뉴스가 다른 커넥터로
    만들어지므로, 드리프트를 여기에서 잡는다.
    """
    from pathlib import Path

    root = Path(__file__).resolve().parents[2]
    script = (root / "infra" / "scheduler" / "pipeline-daily.sh").read_text(encoding="utf-8")
    assert f"SPARK_JDBC_VERSION:-{chain.SPARK_DEFAULTS['SPARK_JDBC_VERSION']}" in script
    assert f"SPARK_SCALA_VERSION:-{chain.SPARK_DEFAULTS['SPARK_SCALA_VERSION']}" in script
    assert f"SPARK_VERSION:-{chain.SPARK_DEFAULTS['SPARK_VERSION']}" in script
    assert f"spark.jars.ivy={chain.SPARK_DEFAULTS['SPARK_IVY_DIR']}" in script
    assert f"SPARK_COMMON_ZIP:-{chain.SPARK_DEFAULTS['SPARK_COMMON_ZIP']}" in script
    assert f"SPARK_PY_PACKAGES:-{chain.SPARK_DEFAULTS['SPARK_PY_PACKAGES']}" in script


def test_common_zip_is_built_before_the_etl_is_submitted(tmp_path):
    """zip이 없거나 낡은 채로 제출하면 executor가 `ModuleNotFoundError`로 죽는다."""
    runner = FakeRunner()
    _chain(tmp_path, runner)
    order = [runner.label(c) for c in runner.calls if not c[0].endswith("hdfs")]
    assert order.index("zip") < order.index("etl:2026-06-10")
    zip_cmd = next(c for c in runner.calls if runner.label(c) == "zip")
    assert zip_cmd[2] == f"{chain.PROJECT}-spark-client-1"
    assert zip_cmd[-2:] == ["/opt/ivy/ai-common.zip", "common collector"]


def test_etl_does_not_start_when_the_zip_build_fails(tmp_path):
    runner = FakeRunner(fail_on="zip")
    with pytest.raises(chain.StageFailed, match="common zip"):
        _chain(tmp_path, runner)
    assert "etl:2026-06-10" not in runner.labels()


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
    # **요청 수와 크레딧은 다르다.** `gemini-2.5-flash-lite`가 요청당 2 크레딧이다
    # (GMS 콘솔 실측 2026-09-18). 이 둘을 같은 값으로 두었던 탓에 예산 추정이 절반이었다.
    assert summary["actual_credits"] == 195 * 2

    ledger = [json.loads(x) for x in open(tmp_path / "credit-ledger.jsonl", encoding="utf-8")]
    assert ledger[-1]["actual"]["credits"] == 195 * 2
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
    assert ledger[-1]["actual"]["credits"] == 40 * 2  # 요청 40건 × 단가 2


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


def test_report_stage_marks_the_day_as_backfilled(tmp_path):
    """백필이 남기는 완료 기록은 `source=backfill`이다 (T011).

    새벽 체인은 `pipeline-daily.sh`가 인자 없이 부르므로 `daily`로 적힌다 — 그 스크립트는
    008 소관이라 고치지 않는다.
    """
    runner = FakeRunner()
    _chain(tmp_path, runner)
    report_cmds = [c for c in runner.calls if "report.run" in c]
    assert report_cmds, runner.labels()
    for cmd in report_cmds:
        assert cmd[cmd.index("--source") + 1] == "backfill"
        assert cmd[-2:] == ["--date", cmd[-1]], "날짜는 마지막에 둔다"


# ── 창을 건너뛰어도 조용히 비지 않는다 ─────────────────────────────────────────


def test_the_clock_is_kst_even_though_the_host_runs_utc():
    """pm 호스트는 UTC다. 그대로 두면 05:30~07:00 **UTC**를 피한다.

    그것은 KST 14:30~16:00이고, 정작 새벽 체인이 도는 KST 05:30(UTC 20:30)은 피하지
    않는다. 낮에 멀쩡히 기다리고 밤에 YARN을 두고 다투는 정반대 동작이다.
    """
    assert chain.now_kst().tzinfo is chain.KST
    utc_noon = datetime(2026, 6, 10, 5, 45, tzinfo=UTC)  # KST 14:45 — 창 밖
    assert chain.in_avoid_window(utc_noon.astimezone(chain.KST)) is False
    kst_dawn = datetime(2026, 6, 9, 20, 45, tzinfo=UTC)  # KST 05:45 — 창 안
    assert chain.in_avoid_window(kst_dawn.astimezone(chain.KST)) is True


def test_archive_offset_file_is_per_window(tmp_path):
    """창마다 오프셋 파일이 달라야 한다.

    하나로 두면 2026년 창을 돌린 뒤 2020년 창이 **한 건도 발행하지 않는다** —
    `pending()`이 앞선 슬롯을 전부 잘라 낸다. 오류는 나지 않고 빈 파티션이 완료로 남는다.
    """
    recent = chain.archive_state_file(date(2026, 6, 23), date(2026, 9, 15))
    covid = chain.archive_state_file(date(2020, 2, 3), date(2020, 4, 26))
    assert recent != covid
    assert covid.endswith("gdelt_archive_offset_2020-02-03_2020-04-26.txt")

    runner = FakeRunner()
    _chain(tmp_path, runner, from_date=date(2020, 2, 3), to_date=date(2020, 2, 4))
    archive_cmd = next(c for c in runner.calls if "backfill.gdelt_archive" in c)
    assert archive_cmd[archive_cmd.index("--state-file") + 1] == chain.archive_state_file(
        date(2020, 2, 3), date(2020, 2, 4)
    )


def test_an_archive_that_publishes_nothing_stops_the_run(tmp_path):
    """파일을 받고도 발행이 0이면 멈춘다 — 하류를 돌리면 빈 날짜가 완료로 기록된다."""
    runner = FakeRunner(outputs={
        "archive:2020-02-02~2020-02-04":
            "아카이브 수집 완료 — 파일 576 · 발행 0건 · 404 0 · 스킵 0 · 게이트 {}",
    })
    with pytest.raises(chain.StageFailed, match="한 건도 발행하지 않았다"):
        _chain(tmp_path, runner, from_date=date(2020, 2, 3), to_date=date(2020, 2, 4))
    assert "etl:2020-02-03" not in runner.labels()


def test_an_archive_that_publishes_something_continues(tmp_path):
    runner = FakeRunner(outputs={
        "archive:2020-02-02~2020-02-04":
            "아카이브 수집 완료 — 파일 576 · 발행 1,521건 · 404 2 · 스킵 0 · 게이트 {}",
    })
    _chain(tmp_path, runner, from_date=date(2020, 2, 3), to_date=date(2020, 2, 4))
    assert "etl:2020-02-03" in runner.labels()


def test_a_missing_summary_line_does_not_stop_the_run():
    chain.check_archive_output("로그가 잘렸다", "2020-02-03~2020-02-09")  # 예외 없음


# ── 어느 시장도 열지 않은 날 ───────────────────────────────────────────────────


def test_days_no_market_opens_skip_the_whole_chain(tmp_path):
    """주말은 ETL이 파티션을 만들 수 없다 — 기사가 다음 거래일로 귀속되기 때문이다.

    그래도 제출하면 Kafka 전체를 다시 읽는 5분을 쓰고 `_SUCCESS`도 안 남아 다음 실행이
    또 돌린다. 12주 창에 그런 날이 스물네 개다.
    """
    runner = FakeRunner(closed_days={"2026-06-13", "2026-06-14"})
    summary = _chain(tmp_path, runner, from_date=date(2026, 6, 12), to_date=date(2026, 6, 14))
    assert runner.labels() == [
        "archive:2026-06-11~2026-06-14", "etl:2026-06-12",
        "batch:kr:2026-06-12", "batch:us:2026-06-12", "report:2026-06-12",
    ]
    assert summary["non_trading_days"] == 2


def test_a_closed_day_is_not_processed_again_on_resume(tmp_path):
    runner = FakeRunner(closed_days={"2026-06-13"})
    _chain(tmp_path, runner, from_date=date(2026, 6, 13), to_date=date(2026, 6, 13))
    recorded = [json.loads(x) for x in open(tmp_path / "news-backfill.jsonl", encoding="utf-8")]
    assert recorded[0]["stages"] == {"etl": chain.NO_TRADING_DAY}

    resumed = FakeRunner(closed_days={"2026-06-13"})
    summary = _chain(tmp_path, resumed, from_date=date(2026, 6, 13), to_date=date(2026, 6, 13))
    assert resumed.labels() == [] and summary["skipped"] == 1


def test_one_open_market_is_enough(tmp_path):
    """US가 닫혀도 KR이 열려 있으면 그날 kr 파티션이 생긴다 — 건너뛰지 않는다."""
    runner = FakeRunner()
    runner.closed_days = set()
    calls = []

    def only_us_closed(cmd, timeout):
        if "backfill.trading_day" in cmd:
            calls.append(cmd[-1])
            return 0, json.dumps({"KR": True, "US": False})
        return runner(cmd, timeout)

    _chain(tmp_path, only_us_closed, from_date=date(2026, 6, 12), to_date=date(2026, 6, 12))
    assert "etl:2026-06-12" in runner.labels()


def test_an_unreadable_calendar_processes_the_day_anyway(tmp_path):
    """달력을 못 읽으면 평소처럼 처리한다 — 모르는데 건너뛰면 데이터가 빠진다."""
    runner = FakeRunner()

    def calendar_is_down(cmd, timeout):
        if "backfill.trading_day" in cmd:
            return 1, "psycopg.OperationalError"
        return runner(cmd, timeout)

    _chain(tmp_path, calendar_is_down, from_date=date(2026, 6, 13), to_date=date(2026, 6, 13))
    assert "etl:2026-06-13" in runner.labels()


def test_country_market_matches_the_etl_job():
    """국가 → 시장 표가 `jobs/etl_news.py`와 어긋나면 엉뚱한 날을 건너뛴다."""
    source = pathlib.Path(__file__).resolve().parents[2] / "jobs" / "etl_news.py"
    line = next(x for x in source.read_text(encoding="utf-8").splitlines()
                if x.startswith("COUNTRY_MARKET"))
    assert eval(line.split("=", 1)[1].strip()) == chain.COUNTRY_MARKET  # noqa: S307


# ── 드라이버가 광고하는 주소로 실제 열려 있는가 ─────────────────────────────────


def test_a_loopback_only_driver_port_stops_before_anything_runs(tmp_path):
    """포트가 루프백으로만 열려 있으면 pma의 executor가 되붙지 못한다.

    증상이 `Exception thrown in awaitResult` 한 줄이라 잡 내용의 문제로 보인다.
    2026-09-15 W3 첫 실행이 네 날짜를 건너뛴 뒤 다섯째 날에 여기서 죽었다.
    """
    runner = FakeRunner(driver_port_line="127.0.0.1:7082",
                        outputs={"env:SPARK_DRIVER_HOST": "172.26.6.120"})
    with pytest.raises(chain.StageFailed, match="BACKFILL_SPARK_DRIVER_PORT"):
        _chain(tmp_path, runner)
    assert runner.labels() == []  # 아카이브도 시작하지 않는다


def test_a_private_ip_driver_port_is_fine(tmp_path):
    runner = FakeRunner(driver_port_line="172.26.6.120:7082",
                        outputs={"env:SPARK_DRIVER_HOST": "172.26.6.120"})
    _chain(tmp_path, runner)
    assert "etl:2026-06-10" in runner.labels()


def test_an_unreadable_docker_port_only_warns(tmp_path):
    """확인 못 하는 환경에서 막지 않는다 — 판정할 수 있을 때만 막는다."""
    base = FakeRunner(outputs={"env:SPARK_DRIVER_HOST": "172.26.6.120"})

    def no_docker_port(cmd, timeout):
        if cmd[:2] == ["docker", "port"]:
            return 1, "no such container"
        return base(cmd, timeout)

    _chain(tmp_path, no_docker_port)
    assert "etl:2026-06-10" in base.labels()
