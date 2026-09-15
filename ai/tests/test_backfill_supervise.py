"""확정 창 셋을 순서대로 돌리는 감독자 (009 T015).

감독자가 지켜야 하는 것은 넷이다.

1. **순서를 바꾸지 않는다** — W1 → W2 → W3. 동시에 돌리면 YARN과 크레딧을 서로 빼앗는다.
2. **앞 창이 끝나야 다음을 시작한다** — 판정은 프로세스 종료 코드가 아니라 기록 파일이다.
3. **끝없이 다시 부르지 않는다** — 진전이 없으면 멈추고, 가드가 거절했으면 즉시 멈춘다.
4. **크레딧을 원장에서 다시 센다** — 창마다 그때까지 실제로 쓴 양을 넘긴다.
"""

import json
from datetime import date

from backfill import supervise as sup
from backfill import windows as W

REF = date(2026, 9, 16)


class FakeRun:
    """체인을 부른 척하고, 부를 때마다 정해 둔 날짜를 기록 파일에 적는다."""

    def __init__(self, state_root, fills=None, code=0, ledger_add=None):
        self.state_root = state_root
        self.fills = fills if fills is not None else {}
        self.code = code
        self.ledger_add = ledger_add or {}
        self.calls = []

    def __call__(self, cmd, stdout=None, stderr=None, env=None, check=False):
        start = cmd[cmd.index("--from") + 1]
        end = cmd[cmd.index("--to") + 1]
        state_dir = cmd[cmd.index("--state-dir") + 1]
        used = int(cmd[cmd.index("--used-credits") + 1])
        self.calls.append((start, end, state_dir, used, env.get("COMPOSE_PROJECT_NAME")))

        key = (start, end)
        days = self.fills.get(key, [])
        if callable(days):
            days = days(len([c for c in self.calls if c[0] == start]))
        with open(f"{state_dir}/news-backfill.jsonl", "a", encoding="utf-8") as f:
            for day in days:
                f.write(json.dumps({"date": day, "stages": {"report": "ok"}}) + "\n")
        credits = self.ledger_add.get(key, 0)
        if credits:
            with open(f"{state_dir}/credit-ledger.jsonl", "a", encoding="utf-8") as f:
                f.write(json.dumps({"actual": {"credits": credits}}) + "\n")

        class Done:
            returncode = self.code
        return Done()


def _all_days(window):
    return [d.isoformat() for d in window.dates()]


def test_windows_run_in_order_and_one_at_a_time(tmp_path):
    w3 = W.w3(REF)
    fills = {
        (str(W.W1.start), str(W.W1.end)): _all_days(W.W1),
        (str(W.W2.start), str(W.W2.end)): _all_days(W.W2),
        (str(w3.start), str(w3.end)): _all_days(w3),
    }
    runner = FakeRun(str(tmp_path), fills)
    summary = sup.supervise(str(tmp_path), REF, runner=runner, sleeper=lambda _s: None)

    assert [c[0] for c in runner.calls] == [
        str(W.W1.start), str(W.W2.start), str(w3.start)
    ]
    assert all(w["stopped"] is None for w in summary["windows"])
    assert [w["finished"] for w in summary["windows"]] == [84, 84, 84]


def test_the_state_dir_is_separate_per_window(tmp_path):
    """창마다 따로 세고 따로 기록한다 — 한 곳에 섞으면 창별 크레딧 비교가 뜻을 잃는다."""
    fills = {(str(W.W1.start), str(W.W1.end)): _all_days(W.W1)}
    runner = FakeRun(str(tmp_path), fills)
    sup.supervise(str(tmp_path), REF, runner=runner, sleeper=lambda _s: None)
    assert runner.calls[0][2].endswith("w1")


def test_the_next_window_waits_for_the_previous_one(tmp_path):
    """앞 창이 덜 끝났으면 다음 창을 시작하지 않는다."""
    half = _all_days(W.W1)[:40]
    runner = FakeRun(str(tmp_path), {(str(W.W1.start), str(W.W1.end)): half}, code=1)
    summary = sup.supervise(str(tmp_path), REF, runner=runner, sleeper=lambda _s: None)

    assert {c[0] for c in runner.calls} == {str(W.W1.start)}   # W2를 부르지 않았다
    assert len(summary["windows"]) == 1
    assert "진전이 없다" in summary["windows"][0]["stopped"]


