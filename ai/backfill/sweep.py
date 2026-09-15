"""창을 다 채운 뒤 남은 제목을 붙이는 마무리 한 바퀴 — 009 T015.

<p><b>무엇을 고치는가.</b> 체인은 `report.run`이 0으로 끝나면 그 날짜를 끝난 것으로 적는다.
그런데 근거 ID 검증에 걸린 군집은 제목이 그 실행에서 안 붙고, 그러면 완료 기록이 남지
않는다(T011의 판정이 "제목이 다 붙었는가"라 그것이 맞다). 체인 쪽 기록에는 끝난 날로 남아
**재개가 그 날짜를 건너뛰므로 남은 제목을 다시 시도할 사람이 없다.** 그 자리를 이 모듈이
메운다. 창의 완료 조건이 "모든 날짜에 완료 기록"이므로(T015) 이것이 없으면 조건이 성립하지
않는다.

<pre>
  cd ~/penguinmilk-deploy/current/ai
  COMPOSE_PROJECT_NAME=penguinmilk-backfill python3 -m backfill.sweep \\
    --from 2020-02-03 --to 2020-04-26 \\
    --state-dir /home/ubuntu/penguinmilk-deploy/shared/backfill/w1
</pre>

<p><b>싸다.</b> `report.run`은 제목이 없는 **라벨 군집만** 부른다(`_pending_clusters` ∩
Parquet 라벨). 이미 붙은 군집에는 LLM을 부르지 않으므로, 한 바퀴의 비용은 남은 몇 건뿐이다.
2026-07-15 1일치 E2E에서 재시도가 9 → 7 → 5 → 3으로 줄었다.

<p><b>끝까지 붙지는 않는다.</b> 같은 실측에서 194개 중 2개가 끝내 안 붙었다. 그래서 이
모듈은 "다 붙일 때까지"가 아니라 **줄어드는 동안만** 돈다. 한 바퀴를 돌았는데 빈 곳이 줄지
않으면 그 이상은 크레딧만 쓰는 것이므로 멈추고, 남은 것을 목록으로 남긴다.

<p><b>예산을 넘기지 않는다.</b> 날짜 하나를 부르기 전에 남은 예산을 보고, 없으면 멈춘다.
쓴 크레딧은 원장에 한 줄로 남아 감독자가 다음 창을 시작할 때 그대로 반영된다.
"""

import argparse
import json
import logging
import os
import sys
from datetime import date

from backfill import chain, guards

LOG = logging.getLogger("backfill-sweep")

# 몇 바퀴까지 돌지. 재시도가 수렴하므로 이 값에 닿기 전에 "줄지 않는다"가 먼저 멈춘다.
MAX_PASSES = 3


def read_gaps(from_date: date, to_date: date, runner=chain.run_command) -> dict | None:
    """완료 기록이 없는 국가 × 날짜. 확인하지 못하면 None.

    **None을 빈 목록으로 읽지 않는다** — 그러면 확인 못 한 것이 "빈 곳이 없다"가 되어
    마무리가 조용히 아무 일도 안 한 채 성공으로 끝난다.
    """
    code, out = runner(
        chain.docker_exec("ai-batch", [
            "python", "-m", "backfill.day_status_gaps",
            "--from", str(from_date), "--to", str(to_date),
        ]),
        chain.TIMEOUTS["probe"],
    )
    if code != 0:
        LOG.warning("빈 곳을 확인하지 못했다(%d) — %s", code, out.strip()[-200:])
        return None
    for line in reversed(out.strip().splitlines()):
        line = line.strip()
        if line.startswith("{") and line.endswith("}"):
            try:
                return json.loads(line)
            except ValueError:
                return None
    return None


def retitle(day: str, runner=chain.run_command) -> tuple[int, int]:
    """그 날짜의 제목 단계를 다시 부른다. (종료 코드, 쓴 크레딧)."""
    code, out = runner(
        chain.docker_exec("report-generate", [
            "python", "-m", "report.run", "--source", "backfill", "--date", day,
        ]),
        chain.TIMEOUTS["report"],
    )
    return code, sum(int(m) for m in chain.LLM_LINE.findall(out))


