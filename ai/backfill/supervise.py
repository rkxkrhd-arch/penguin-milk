"""확정 창 셋을 순서대로 돌리고, 끊기면 이어서 돌린다 — 009 T015.

<p><b>왜 필요한가.</b> 창 하나가 대략 스무 시간이고 셋이면 이틀이 넘는다. 사람이 그 앞에
앉아 있을 수 없는데, 체인은 단계 하나가 실패하면 그 자리에서 멈춘다(그것이 맞는 동작이다 —
실패를 삼키면 무엇이 빠졌는지 모르게 된다). 그래서 **멈춘 것을 보고 다시 부르는 쪽**을 따로
둔다. 창을 건너뛰지도, 순서를 바꾸지도 않는다.

<pre>
  cd ~/penguinmilk-deploy/current/ai
  setsid nohup python3 -m backfill.supervise \\
    --state-root /home/ubuntu/penguinmilk-deploy/shared/backfill \\
    > /home/ubuntu/penguinmilk-deploy/shared/backfill/supervise.log 2>&1 &lt; /dev/null &amp;
</pre>

<p><b>순서는 `windows.py`가 정한다</b> — W1 코로나 → W2 러우전쟁 → W3 최근 12주. 사건 구간을
먼저 채운다. 동시에 돌리지 않는다: YARN과 크레딧을 서로 빼앗는다(tasks T015).

<p><b>다음 창으로 넘어가는 조건은 "앞 창이 끝났는가"다.</b> 프로세스가 0으로 끝난 것으로는
판정하지 않는다. 기록 파일에 그 창의 날짜가 전부 있어야 한다 — 제목까지 끝났거나, 어느
시장도 열지 않은 날이거나.

<p><b>끝없이 다시 부르지 않는다.</b> 창마다 재시도 상한이 있고, 한 번 돌았는데 끝난 날짜가
하나도 안 늘면 그것은 일시적 실패가 아니라 막힌 것이므로 멈춘다. 예산이 모자라 거절당한
경우도 즉시 멈춘다 — 다시 불러도 같은 답이다.

<p><b>이미 도는 체인이 있으면 시작하지 않는다.</b> 손으로 띄운 창이 돌고 있을 때 감독자가
붙으면 같은 구간을 두 번 처리한다 — 아카이브를 두 번 받고, 같은 군집에 LLM을 두 번 부르고,
상태 파일을 서로 덮는다. 기다리는 쪽을 고른다: 도는 체인이 없어질 때까지 보고 있다가
시작하므로, 손으로 띄운 W1이 끝나면 감독자가 W2부터 이어 간다.

<p><b>창을 채운 뒤 마무리 한 바퀴를 돈다.</b> 체인이 날짜를 다 돌아도 근거 ID 검증에 걸린
군집은 제목이 안 붙어 완료 기록이 남지 않는다. 창의 완료 조건이 "모든 날짜에 완료 기록"
이므로({@link backfill.sweep}) 그대로 두면 조건이 성립하지 않는다. 마무리는 남은 군집만
부르므로 싸고, 줄어드는 동안만 돈다.

<p><b>크레딧은 원장에서 다시 센다.</b> 창을 시작할 때마다 모든 원장의 `actual.credits`를
더해 `--used-credits`로 넘긴다. 앞 창이 실제로 얼마나 썼는지가 그때 반영된다.
"""

import argparse
import json
import logging
import os
import subprocess
import sys
import time
from datetime import date

from backfill import chain, guards, sweep
from backfill import windows as W

LOG = logging.getLogger("backfill-supervise")

# 창 하나를 몇 번까지 다시 부를지. 일시적 실패(네트워크·YARN 경합)는 이 안에서 흡수되고,
# 막힌 것은 아래 "진전이 없으면 멈춘다"가 먼저 잡는다.
MAX_ATTEMPTS = 8

# 다시 부르기 전에 쉬는 시간. 같은 자원을 두고 다투다 실패했다면 바로 다시 부르는 것이
# 도움이 안 된다.
RETRY_SLEEP_SECONDS = 300

# 이미 도는 체인이 없어질 때까지 이 간격으로 본다. 손으로 띄운 창이 끝나기를 기다린다.
WAIT_FOR_IDLE_SECONDS = 300
# 그렇게 기다릴 수 있는 최대 시간. 창 하나가 스무 시간쯤이라 그보다 넉넉하게 둔다.
MAX_WAIT_SECONDS = 36 * 3600

