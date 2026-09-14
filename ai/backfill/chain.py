"""과거 뉴스 백필 체인 — 아카이브 → ETL → 군집 → 제목 (009 FR-005, tasks T012·T013).

<p><b>새 파이프라인을 만들지 않는다.</b> 이미 도는 네 단계를 날짜 루프로 잇기만 한다.
단계마다 재개 장치가 이미 있고, 이 파일은 그것을 **쓰는** 쪽이다.

<pre>
  ① 아카이브   backfill.gdelt_archive   상태 파일의 마지막 슬롯부터 (collector-news-gdelt)
  ② ETL        jobs/etl_news.py         raw/news 파티션 `_SUCCESS` (spark-client)
  ③ 군집·매핑  batch.run                topics 파티션 `_SUCCESS` (ai-batch)
  ④ 제목       report.run               PG `title IS NULL` (report-generate)
</pre>

<p><b>왜 호스트에서 도는가.</b> 네 단계가 서로 다른 이미지에 있다. Spark 잡은
`spark-client`에만, LLM 키는 `report-generate`에만 있다. 한 컨테이너 안에서 전부 부를
수 없으므로 `infra/scheduler/pipeline-daily.sh`와 같은 자리(pm 호스트)에서 `docker exec`로
부른다. 그래서 이 파일은 **표준 라이브러리만 쓴다** — 호스트에 pip 의존을 만들지 않는다.

<pre>
  cd ~/penguinmilk-deploy/current/ai
  python3 -m backfill.chain --from 2026-06-10 --to 2026-06-16
</pre>

<p><b>주 단위로 끊는 이유는 Kafka 보존이다.</b> `ingest.news`는 7일이라 아카이브로 받은
구간을 그 안에 ETL로 넘겨야 한다. 청크 하나가 아카이브 → ETL을 끝내고 다음 청크로 간다.

<p><b>새벽 체인을 피한다.</b> 05:30~07:00에는 같은 YARN 자원을 두고 다투고, 2026-09-10에
그 경합으로 ETL이 3시간 46분 대기한 적이 있다(S15P21E103-213). 기본은 창이 끝날 때까지
기다리고, `--no-wait`면 시작하지 않는다.

<p>실행 전 크레딧·디스크 가드는 {@link backfill.guards}가 판정한다 — 파티션을 하나도
건드리기 전이다(FR-006·FR-007).
"""

import argparse
import json
import logging
import os
import re
import subprocess
import sys
import time
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from datetime import time as dtime

from backfill import guards

LOG = logging.getLogger("backfill-chain")

COUNTRIES = ["kr", "us", "cn", "jp", "de"]
PROJECT = os.environ.get("COMPOSE_PROJECT_NAME", "s15p21e103")
WAREHOUSE = os.environ.get("WAREHOUSE_ROOT", "/warehouse")
HDFS_BIN = os.environ.get("HDFS_BIN", "/opt/hadoop/bin/hdfs")

# Kafka `ingest.news` 보존이 7일이다(plan §Phase 0 R5 — 실제 7~14일이지만 7로 잡는다).
# 아카이브로 받은 구간을 그 안에 ETL로 넘기지 못하면 받은 것이 사라진다.
CHUNK_DAYS = 7

# 아카이브를 청크 시작일보다 **하루 먼저** 받는다.
#
# `etl_news.py`는 기사의 게시 시각을 거래일에 귀속시킨 뒤(`attribute_trading_day`)
# `--date`와 같은 날짜만 파티션에 쓴다. 장 마감 뒤에 나온 기사는 **다음 거래일**로 간다.
# 그래서 D의 파티션을 채우려면 D-1 마감 뒤 기사가 Kafka에 있어야 한다. 하루를 더 받지
# 않으면 청크 첫날이 오전치만 담긴 채 `_SUCCESS`가 붙고, 그 뒤로는 끝난 날로 보인다.
ARCHIVE_LEAD_DAYS = 1

# 단계별 상한. ETL은 새벽 체인과 같은 값을 쓴다(`PIPELINE_SPARK_STEP_TIMEOUT` 1200).
# YARN이 자원을 안 주면 `spark-submit`은 실패가 아니라 **영원히 기다린다**.
TIMEOUTS = {"archive": 7200, "etl": 1200, "batch": 900, "report": 1800}

# 새벽 체인(05:30 시작, 실측 12~15분이지만 여유를 둔다) 시간대 — KST 기준.
AVOID_FROM, AVOID_TO = dtime(5, 30), dtime(7, 0)

# `report.run`이 찍는 요청 건수 — 실제 크레딧의 근거다(토픽당 1콜).
LLM_LINE = re.compile(r"LLM (\d+)건")
TOPIC_LINE = re.compile(r"토픽 (\d+)")


