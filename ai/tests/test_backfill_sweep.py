"""창을 채운 뒤 남은 제목을 붙이는 마무리 한 바퀴 (009 T015).

마무리가 지켜야 하는 것은 다섯이다.

1. **남은 것만 부른다** — `report.run`이 제목 없는 라벨 군집만 부르므로 한 바퀴가 싸다.
2. **줄어드는 동안만 돈다** — 근거 ID 검증에 걸린 군집은 끝내 안 붙는다. 그때 더 돌면
   크레딧만 쓴다.
3. **예산을 넘기지 않는다** — 날짜를 부르기 전에 남은 예산을 본다.
4. **확인 못 한 것을 '빈 곳 없음'으로 읽지 않는다** — 그러면 조용히 아무 일도 안 한 채
   성공으로 끝난다.
5. **쓴 크레딧을 원장에 남긴다** — 감독자가 다음 창을 시작할 때 그대로 반영된다.
"""

import json
from datetime import date

from backfill import sweep

FROM, TO = date(2020, 2, 3), date(2020, 4, 26)


class FakeRunner:
    """`day_status_gaps` 조회와 `report.run` 호출을 흉내 낸다. 도커도 PG도 없다."""

    def __init__(self, gap_rounds, credits_per_day=4, report_code=0, gaps_code=0):
        self.gap_rounds = list(gap_rounds)
        self.credits_per_day = credits_per_day
        self.report_code = report_code
        self.gaps_code = gaps_code
        self.gap_calls = 0
        self.retitled: list[str] = []

    def __call__(self, cmd, timeout):
        if "backfill.day_status_gaps" in cmd:
            if self.gaps_code != 0:
                return self.gaps_code, "psycopg.OperationalError"
            index = min(self.gap_calls, len(self.gap_rounds) - 1)
            self.gap_calls += 1
            pairs = self.gap_rounds[index]
            payload = {
                "pairs": pairs,
                "dates": sorted({d for _c, d in pairs}),
                "missing_titles": len(pairs) * 2,
            }
            return 0, json.dumps(payload)
        if "report.run" in cmd:
            day = cmd[cmd.index("--date") + 1]
            self.retitled.append(day)
            return self.report_code, f"LLM {self.credits_per_day}건 — 성공 {self.credits_per_day}"
        raise AssertionError(f"예상 못 한 명령: {cmd}")


def _pairs(*days):
    return [["cn", d] for d in days]


def test_only_the_dates_with_gaps_are_retitled(tmp_path):
    """빈 곳이 있는 날짜만 다시 부른다 — 창 전체를 다시 돌리는 일이 아니다."""
    runner = FakeRunner([_pairs("2020-02-03", "2020-02-05"), []])
    result = sweep.sweep_window(FROM, TO, str(tmp_path), runner=runner)

    assert runner.retitled == ["2020-02-03", "2020-02-05"]
    assert result["remaining"] == 0 and result["status"] == "빈 곳 없음"
    assert result["before"] == 2 and result["passes"] == 1


def test_nothing_runs_when_there_is_no_gap(tmp_path):
    runner = FakeRunner([[]])
    result = sweep.sweep_window(FROM, TO, str(tmp_path), runner=runner)

    assert runner.retitled == []
    assert result["passes"] == 0 and result["credits"] == 0


def test_it_keeps_going_while_the_gap_shrinks(tmp_path):
    runner = FakeRunner([
        _pairs("2020-02-03", "2020-02-05", "2020-02-06"),
        _pairs("2020-02-03", "2020-02-05"),
        _pairs("2020-02-03"),
        [],
    ])
    result = sweep.sweep_window(FROM, TO, str(tmp_path), runner=runner)

    assert result["passes"] == 3 and result["remaining"] == 0
    assert runner.retitled.count("2020-02-03") == 3