# 예산을 넘겨 거절당했을 때 로그에 남는 문구. 다시 불러도 같은 답이라 즉시 멈춘다.
FATAL_MARKERS = ("BudgetExceeded", "DiskInsufficient", "시작하지 않는다 — 예상 크레딧",
                 "시작하지 않는다 — HDFS", "시작하지 않는다 — 로컬")


def running_chains(pgrep=None) -> list[str]:
    """지금 도는 `backfill.chain` 프로세스의 명령줄. 못 확인하면 빈 목록이다.

    `pgrep`이 없는 환경(테스트·다른 OS)에서는 빈 목록을 돌려준다 — 확인하지 못하는 것을
    "돌고 있다"로 읽으면 감독자가 영영 시작하지 못한다.
    """
    run = pgrep or (lambda: subprocess.run(
        ["pgrep", "-af", "backfill.chain"], capture_output=True, text=True, check=False
    ))
    try:
        done = run()
    except (OSError, subprocess.SubprocessError):
        return []
    if getattr(done, "returncode", 1) != 0:
        return []
    mine = str(os.getpid())
    out = []
    for line in (done.stdout or "").splitlines():
        parts = line.split(None, 1)
        if len(parts) == 2 and parts[0] != mine and "backfill.supervise" not in parts[1]:
            out.append(parts[1])
    return out


