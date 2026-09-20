"""백필 실행 전 가드 — 크레딧과 저장 공간 (009 FR-006·FR-007, tasks T009·T010).

가드의 값어치는 **파티션을 하나도 건드리기 전에 멈추는 것**에 있다. 그래서 여기서 가장
중요한 단언은 "거절했다"가 아니라 **"processor가 한 번도 불리지 않았다"**이다. 예산을
넘긴 사실을 돈을 쓴 뒤에 알면 가드가 없는 것과 같다.

네트워크·DB·HDFS를 부르지 않는다 — 여유 공간과 파티션 처리는 주입한 대역이 답한다.
"""

import json
from datetime import date, timedelta

import pytest

from backfill import guards
from backfill import run as backfill

COUNTRIES = ["kr", "us", "cn", "jp", "de"]
GIB = 2**30


def _estimate(days: int = 1, countries=None):
    """평일 `days`일짜리 구간을 만든다.

    **월요일에서 시작한다.** 추정은 달력 날짜가 아니라 평일을 세므로(주말에는 파티션이
    생기지 않는다), 아무 날에서 시작하면 구간 길이와 평일 수가 갈려 기대값을 적기 어렵다.
    """
    start = date(2026, 1, 5)  # 월요일
    span = days + (days - 1) // 5 * 2  # 주말을 건너뛰며 평일 `days`일을 담는 길이
    return guards.estimate_backfill(
        start, start + timedelta(days=span - 1), countries or COUNTRIES, 1, "test-model"
    )


# ── 추정 ────────────────────────────────────────────────────────────────────────


def test_estimate_counts_every_country_day_pair():
    est = _estimate(days=10)
    assert est.days == 10
    assert est.partitions == 50
    assert est.topics == sum(guards.TOPIC_ROWS_PER_PARTITION[c] for c in COUNTRIES) * 10
    requests = sum(guards.LLM_REQUESTS_PER_PARTITION[c] for c in COUNTRIES) * 10
    assert est.llm_requests == int(requests * guards.LLM_RETRY_FACTOR)
    assert est.credits == est.llm_requests  # 요청당 1


def test_estimate_uses_per_country_rates_not_one_average():
    """미국이 5국 토픽의 절반을 넘는다. 평균 하나로 뭉개면 구간 추정이 크게 틀린다.

    2026-07-15 백필 하루 실측으로 us 188 · jp 19라 아홉 배 넘게 벌어진다. 새벽 체인에서
    쟀을 때(us 102 · jp 2)보다 좁아졌는데, 아카이브가 번역 스트림까지 받아 비영어권이
    함께 커졌기 때문이다. 그래도 평균 하나로는 못 쓴다.
    """
    us = _estimate(countries=["us"])
    jp = _estimate(countries=["jp"])
    assert us.topics > jp.topics * 5
    # 평균으로 뭉개면 미국만 받는 구간을 절반 아래로 낮잡는다
    average = guards.DEFAULT_TOPIC_ROWS_PER_PARTITION
    assert average < us.topics / 2


def test_unknown_country_falls_back_to_the_average():
    est = _estimate(countries=["xx"])
    assert est.topics == guards.DEFAULT_TOPIC_ROWS_PER_PARTITION
    assert est.llm_requests == int(
        guards.DEFAULT_LLM_REQUESTS_PER_PARTITION * guards.LLM_RETRY_FACTOR
    )


def test_credits_count_llm_requests_not_topic_rows():
    """한 군집이 여러 업종에 걸리면 행은 늘어도 크레딧은 그대로다.

    `report.run`이 `cluster_id` 하나에 한 번 부르고 그 결과를 같은 군집의 행 전부에
    붙인다. 행 수로 세면 2026-07-15 기준 52퍼센트를 더 잡아 SC-009의 20퍼센트 기준을
    스스로 어긴다.
    """
    est = _estimate(days=1, countries=["us"])
    assert est.topics == 188          # 토픽 행
    assert est.llm_requests == 125    # 라벨 군집 109 × 재시도 1.15
    assert est.credits == 125         # 요청당 1
    assert est.credits < est.topics


