"""확정 창 셋을 순서대로 돌리는 감독자 (009 T015).

감독자가 지켜야 하는 것은 넷이다.

1. **순서를 바꾸지 않는다** — W1 → W2 → W3. 동시에 돌리면 YARN과 크레딧을 서로 빼앗는다.
2. **앞 창이 끝나야 다음을 시작한다** — 판정은 프로세스 종료 코드가 아니라 기록 파일이다.
3. **끝없이 다시 부르지 않는다** — 진전이 없으면 멈추고, 가드가 거절했으면 즉시 멈춘다.
4. **크레딧을 원장에서 다시 센다** — 창마다 그때까지 실제로 쓴 양을 넘긴다.
5. **이미 도는 체인이 있으면 붙지 않는다** — 같은 구간을 두 번 처리하면 아카이브를 두 번
   받고 같은 군집에 LLM을 두 번 부른다.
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


# ── 이미 도는 체인 ─────────────────────────────────────────────────────────────


class FakePgrep:
    """`pgrep -af backfill.chain`의 답을 흉내 낸다. 부를 때마다 한 줄씩 줄어든다."""

    def __init__(self, rounds):
        self.rounds = list(rounds)
        self.calls = 0

    def __call__(self):
        out = self.rounds[min(self.calls, len(self.rounds) - 1)]
        self.calls += 1

        class Done:
            returncode = 0 if out else 1
            stdout = out
        return Done()


def test_the_supervisor_waits_for_a_hand_started_window(tmp_path):
    """손으로 띄운 창이 끝나면 감독자가 이어 간다."""
    pgrep = FakePgrep([
        "4161760 python3 -m backfill.chain --from 2020-02-03 --to 2020-04-26\n",
        "4161760 python3 -m backfill.chain --from 2020-02-03 --to 2020-04-26\n",
        "",
    ])
    runner = FakeRun(str(tmp_path), {(str(W.W2.start), str(W.W2.end)): _all_days(W.W2)})
    state_dir = tmp_path / "w1"
    state_dir.mkdir()
    with open(state_dir / "news-backfill.jsonl", "w", encoding="utf-8") as f:
        for day in _all_days(W.W1):
            f.write(json.dumps({"date": day, "stages": {"report": "ok"}}) + "\n")

    sup.supervise(str(tmp_path), REF, runner=runner, sleeper=lambda _s: None, pgrep=pgrep)

    assert pgrep.calls == 3                       # 두 번 기다리고 세 번째에 시작했다
    assert runner.calls[0][0] == str(W.W2.start)  # 끝난 W1은 건너뛰었다


def test_the_supervisor_gives_up_if_a_chain_never_ends(tmp_path):
    pgrep = FakePgrep(["9 python3 -m backfill.chain --from 2020-02-03 --to 2020-04-26\n"])
    runner = FakeRun(str(tmp_path), {})
    ticks = iter([0, sup.MAX_WAIT_SECONDS + 1])

    summary = sup.supervise(str(tmp_path), REF, runner=runner, sleeper=lambda _s: None,
                            pgrep=pgrep, clock=lambda: next(ticks))

    assert summary["stopped"] == "이미 도는 체인이 있어 시작하지 않았다"
    assert runner.calls == []


def test_the_supervisor_does_not_count_itself(tmp_path):
    """감독자 자신의 명령줄에도 `backfill.chain`이 들어 있지 않아야 한다."""
    import os as _os

    pgrep = FakePgrep([f"{_os.getpid()} python3 -m backfill.supervise --state-root /x\n"])
    assert sup.running_chains(pgrep) == []


def test_an_unavailable_pgrep_does_not_block_the_supervisor():
    """확인하지 못하는 것을 '돌고 있다'로 읽으면 감독자가 영영 시작하지 못한다."""
    def boom():
        raise OSError("pgrep이 없다")

    assert sup.running_chains(boom) == []


# ── 마무리 한 바퀴 ─────────────────────────────────────────────────────────────


def test_the_sweep_runs_after_a_window_is_filled(tmp_path):
    """창의 날짜를 다 돈 뒤에 남은 제목을 붙인다 — 완료 조건이 그것을 요구한다."""
    swept = []

    def sweeper(start, end, state_dir, budget, used):
        swept.append((str(start), str(end), state_dir, used))
        return {"status": "빈 곳 없음", "credits": 12}

    runner = FakeRun(str(tmp_path), {(str(W.W1.start), str(W.W1.end)): _all_days(W.W1)},
                     ledger_add={(str(W.W1.start), str(W.W1.end)): 15_000})
    summary = sup.supervise(str(tmp_path), REF, runner=runner, sleeper=lambda _s: None,
                            sweeper=sweeper)

    assert swept[0][:2] == (str(W.W1.start), str(W.W1.end))
    assert swept[0][3] == 15_000                      # 그 창이 쓴 크레딧이 반영된다
    assert summary["windows"][0]["sweep"]["status"] == "빈 곳 없음"


def test_a_half_filled_window_is_not_swept(tmp_path):
    """덜 찬 창에 마무리를 돌리면 아직 오지 않은 날짜를 빈 곳으로 세어 크레딧을 쓴다."""
    swept = []

    def sweeper(*args):
        swept.append(args)
        return {}

    runner = FakeRun(str(tmp_path), {(str(W.W1.start), str(W.W1.end)): _all_days(W.W1)[:40]},
                     code=1)
    summary = sup.supervise(str(tmp_path), REF, runner=runner, sleeper=lambda _s: None,
                            sweeper=sweeper)

    assert swept == []
    assert "sweep" not in summary["windows"][0]


def test_a_failing_sweep_does_not_block_the_next_window(tmp_path):
    """마무리는 채워진 창을 더 낫게 하는 일이다. 거기서 죽으면 다음 창을 못 채운다."""
    def sweeper(*_args):
        raise RuntimeError("report-generate가 없다")

    fills = {
        (str(W.W1.start), str(W.W1.end)): _all_days(W.W1),
        (str(W.W2.start), str(W.W2.end)): _all_days(W.W2),
    }
    runner = FakeRun(str(tmp_path), fills)
    summary = sup.supervise(str(tmp_path), REF, runner=runner, sleeper=lambda _s: None,
                            sweeper=sweeper)

    assert "실패" in summary["windows"][0]["sweep"]["status"]
    assert [c[0] for c in runner.calls][1] == str(W.W2.start)   # W2는 그대로 돈다