def wait_until_idle(pgrep=None, sleeper=time.sleep, clock=time.monotonic) -> bool:
    """도는 체인이 없어질 때까지 기다린다. 기다리다 지치면 False."""
    started = clock()
    while True:
        running = running_chains(pgrep)
        if not running:
            return True
        if clock() - started > MAX_WAIT_SECONDS:
            LOG.error("체인이 %d시간 넘게 돌고 있다 — 감독자는 시작하지 않는다: %s",
                      MAX_WAIT_SECONDS // 3600, running[0][:120])
            return False
        LOG.info("이미 도는 체인이 있다 — 끝나기를 기다린다: %s", running[0][:120])
        sleeper(WAIT_FOR_IDLE_SECONDS)


def ledger_credits(state_root: str) -> int:
    """모든 창의 원장에 적힌 실제 크레딧 합계."""
    total = 0
    for dirpath, _dirs, files in os.walk(state_root):
        if "credit-ledger.jsonl" not in files:
            continue
        with open(os.path.join(dirpath, "credit-ledger.jsonl"), encoding="utf-8") as f:
            for line in f:
                try:
                    row = json.loads(line)
                except ValueError:
                    continue
                total += (row.get("actual") or {}).get("credits") or 0
    return total


def finished_days(state_dir: str) -> set[str]:
    """그 창에서 더 볼 필요가 없는 날짜 — 체인의 재개 판정과 같은 함수를 쓴다."""
    return chain.already_recorded(os.path.join(state_dir, "news-backfill.jsonl"))


def window_state_dir(state_root: str, window: W.Window) -> str:
    return os.path.join(state_root, window.key.lower())


def run_once(window: W.Window, state_dir: str, used_credits: int, log_path: str,
             runner=subprocess.run) -> int:
    """체인을 한 번 부른다. 반환은 종료 코드."""
    os.makedirs(state_dir, exist_ok=True)
    env = dict(os.environ)
    env.setdefault("COMPOSE_PROJECT_NAME", "penguinmilk-backfill")
    env.setdefault("SPARK_DRIVER_PORT_NUM", "7082")
    env.setdefault("SPARK_BLOCKMANAGER_PORT_NUM", "7083")
    cmd = [
        sys.executable, "-m", "backfill.chain",
        "--from", str(window.start), "--to", str(window.end),
        "--state-dir", state_dir, "--used-credits", str(used_credits),
    ]
    LOG.info("%s 시작 — 사용한 크레딧 %d · 로그 %s", window, used_credits, log_path)
    with open(log_path, "a", encoding="utf-8") as out:
        done = runner(cmd, stdout=out, stderr=subprocess.STDOUT, env=env, check=False)
    return done.returncode


def tail(path: str, lines: int = 40) -> str:
    try:
        with open(path, encoding="utf-8", errors="replace") as f:
            return "".join(f.readlines()[-lines:])
    except OSError:
        return ""


def fatal_in_log(path: str) -> str | None:
    text = tail(path, 80)
    for marker in FATAL_MARKERS:
        if marker in text:
            return marker
    return None


def supervise(state_root: str, reference: date, budget_note: str = "",
              runner=subprocess.run, sleeper=time.sleep, pgrep=None,
              clock=time.monotonic, sweeper=sweep.sweep_window,
              budget_credits: int = guards.DEFAULT_BUDGET_CREDITS) -> dict:
    """창 셋을 순서대로. 앞 창이 끝나야 다음 창을 시작한다."""
    summary = {"windows": [], "note": budget_note}
    if not wait_until_idle(pgrep, sleeper, clock):
        summary["stopped"] = "이미 도는 체인이 있어 시작하지 않았다"
        return summary
    for window in W.windows(reference):
        state_dir = window_state_dir(state_root, window)
        wanted = {d.isoformat() for d in window.dates()}
        log_path = os.path.join(state_dir, f"{window.key.lower()}.log")
        os.makedirs(state_dir, exist_ok=True)

        attempt, stopped = 0, None
        while True:
            done = finished_days(state_dir) & wanted
            if len(done) >= len(wanted):
                LOG.info("%s 끝 — %d일 전부 기록에 있다", window, len(done))
                break
            if attempt >= MAX_ATTEMPTS:
                stopped = f"재시도 {MAX_ATTEMPTS}회를 다 썼다 (끝난 날 {len(done)}/{len(wanted)})"
                break

            before = len(done)
            attempt += 1
            code = run_once(window, state_dir, ledger_credits(state_root), log_path, runner)
            after = len(finished_days(state_dir) & wanted)
            LOG.info("%s %d번째 시도 끝 — 종료 %d · 끝난 날 %d → %d",
                     window, attempt, code, before, after)

            marker = fatal_in_log(log_path)
            if marker:
                stopped = f"가드가 거절했다({marker}) — 다시 불러도 같은 답이다"
                break
            if code != 0 and after == before:
                # 한 번 돌았는데 하루도 안 늘었다. 일시적 실패가 아니라 막힌 것이다.
                stopped = f"진전이 없다 (끝난 날 {after}/{len(wanted)}) — 사람이 봐야 한다"
                break
            if after < len(wanted):
                sleeper(RETRY_SLEEP_SECONDS)

        row = {
            "window": str(window),
            "state_dir": state_dir,
            "finished": len(finished_days(state_dir) & wanted),
            "total": len(wanted),
            "attempts": attempt,
            "stopped": stopped,
        }
        # 마무리 한 바퀴 — 날짜를 다 돈 창에만 돈다. 덜 찬 창에 돌리면 아직 오지 않은
        # 날짜를 빈 곳으로 세어 크레딧을 쓴다.
        if not stopped:
            try:
                row["sweep"] = sweeper(
                    window.start, window.end, state_dir,
                    budget_credits, ledger_credits(state_root),
                )
            except Exception as e:  # noqa: BLE001 — 마무리 실패가 다음 창을 막지 않는다
                LOG.exception("%s 마무리 실패 — 창은 채워졌다", window.key)
                row["sweep"] = {"status": f"실패: {e}"}
        summary["windows"].append(row)
        LOG.info("%s 요약 %s", window.key, json.dumps(row, ensure_ascii=False))
        if stopped:
            LOG.error("%s 에서 멈춘다 — 다음 창을 시작하지 않는다: %s", window.key, stopped)
            break
    summary["used_credits"] = ledger_credits(state_root)
    return summary


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="확정 창 셋을 순서대로 돌린다 (009 T015)")
    ap.add_argument("--state-root", default="/home/ubuntu/penguinmilk-deploy/shared/backfill")
    ap.add_argument("--reference", default=None, help="W3의 기준일 (기본 오늘)")
    ap.add_argument("--budget-credits", type=int, default=guards.DEFAULT_BUDGET_CREDITS)
    args = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    reference = date.fromisoformat(args.reference) if args.reference else date.today()
    summary = supervise(args.state_root, reference, budget_credits=args.budget_credits)
    print(json.dumps(summary, ensure_ascii=False, indent=1))
    if summary.get("stopped"):
        return 1
    return 0 if all(not w["stopped"] for w in summary["windows"]) else 1


if __name__ == "__main__":
    sys.exit(main())