def test_retry_factor_is_above_one_and_measured():
    """근거 ID 검증에 걸린 군집을 다시 부르는 몫이다. 1 미만이면 가드가 낮잡는다."""
    assert guards.LLM_RETRY_FACTOR >= 218 / 194  # 2026-07-15 실측


def test_estimate_includes_replication_and_temp_space():
    est = _estimate()
    raw_plus_topics = sum(
        guards.RAW_BYTES_PER_PARTITION[c] + guards.TOPICS_BYTES_PER_PARTITION[c] for c in COUNTRIES
    )
    assert est.hdfs_bytes == raw_plus_topics * guards.HDFS_REPLICATION
    assert est.local_bytes == int(raw_plus_topics * guards.LOCAL_TEMP_FACTOR)
    assert est.pg_bytes == est.topics * guards.PG_BYTES_PER_TOPIC


def test_estimate_refuses_a_reversed_range():
    with pytest.raises(ValueError):
        guards.estimate_backfill(date(2026, 1, 10), date(2026, 1, 1), ["kr"], 1, "m")


def test_estimate_lines_show_the_calculation_path():
    lines = " ".join(_estimate(days=30).lines())
    for word in ("파티션", "예상 토픽", "예상 크레딧", "예상 HDFS", "PostgreSQL"):
        assert word in lines


# ── 크레딧 가드 ─────────────────────────────────────────────────────────────────


def test_budget_guard_passes_when_estimate_fits():
    guards.ensure_budget(_estimate(days=1), budget_credits=10_000)


def test_budget_guard_refuses_and_explains():
    est = _estimate(days=365)
    with pytest.raises(guards.BudgetExceeded) as exc:
        guards.ensure_budget(est, budget_credits=1_000)
    message = str(exc.value)
    assert f"{est.credits:,}" in message and "남은 예산" in message
    assert "예상 토픽" in message  # 계산 근거가 함께 나온다


def test_budget_guard_subtracts_credits_already_spent():
    """여러 날에 나눠 돌릴 때 앞선 실행분을 빼고 판단한다."""
    est = _estimate(days=1)
    guards.ensure_budget(est, budget_credits=est.credits, used_credits=0)
    with pytest.raises(guards.BudgetExceeded):
        guards.ensure_budget(est, budget_credits=est.credits, used_credits=1)


# ── 디스크 가드 ─────────────────────────────────────────────────────────────────


def test_disk_guard_passes_with_room_to_spare():
    guards.ensure_disk(_estimate(days=30), hdfs_free=100 * GIB, local_free=100 * GIB)


def test_disk_guard_refuses_when_hdfs_is_tight():
    est = _estimate(days=30)
    with pytest.raises(guards.DiskInsufficient, match="HDFS"):
        guards.ensure_disk(est, hdfs_free=est.hdfs_bytes, local_free=100 * GIB)


def test_disk_guard_refuses_when_local_temp_space_is_tight():
    est = _estimate(days=30)
    with pytest.raises(guards.DiskInsufficient, match="로컬"):
        guards.ensure_disk(est, hdfs_free=100 * GIB, local_free=est.local_bytes)


def test_disk_guard_keeps_a_margin_not_just_the_exact_size():
    """딱 맞게 남은 것은 안전하지 않다 — 2026-09-10에 디스크 90%에서 클러스터가 1 vcore로 줄었다."""
    est = _estimate(days=30)
    with pytest.raises(guards.DiskInsufficient):
        guards.ensure_disk(est, hdfs_free=est.hdfs_bytes + 1, local_free=100 * GIB)


class _Completed:
    def __init__(self, stdout, returncode=0):
        self.stdout = stdout
        self.returncode = returncode


HDFS_DF = (
    "Filesystem                        Size        Used     Available  Use%\n"
    "hdfs://172.26.6.120:8020  663425597440  1933798760  568600436736    0%\n"
)


def test_hdfs_free_parses_the_available_column():
    assert guards.hdfs_free_bytes(lambda *a, **k: _Completed(HDFS_DF)) == 568_600_436_736