class StageFailed(RuntimeError):
    """단계 하나가 실패했다. 그때까지 끝난 날짜는 마커와 기록으로 남아 재개할 수 있다."""


@dataclass
class DayResult:
    day: str
    stages: dict = field(default_factory=dict)
    topics: int = 0
    llm_requests: int = 0
    skipped: bool = False

    def as_record(self) -> dict:
        return {
            "date": self.day,
            "stages": self.stages,
            "topics": self.topics,
            "llm_requests": self.llm_requests,
            "skipped": self.skipped,
        }


def run_command(cmd: list[str], timeout: int) -> tuple[int, str]:
    """명령 하나를 돌리고 (종료코드, 출력)을 준다. 테스트는 이 함수를 대역으로 바꾼다."""
    try:
        done = subprocess.run(
            cmd, capture_output=True, text=True, timeout=timeout, check=False
        )
    except subprocess.TimeoutExpired:
        return 124, f"시간 초과 {timeout}초: {' '.join(cmd)}"
    return done.returncode, (done.stdout or "") + (done.stderr or "")


def docker_exec(service: str, args: list[str]) -> list[str]:
    """`pipeline-daily.sh`의 `run()`과 같은 호출 모양."""
    return ["docker", "exec", f"{PROJECT}-{service}-1", *args]


def spark_submit(date_str: str) -> list[str]:
    """ETL 명령. **인자를 손으로 재구성하지 않는다** — 새벽 체인이 쓰는 환경 변수를 그대로 읽는다.

    2026-09-06에 `spark.jars.ivy`와 kafka 커넥터를 빠뜨린 명령으로 두 번 죽은 적이 있다
    (S15P21E103-187). 여기서도 같은 변수를 읽어 같은 문자열을 만든다.
    """
    extra = []
    for var in ("SPARK_JARS", "SPARK_PY", "PY_FILES"):
        extra += os.environ.get(var, "").split()
    if os.environ.get("SPARK_DRIVER_HOST"):
        extra += [
            "--conf", f"spark.driver.host={os.environ['SPARK_DRIVER_HOST']}",
            "--conf", "spark.driver.bindAddress=0.0.0.0",
            "--conf", "spark.driver.port=7078",
            "--conf", "spark.driver.blockManager.port=7079",
        ]
    return docker_exec(
        "spark-client",
        ["timeout", "-k", "60", str(TIMEOUTS["etl"]), "/opt/spark/bin/spark-submit",
         "--master", "yarn", *extra, "/opt/spark-jobs/etl_news.py", "--date", date_str],
    )


def partition_done(day: str, country: str, kind: str, runner=run_command) -> bool:
    """HDFS 파티션에 `_SUCCESS`가 있는가. 없거나 확인 못 하면 False(다시 처리한다)."""
    path = f"{WAREHOUSE}/{kind}/country={country}/date={day}/_SUCCESS"
    code, _ = runner([HDFS_BIN, "dfs", "-test", "-e", path], 120)
    return code == 0


def already_recorded(state_file: str) -> set[str]:
    """기록 파일에 완료로 남은 날짜. 파일이 없거나 줄이 깨져도 다시 처리할 뿐 데이터는 안전하다."""
    done = set()
    if not os.path.exists(state_file):
        return done
    with open(state_file, encoding="utf-8") as f:
        for line in f:
            try:
                row = json.loads(line)
            except ValueError:
                continue
            if not row.get("date") or row.get("skipped"):
                continue
            if row.get("stages", {}).get("report") == "ok":
                done.add(row["date"])
    return done


def dates_between(from_date: date, to_date: date) -> list[str]:
    days = (to_date - from_date).days + 1
    return [(from_date + timedelta(i)).isoformat() for i in range(days)]


def chunks(days: list[str], size: int) -> list[list[str]]:
    return [days[i:i + size] for i in range(0, len(days), size)]


def in_avoid_window(now: datetime) -> bool:
    return AVOID_FROM <= now.time() < AVOID_TO


def wait_out_window(sleeper=time.sleep, clock=datetime.now) -> None:
    """새벽 체인 창이면 끝날 때까지 기다린다. 창 밖이면 아무것도 하지 않는다."""
    while in_avoid_window(clock()):
        LOG.info("새벽 체인 시간대(%s~%s) — 끝날 때까지 기다린다", AVOID_FROM, AVOID_TO)
        sleeper(300)


def _count(pattern: re.Pattern, text: str) -> int:
    return sum(int(m) for m in pattern.findall(text))


