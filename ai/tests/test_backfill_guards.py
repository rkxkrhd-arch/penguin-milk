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
    start = date(2026, 1, 1)
    return guards.estimate_backfill(
        start, start + timedelta(days=days - 1), countries or COUNTRIES, 1, "test-model"
    )


# ── 추정 ────────────────────────────────────────────────────────────────────────


def test_estimate_counts_every_country_day_pair():
    est = _estimate(days=10)
    assert est.days == 10
    assert est.partitions == 50
    assert est.topics == sum(guards.TOPICS_PER_PARTITION[c] for c in COUNTRIES) * 10
    assert est.credits == est.topics  # 토픽당 1


def test_estimate_uses_per_country_rates_not_one_average():
    """미국이 5국 토픽의 대부분이다. 평균 하나로 뭉개면 구간 추정이 크게 틀린다."""
    us = _estimate(countries=["us"])
    jp = _estimate(countries=["jp"])
    assert us.topics > jp.topics * 10


def test_unknown_country_falls_back_to_the_average():
    est = _estimate(countries=["xx"])
    assert est.topics == guards.DEFAULT_TOPICS_PER_PARTITION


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
    expected_topics = guards.TOPICS_PER_PARTITION["kr"] * 2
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