@pytest.mark.parametrize(
    "runner",
    [
        lambda *a, **k: _Completed("", returncode=1),
        lambda *a, **k: _Completed("헤더만\n"),
        lambda *a, **k: (_ for _ in ()).throw(FileNotFoundError("hdfs")),
    ],
)
def test_hdfs_free_returns_unknown_not_zero(runner):
    """0으로 돌려주면 '여유 없음'과 구별되지 않아 멀쩡한 실행이 막힌다."""
    assert guards.hdfs_free_bytes(runner) == -1


# ── 오차와 기록 (SC-009) ────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    "expected,actual,ratio",
    [(100, 100, 0.0), (100, 120, 0.2), (100, 80, 0.2), (0, 0, 0.0), (0, 5, 1.0)],
)
def test_deviation_ratio(expected, actual, ratio):
    assert guards.deviation_ratio(expected, actual) == pytest.approx(ratio)


def test_record_run_appends_one_json_line(tmp_path):
    path = str(tmp_path / "sub" / "credit-ledger.jsonl")
    est = _estimate(days=2)
    assert guards.record_run(guards.run_record(est, 10, 10), path) == path
    assert guards.record_run(guards.run_record(est, 20, 20), path) == path
    lines = [json.loads(line) for line in open(path, encoding="utf-8")]
    assert len(lines) == 2
    assert lines[0]["expected"]["credits"] == est.credits
    assert lines[0]["actual"]["credits"] == 10
    assert "recorded_at" in lines[0]


def test_record_run_failure_does_not_raise(tmp_path):
    blocked = tmp_path / "file"
    blocked.write_text("x", encoding="utf-8")
    assert guards.record_run({"a": 1}, str(blocked / "ledger.jsonl")) is None


# ── run_backfill과의 연결 ───────────────────────────────────────────────────────


def _runner(monkeypatch, tmp_path, **kw):
    """(실행 함수, 호출 기록). 기록을 밖에 두어 **거절된 실행에서도** 호출 여부를 본다."""
    calls = []

    def processor(country, date_str, *a, **k):
        calls.append((country, date_str))
        return {"skipped": False, "topics": 1, "labeled": 1, "articles": 5, "seconds": 0.1}

    monkeypatch.setattr(backfill, "credits_per_topic", lambda model=None: ("test-model", 1))
    kw.setdefault("hdfs_free", lambda: 100 * GIB)
    kw.setdefault("local_free", lambda: 100 * GIB)
    kw.setdefault("ledger_path", str(tmp_path / "ledger.jsonl"))

    def run():
        return backfill.run_backfill(
            date(2026, 1, 1), date(2026, 1, 2), ["kr"], str(tmp_path), processor=processor, **kw
        )

    return run, calls


def _run(monkeypatch, tmp_path, **kw):
    run, calls = _runner(monkeypatch, tmp_path, **kw)
    return run(), calls


def test_budget_guard_runs_before_any_partition(monkeypatch, tmp_path):
    """실행 중 누적 가드도 같은 예외를 던지므로, **호출 0건**이라야 사전 가드가 산 것이다."""
    run, calls = _runner(monkeypatch, tmp_path, budget_credits=1)
    with pytest.raises(guards.BudgetExceeded):
        run()
    assert calls == []
    assert not (tmp_path / "ledger.jsonl").exists()


def test_disk_guard_runs_before_any_partition(monkeypatch, tmp_path):
    run, calls = _runner(monkeypatch, tmp_path, hdfs_free=lambda: 1)
    with pytest.raises(guards.DiskInsufficient):
        run()
    assert calls == []


def test_unknown_free_space_refuses_rather_than_guessing(monkeypatch, tmp_path):
    run, calls = _runner(monkeypatch, tmp_path, hdfs_free=lambda: -1)
    with pytest.raises(guards.DiskInsufficient, match="확인할 수 없다"):
        run()
    assert calls == []


def test_mock_run_skips_the_guards(monkeypatch, tmp_path):
    """목 LLM은 비용이 0이라 예산으로 막을 이유가 없다. 여유 공간을 못 읽어도 돈다."""
    summary, calls = _run(monkeypatch, tmp_path, mock=True, budget_credits=0, hdfs_free=lambda: -1)
    assert len(calls) == 2 and summary["estimated_credits"] == 0