def process_day(
    day: str,
    countries: list[str],
    runner,
    skip_stage_check: bool = False,
) -> DayResult:
    """날짜 하나 — ETL → 국가별 군집 → 제목. 각 단계는 이미 끝났으면 건너뛴다."""
    result = DayResult(day=day)

    if not skip_stage_check and all(partition_done(day, c, "raw/news", runner) for c in countries):
        result.stages["etl"] = "skip"
    else:
        code, out = runner(spark_submit(day), TIMEOUTS["etl"])
        result.stages["etl"] = "ok" if code == 0 else f"fail({code})"
        if code != 0:
            raise StageFailed(f"{day} ETL 실패({code}) — {out.strip()[-400:]}")

    for country in countries:
        key = f"batch:{country}"
        if not skip_stage_check and partition_done(day, country, "topics", runner):
            result.stages[key] = "skip"
            continue
        code, out = runner(
            docker_exec("ai-batch", ["python", "-m", "batch.run", "--date", day,
                                     "--country", country]),
            TIMEOUTS["batch"],
        )
        result.stages[key] = "ok" if code == 0 else f"fail({code})"
        if code != 0:
            raise StageFailed(f"{day} {country} 군집 실패({code}) — {out.strip()[-400:]}")
        result.topics += _count(TOPIC_LINE, out)

    code, out = runner(
        docker_exec("report-generate", ["python", "-m", "report.run", "--date", day]),
        TIMEOUTS["report"],
    )
    result.stages["report"] = "ok" if code == 0 else f"fail({code})"
    if code != 0:
        raise StageFailed(f"{day} 제목 실패({code}) — {out.strip()[-400:]}")
    result.llm_requests = _count(LLM_LINE, out)
    return result


def run_chain(
    from_date: date,
    to_date: date,
    countries: list[str] | None = None,
    state_dir: str = "/state",
    chunk_days: int = CHUNK_DAYS,
    budget_credits: int = guards.DEFAULT_BUDGET_CREDITS,
    used_credits: int = 0,
    runner=run_command,
    skip_archive: bool = False,
    archive_lead_days: int = ARCHIVE_LEAD_DAYS,
    wait_window: bool = True,
    clock=datetime.now,
    sleeper=time.sleep,
    hdfs_free=None,
    local_free=None,
) -> dict:
    """구간 전체를 청크로 돌린다. 가드 → 청크마다(아카이브 → 날짜별 ETL·군집·제목) → 기록."""
    countries = countries or COUNTRIES
    days = dates_between(from_date, to_date)
    state_file = os.path.join(state_dir, "news-backfill.jsonl")
    ledger = os.path.join(state_dir, "credit-ledger.jsonl")
    os.makedirs(state_dir, exist_ok=True)

    # ── 실행 전 가드 (FR-006·FR-007) — 아카이브 한 파일도 받기 전이다 ─────────
    model, rate = _model_rate()
    estimate = guards.estimate_backfill(from_date, to_date, countries, rate, model)
    for line in estimate.lines():
        LOG.info("  %s", line)
    guards.ensure_budget(estimate, budget_credits, used_credits)
    free_hdfs = (hdfs_free or (lambda: guards.hdfs_free_bytes(hdfs_bin=HDFS_BIN)))()
    free_local = (local_free or guards.local_free_bytes)()
    if free_hdfs < 0 or free_local < 0:
        raise guards.DiskInsufficient(
            f"시작하지 않는다 — 여유 공간을 확인할 수 없다(HDFS {free_hdfs} · 로컬 {free_local})"
        )
    guards.ensure_disk(estimate, free_hdfs, free_local)

    done_days = already_recorded(state_file)
    todo = [d for d in days if d not in done_days]
    LOG.info(
        "뉴스 백필 시작 — %s~%s · %d일(기록으로 건너뜀 %d) · 청크 %d일 · 국가 %s",
        from_date, to_date, len(todo), len(days) - len(todo), chunk_days, ",".join(countries),
    )

    started = time.time()
    results: list[DayResult] = []
    topics = llm_requests = 0
    try:
        for group in chunks(todo, chunk_days):
            if wait_window:
                wait_out_window(sleeper, clock)
            elif in_avoid_window(clock()):
                raise StageFailed("새벽 체인 시간대라 시작하지 않는다(--no-wait)")

            if not skip_archive:
                archive_from = (
                    date.fromisoformat(group[0]) - timedelta(days=archive_lead_days)
                ).isoformat()
                code, out = runner(
                    docker_exec(
                        "collector-news-gdelt",
                        ["python", "-m", "backfill.gdelt_archive", "--from", archive_from,
                         "--to", group[-1], "--state-file", "/state/gdelt_archive_offset.txt"],
                    ),
                    TIMEOUTS["archive"],
                )
                if code != 0:
                    raise StageFailed(f"{archive_from}~{group[-1]} 아카이브 실패({code}) — "
                                      f"{out.strip()[-400:]}")

            for day in group:
                day_result = process_day(day, countries, runner)
                results.append(day_result)
                topics += day_result.topics
                llm_requests += day_result.llm_requests
                _append(state_file, day_result.as_record())
                LOG.info("%s 완료 — 토픽 %d · 제목 요청 %d", day,
                         day_result.topics, day_result.llm_requests)
    finally:
        elapsed = time.time() - started
        actual_credits = llm_requests * rate
        guards.record_run(
            guards.run_record(
                estimate, topics, actual_credits,
                range={"from": str(from_date), "to": str(to_date)},
                countries=countries,
                days={"requested": len(days), "processed": len(results),
                      "already_done": len(days) - len(todo)},
                llm_requests=llm_requests,
                elapsed_seconds=round(elapsed, 1),
                source="chain",
            ),
            ledger,
        )

    summary = {
        "days": len(days),
        "processed": len(results),
        "skipped": len(days) - len(todo),
        "topics": topics,
        "llm_requests": llm_requests,
        "expected_credits": estimate.credits,
        "actual_credits": llm_requests * rate,
        "credit_deviation": round(
            guards.deviation_ratio(estimate.credits, llm_requests * rate), 4
        ),
        "elapsed_seconds": round(time.time() - started, 1),
        "state_file": state_file,
        "ledger": ledger,
    }
    LOG.info(
        "뉴스 백필 끝 — 처리 %d일 · 토픽 %d · 제목 요청 %d · 예상 크레딧 %d · 실제 %d(오차 %.0f%%)",
        summary["processed"], topics, llm_requests, estimate.credits,
        summary["actual_credits"], summary["credit_deviation"] * 100,
    )
    return summary