def test_a_transient_failure_is_retried(tmp_path):
    """한 번에 다 못 끝내도 진전이 있으면 이어서 부른다."""
    days = _all_days(W.W1)

    def by_attempt(n):
        return days[(n - 1) * 30:n * 30]

    runner = FakeRun(str(tmp_path), {(str(W.W1.start), str(W.W1.end)): by_attempt}, code=1)
    summary = sup.supervise(str(tmp_path), REF, runner=runner, sleeper=lambda _s: None)

    w1 = summary["windows"][0]
    assert w1["attempts"] == 3 and w1["finished"] == 84 and w1["stopped"] is None


def test_a_guard_refusal_stops_immediately(tmp_path):
    """예산·디스크 가드가 거절했으면 다시 불러도 같은 답이다."""
    state_dir = tmp_path / "w1"
    state_dir.mkdir()
    (state_dir / "w1.log").write_text(
        "backfill.guards.BudgetExceeded: 시작하지 않는다 — 예상 크레딧 61,575 > 남은 예산 40,000\n",
        encoding="utf-8",
    )
    runner = FakeRun(str(tmp_path), {}, code=1)
    summary = sup.supervise(str(tmp_path), REF, runner=runner, sleeper=lambda _s: None)

    assert len(runner.calls) == 1  # 한 번 부르고 로그를 읽은 뒤 멈춘다
    assert "가드가 거절했다" in summary["windows"][0]["stopped"]


def test_credits_are_recounted_from_the_ledger_before_each_window(tmp_path):
    """앞 창이 실제로 쓴 양이 다음 창의 `--used-credits`에 들어가야 한다."""
    (tmp_path / "old").mkdir()
    (tmp_path / "old" / "credit-ledger.jsonl").write_text(
        json.dumps({"actual": {"credits": 228}}) + "\n", encoding="utf-8"
    )
    fills = {
        (str(W.W1.start), str(W.W1.end)): _all_days(W.W1),
        (str(W.W2.start), str(W.W2.end)): _all_days(W.W2),
    }
    runner = FakeRun(str(tmp_path), fills,
                     ledger_add={(str(W.W1.start), str(W.W1.end)): 15_000})
    sup.supervise(str(tmp_path), REF, runner=runner, sleeper=lambda _s: None)

    assert runner.calls[0][3] == 228            # W1은 그전까지 쓴 것만
    assert runner.calls[1][3] == 228 + 15_000   # W2는 W1이 실제로 쓴 것까지


def test_the_backfill_project_name_is_passed_down(tmp_path):
    """이 이름이 빠지면 배포가 죽이는 본체 컨테이너를 쓰게 된다."""
    runner = FakeRun(str(tmp_path), {(str(W.W1.start), str(W.W1.end)): _all_days(W.W1)})
    sup.supervise(str(tmp_path), REF, runner=runner, sleeper=lambda _s: None)
    assert runner.calls[0][4] == "penguinmilk-backfill"


def test_an_already_finished_window_is_not_started_again(tmp_path):
    """이어서 돌릴 때 끝난 창을 다시 부르지 않는다."""
    state_dir = tmp_path / "w1"
    state_dir.mkdir()
    with open(state_dir / "news-backfill.jsonl", "w", encoding="utf-8") as f:
        for day in _all_days(W.W1):
            f.write(json.dumps({"date": day, "stages": {"report": "ok"}}) + "\n")
    runner = FakeRun(str(tmp_path), {(str(W.W2.start), str(W.W2.end)): _all_days(W.W2)})
    sup.supervise(str(tmp_path), REF, runner=runner, sleeper=lambda _s: None)

    assert [c[0] for c in runner.calls][0] == str(W.W2.start)


def test_a_non_trading_day_counts_as_finished(tmp_path):
    """어느 시장도 열지 않은 날은 파티션이 생길 수 없다 — 끝난 것으로 본다."""
    state_dir = tmp_path / "w1"
    state_dir.mkdir()
    with open(state_dir / "news-backfill.jsonl", "w", encoding="utf-8") as f:
        for index, day in enumerate(_all_days(W.W1)):
            stages = {"etl": "no-trading-day"} if index % 7 in (5, 6) else {"report": "ok"}
            f.write(json.dumps({"date": day, "stages": stages}) + "\n")
    runner = FakeRun(str(tmp_path), {(str(W.W2.start), str(W.W2.end)): _all_days(W.W2)})
    sup.supervise(str(tmp_path), REF, runner=runner, sleeper=lambda _s: None)
    assert [c[0] for c in runner.calls][0] == str(W.W2.start)