def test_successful_run_records_expected_actual_and_deviation(monkeypatch, tmp_path):
    summary, calls = _run(monkeypatch, tmp_path, budget_credits=10_000)
    assert len(calls) == 2
    expected_topics = guards.TOPIC_ROWS_PER_PARTITION["kr"] * 2
    assert summary["expected_topics"] == expected_topics
    assert summary["topics"] == 2  # 대역이 파티션마다 1건
    assert summary["credit_deviation"] == pytest.approx(
        guards.deviation_ratio(expected_topics, 2), rel=1e-3
    )
    record = json.loads(open(summary["ledger"], encoding="utf-8").readline())
    assert record["range"] == {"from": "2026-01-01", "to": "2026-01-02"}
    assert record["actual"]["credits"] == 2
    assert record["budget"]["limit"] == 10_000
    assert record["partitions"]["processed"] == 2


# ── 주말은 세지 않는다 (2026-09-16 W1 실측) ────────────────────────────────────


def test_weekends_are_not_counted():
    """주말에는 파티션이 생기지 않는다 — 기사가 다음 거래일로 귀속되기 때문이다.

    달력 날짜로 세면 12주 창 하나를 84일로 잡는데 실제로 산출이 생기는 날은 60일이다.
    1.4배 부풀린 추정으로는 SC-009의 "예상 대비 실제 20퍼센트" 판정이 뜻을 잃는다.
    """
    assert guards.working_days(date(2020, 2, 3), date(2020, 4, 26)) == 60   # W1 코로나
    assert guards.working_days(date(2022, 2, 7), date(2022, 5, 1)) == 60    # W2 러우전쟁
    assert guards.working_days(date(2026, 6, 25), date(2026, 9, 16)) == 60  # W3 최근 12주


def test_a_weekend_only_range_estimates_nothing():
    estimate = guards.estimate_backfill(
        date(2026, 6, 13), date(2026, 6, 14), ["kr", "us"], 1, "gemini-2.5-flash-lite"
    )
    assert estimate.days == 0 and estimate.credits == 0 and estimate.topics == 0


def test_the_window_estimate_matches_the_measured_run():
    """W1 첫 다섯 거래일 실측이 거래일당 255다. 추정이 그 20퍼센트 안에 있어야 한다."""
    estimate = guards.estimate_backfill(
        date(2020, 2, 3), date(2020, 4, 26), ["kr", "us", "cn", "jp", "de"], 1,
        "gemini-2.5-flash-lite",
    )
    measured = 60 * 255
    assert guards.deviation_ratio(estimate.credits, measured) < 0.20, (
        estimate.credits, measured
    )


# ── 단가는 콘솔 실측이다 (2026-09-18) ──────────────────────────────────────────


def test_the_default_model_costs_two_credits_per_call():
    """1로 적어 둔 탓에 추정이 전부 절반이었고 그 상태로 키를 다 썼다.

    GMS 콘솔의 "1회 평균 크레딧"이 `gemini-2.5-flash-lite` 2.0이다. 호출 하나하나는
    1.35~2.71로 흩어지고 평균이 2.0이라, 정수로는 2가 맞다.
    """
    name, rate = guards.credits_for("gemini-2.5-flash-lite")
    assert (name, rate) == ("gemini-2.5-flash-lite", 2)


def test_known_rates_match_the_console():
    """콘솔에서 본 값만 표에 적는다 — 짐작으로 싸게 잡으면 같은 사고가 난다."""
    assert guards.CREDITS_PER_TOPIC["claude-haiku-4-5-20251001"] == 11
    assert guards.CREDITS_PER_TOPIC["claude-opus-4-5-20251101"] == 43


def test_an_unknown_model_is_priced_high():
    _name, rate = guards.credits_for("어디서도-본-적-없는-모델")
    assert rate == guards.DEFAULT_CREDITS_PER_TOPIC == 86


def test_a_window_estimate_doubled_with_the_real_rate():
    """확정 창 하나가 거래일 60일이다. 단가가 2면 추정도 두 배다."""
    est = guards.estimate_backfill(
        date(2020, 2, 3), date(2020, 4, 26), ["kr", "us", "cn", "jp", "de"],
        *reversed(guards.credits_for("gemini-2.5-flash-lite")),
    )
    assert est.credits == est.llm_requests * 2