def test_it_stops_when_the_gap_stops_shrinking(tmp_path):
    """근거 ID 검증에 걸린 군집은 끝내 안 붙는다. 더 돌면 크레딧만 쓴다."""
    stuck = _pairs("2020-02-03", "2020-02-05")
    runner = FakeRunner([stuck, stuck, stuck])
    result = sweep.sweep_window(FROM, TO, str(tmp_path), runner=runner)

    assert result["status"] == "더 줄지 않는다"
    assert result["passes"] == 1          # 한 바퀴 돌아 보고 안 줄면 멈춘다
    assert result["remaining"] == 2
    assert len(runner.retitled) == 2


def test_the_budget_stops_the_sweep(tmp_path):
    runner = FakeRunner([_pairs("2020-02-03", "2020-02-05")], credits_per_day=100)
    result = sweep.sweep_window(
        FROM, TO, str(tmp_path), budget_credits=1_000, used_credits=950, runner=runner
    )

    assert "예산을 다 썼다" in result["status"]
    assert len(runner.retitled) == 1      # 한 날짜를 부르고 남은 예산이 없어 멈춘다


def test_an_exhausted_budget_runs_nothing(tmp_path):
    runner = FakeRunner([_pairs("2020-02-03")])
    result = sweep.sweep_window(
        FROM, TO, str(tmp_path), budget_credits=1_000, used_credits=1_000, runner=runner
    )
    assert runner.retitled == [] and result["passes"] == 0


def test_an_unreadable_gap_query_is_not_read_as_empty(tmp_path):
    """확인 못 한 것을 '빈 곳 없음'으로 읽으면 조용히 아무 일도 안 하고 성공이 된다."""
    runner = FakeRunner([[]], gaps_code=1)
    result = sweep.sweep_window(FROM, TO, str(tmp_path), runner=runner)

    assert result["status"] == "확인 못 함" and result["remaining"] is None
    assert runner.retitled == []


def test_one_failed_date_does_not_stop_the_rest(tmp_path):
    """마무리는 있는 것을 채우는 일이지 전부 아니면 아무것도 아닌 일이 아니다."""
    runner = FakeRunner([_pairs("2020-02-03", "2020-02-05"), []], report_code=1)
    result = sweep.sweep_window(FROM, TO, str(tmp_path), runner=runner)

    assert runner.retitled == ["2020-02-03", "2020-02-05"]
    assert result["failed_dates"] == ["2020-02-03", "2020-02-05"]


def test_the_spend_lands_in_the_ledger(tmp_path):
    """감독자가 다음 창을 시작할 때 이 크레딧이 반영돼야 한다."""
    runner = FakeRunner([_pairs("2020-02-03", "2020-02-05"), []], credits_per_day=7)
    sweep.sweep_window(FROM, TO, str(tmp_path), runner=runner)

    rows = [json.loads(x) for x in open(tmp_path / "credit-ledger.jsonl", encoding="utf-8")]
    assert len(rows) == 1
    assert rows[0]["actual"]["credits"] == 14      # 두 날짜 × 7
    assert rows[0]["source"] == "sweep"
    assert rows[0]["range"] == {"from": str(FROM), "to": str(TO)}


def test_the_report_call_says_backfill(tmp_path):
    """완료 기록의 출처가 새벽 체인 것과 섞이면 안 된다 (T011)."""
    calls = []

    def runner(cmd, timeout):
        calls.append(cmd)
        if "backfill.day_status_gaps" in cmd:
            n = len([c for c in calls if "backfill.day_status_gaps" in c])
            pairs = _pairs("2020-02-03") if n == 1 else []
            return 0, json.dumps({"pairs": pairs, "dates": [p[1] for p in pairs],
                                  "missing_titles": 0})
        return 0, "LLM 1건"

    sweep.sweep_window(FROM, TO, str(tmp_path), runner=runner)
    report = next(c for c in calls if "report.run" in c)
    assert report[report.index("--source") + 1] == "backfill"
    assert "report-generate" in report[2]