def sweep_window(
    from_date: date,
    to_date: date,
    state_dir: str,
    budget_credits: int = guards.DEFAULT_BUDGET_CREDITS,
    used_credits: int = 0,
    runner=chain.run_command,
    max_passes: int = MAX_PASSES,
) -> dict:
    """창 하나의 남은 제목을 붙인다. 줄어드는 동안만 돈다."""
    ledger = os.path.join(state_dir, "credit-ledger.jsonl")
    spent = passes = 0
    failed: list[str] = []
    gaps = read_gaps(from_date, to_date, runner)
    if gaps is None:
        return {"status": "확인 못 함", "passes": 0, "credits": 0, "remaining": None}
    first = len(gaps["pairs"])
    stopped = None

    while passes < max_passes and gaps["pairs"]:
        if used_credits + spent >= budget_credits:
            stopped = f"예산을 다 썼다 ({used_credits + spent:,}/{budget_credits:,})"
            break
        passes += 1
        LOG.info("마무리 %d바퀴 — 빈 곳 %d(국가×날짜) · 제목 미부착 %d건 · 날짜 %d개",
                 passes, len(gaps["pairs"]), gaps["missing_titles"], len(gaps["dates"]))
        for day in gaps["dates"]:
            if used_credits + spent >= budget_credits:
                stopped = f"예산을 다 썼다 ({used_credits + spent:,}/{budget_credits:,})"
                break
            code, credits = retitle(day, runner)
            spent += credits
            if code != 0:
                # 한 날짜가 실패해도 나머지는 돈다 — 마무리는 있는 것을 채우는 일이지
                # 전부 아니면 아무것도 아닌 일이 아니다.
                LOG.warning("%s 제목 재시도 실패(%d)", day, code)
                failed.append(day)
        if stopped:
            break

        after = read_gaps(from_date, to_date, runner)
        if after is None:
            stopped = "빈 곳을 다시 확인하지 못했다"
            break
        if len(after["pairs"]) >= len(gaps["pairs"]):
            # 줄지 않았다. 더 돌면 크레딧만 쓴다 — 근거 ID 검증에 걸린 군집은 끝내 안 붙는다.
            gaps = after
            stopped = "더 줄지 않는다"
            break
        gaps = after

    result = {
        "status": stopped or ("빈 곳 없음" if not gaps["pairs"] else "바퀴 상한"),
        "passes": passes,
        "credits": spent,
        "before": first,
        "remaining": len(gaps["pairs"]),
        "remaining_pairs": gaps["pairs"][:20],
        "missing_titles": gaps["missing_titles"],
        "failed_dates": failed,
    }
    guards.record_run(
        {
            "source": "sweep",
            "range": {"from": str(from_date), "to": str(to_date)},
            "actual": {"topics": 0, "credits": spent},
            "sweep": result,
        },
        ledger,
    )
    LOG.info("마무리 끝 — %s · %d바퀴 · 크레딧 %d · 빈 곳 %d → %d",
             result["status"], passes, spent, first, result["remaining"])
    return result


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="창의 남은 제목을 붙인다 (009 T015 마무리)")
    ap.add_argument("--from", dest="from_date", required=True, help="YYYY-MM-DD")
    ap.add_argument("--to", dest="to_date", required=True, help="YYYY-MM-DD")
    ap.add_argument("--state-dir", required=True, help="그 창의 상태 디렉터리 (원장이 여기 있다)")
    ap.add_argument("--budget-credits", type=int, default=guards.DEFAULT_BUDGET_CREDITS)
    ap.add_argument("--used-credits", type=int, default=0)
    ap.add_argument("--max-passes", type=int, default=MAX_PASSES)
    args = ap.parse_args(argv)

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    result = sweep_window(
        date.fromisoformat(args.from_date),
        date.fromisoformat(args.to_date),
        args.state_dir,
        args.budget_credits,
        args.used_credits,
        max_passes=args.max_passes,
    )
    print(json.dumps(result, ensure_ascii=False, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