def _model_rate() -> tuple[str, int]:
    """모델과 토픽당 크레딧. 호스트에서 도므로 `report.run`을 import하지 않고 환경 변수를 읽는다."""
    return guards.credits_for()


def _append(path: str, row: dict) -> None:
    """날짜 하나의 결과를 한 줄로 덧붙인다.

    <p><b>여기가 R7(열람 가능 구간) 기록이 붙을 자리다.</b> 기록 방식이 아직 결정 전이라
    (표인지 파일인지) 지금은 파일만 남긴다. 결정이 나면 이 함수 안에서 같은 사실을 그쪽에
    한 번 더 쓰면 되고, 호출부는 바뀌지 않는다.
    """
    with open(path, "a", encoding="utf-8") as f:
        f.write(json.dumps({"recorded_at": datetime.now().astimezone().isoformat(), **row},
                           ensure_ascii=False) + "\n")
        f.flush()
        os.fsync(f.fileno())


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="과거 뉴스 백필 체인 — 재개 가능")
    ap.add_argument("--from", dest="from_date", required=True, help="YYYY-MM-DD")
    ap.add_argument("--to", dest="to_date", required=True, help="YYYY-MM-DD")
    ap.add_argument("--countries", default=",".join(COUNTRIES))
    ap.add_argument("--state-dir", default="/home/ubuntu/penguinmilk-deploy/shared/backfill/news")
    ap.add_argument("--chunk-days", type=int, default=CHUNK_DAYS,
                    help="Kafka 보존 7일보다 크게 잡지 않는다")
    ap.add_argument("--budget-credits", type=int, default=guards.DEFAULT_BUDGET_CREDITS)
    ap.add_argument("--used-credits", type=int, default=0)
    ap.add_argument("--skip-archive", action="store_true",
                    help="아카이브를 건너뛴다 — 이미 Kafka에 넣은 구간을 다시 돌릴 때")
    ap.add_argument("--archive-lead-days", type=int, default=ARCHIVE_LEAD_DAYS,
                    help="청크 시작일보다 며칠 먼저 아카이브를 받을지 (마감 뒤 기사 귀속)")
    ap.add_argument("--no-wait", action="store_true",
                    help="새벽 체인 시간대면 기다리지 않고 시작하지 않는다")
    args = ap.parse_args(argv)

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    if args.chunk_days > CHUNK_DAYS:
        raise SystemExit(f"--chunk-days는 {CHUNK_DAYS} 이하다 — Kafka 보존이 7일이다")
    summary = run_chain(
        date.fromisoformat(args.from_date),
        date.fromisoformat(args.to_date),
        [c.strip() for c in args.countries.split(",") if c.strip()],
        args.state_dir,
        args.chunk_days,
        args.budget_credits,
        args.used_credits,
        skip_archive=args.skip_archive,
        archive_lead_days=args.archive_lead_days,
        wait_window=not args.no_wait,
    )
    print(json.dumps(summary, ensure_ascii=False, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
