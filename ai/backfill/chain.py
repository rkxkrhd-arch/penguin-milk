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
from zoneinfo import ZoneInfo

from backfill import guards

LOG = logging.getLogger("backfill-chain")

COUNTRIES = ["kr", "us", "cn", "jp", "de"]
# 국가 파티션이 따르는 거래일 달력. **`jobs/etl_news.py`의 `COUNTRY_MARKET`과 같아야 한다**
# (`tests/test_backfill_chain.py`가 그 파일을 읽어 대조한다). ETL은 기사를 이 시장의
# 거래일에 귀속하므로 어느 시장도 열지 않은 날에는 파티션이 아예 생기지 않는다.
COUNTRY_MARKET = {"kr": "KR", "us": "US", "cn": "US", "jp": "US", "de": "US"}
PROJECT = os.environ.get("COMPOSE_PROJECT_NAME", "s15p21e103")

# 드라이버가 **자기를 광고하는** 포트다. 기본값은 새벽 체인과 같은 7078·7079이고
# `pipeline-daily.sh`가 쓰는 값과 일치해야 한다(`tests/test_backfill_chain.py`가 본다).
#
# **백필을 별도 프로젝트로 돌릴 때는 이 값을 바꿔야 한다**(009 T015 · S15P21E103-243).
# 컨테이너를 따로 띄우는 것만으로는 부족하다 — 드라이버는 `spark.driver.host:이 포트`로
# 자기를 알리고 executor가 그 주소로 되붙으므로, 두 프로젝트가 같은 포트를 광고하면
# 바인드가 충돌하거나 executor가 **엉뚱한 드라이버에 연결된다.**
#
#   COMPOSE_PROJECT_NAME=penguinmilk-backfill \
#   SPARK_DRIVER_PORT_NUM=7082 SPARK_BLOCKMANAGER_PORT_NUM=7083 \
#   python3 -m backfill.chain --from ... --to ...
#
# 그 포트는 `deploy/compose.backfill.yml`이 **같은 번호로 공개**하고
# `infra/firewall/docker-postgres-allowlist.sh`가 열어 준다. 셋 중 하나만 어긋나도
# executor가 드라이버를 못 찾아 잡이 멈춘다.
DRIVER_PORT = os.environ.get("SPARK_DRIVER_PORT_NUM", "7078")
BLOCKMANAGER_PORT = os.environ.get("SPARK_BLOCKMANAGER_PORT_NUM", "7079")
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
TIMEOUTS = {"archive": 10800, "etl": 1200, "batch": 900, "report": 1800, "zip": 120,
            "probe": 120}

# 새벽 체인(05:30 시작, 실측 12~15분이지만 여유를 둔다) 시간대 — **KST 기준이다.**
#
# pm 호스트의 시계는 UTC다(컨테이너만 `TZ=Asia/Seoul`이다). 이 파일은 호스트에서 도므로
# `datetime.now()`를 그대로 쓰면 05:30~07:00 **UTC**를 피하게 된다 — 그것은 KST
# 14:30~16:00이고, 정작 새벽 체인이 도는 KST 05:30(= UTC 20:30)은 피하지 않는다.
# 낮에 멀쩡히 기다리고 밤에 YARN을 두고 다투는 정반대 동작이라 시계를 KST로 고정한다.
KST = ZoneInfo("Asia/Seoul")
AVOID_FROM, AVOID_TO = dtime(5, 30), dtime(7, 0)

# `report.run`이 찍는 요청 건수 — 실제 크레딧의 근거다(토픽당 1콜).
LLM_LINE = re.compile(r"LLM (\d+)건")
TOPIC_LINE = re.compile(r"토픽 (\d+)")
# `backfill.gdelt_archive`의 마지막 줄. 파일을 받았는데 발행이 0이면 하류가 조용히
# 빈 채로 완료되므로 여기서 멈춘다(`check_archive_output`).
ARCHIVE_DONE_LINE = re.compile(r"아카이브 수집 완료 — 파일 (\d+) · 발행 (\d+)건")


class StageFailed(RuntimeError):
    """단계 하나가 실패했다. 그때까지 끝난 날짜는 마커와 기록으로 남아 재개할 수 있다."""


# 어느 시장도 열지 않아 파티션이 생길 수 없는 날. 완료와 구분해서 적는다 —
# 나중에 기록을 읽는 쪽이 "토픽 0건인 거래일"과 헷갈리면 안 된다.
NO_TRADING_DAY = "no-trading-day"


@dataclass
class DayResult:
    day: str
    stages: dict = field(default_factory=dict)
    topics: int = 0
    llm_requests: int = 0
    skipped: bool = False
    elapsed_seconds: float = 0.0

    def as_record(self) -> dict:
        return {
            "date": self.day,
            "stages": self.stages,
            "topics": self.topics,
            "llm_requests": self.llm_requests,
            "skipped": self.skipped,
            "elapsed_seconds": round(self.elapsed_seconds, 1),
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


# `pipeline-daily.sh`가 `spark-submit`에 붙이는 인자. **그 스크립트는 이 값들을 환경에서
# 받지 않고 자기 안에서 만든다** — 쉘 지역 변수라 호스트 환경에는 없다. 그래서 여기서 같은
# 기본값을 다시 적고, `tests/test_backfill_chain.py`가 그 스크립트를 읽어 값이 어긋나면
# 실패시킨다. 값이 하나라도 빠지면 ETL이 `Failed to find data source: kafka`나
# `ClassNotFoundException: org.postgresql.Driver`로 죽는다(S15P21E103-187).
SPARK_DEFAULTS = {
    "SPARK_JDBC_VERSION": "42.7.4",
    "SPARK_SCALA_VERSION": "2.12",
    "SPARK_VERSION": "3.5.7",
    "SPARK_IVY_DIR": "/opt/ivy",
    "SPARK_COMMON_ZIP": "/opt/ivy/ai-common.zip",
    "SPARK_PY_PACKAGES": "common collector",
}

# `common`을 executor에 실어 보낼 zip을 만드는 스크립트. 드라이버는 `/opt/ai` 마운트를
# 보지만 executor는 호스트에서 돌아 그 마운트를 못 본다 — UDF가 `common.urlnorm`을 불러
# `ModuleNotFoundError`로 죽는다. 새벽 체인도 같은 zip을 매번 다시 만든다(멱등, 1초 미만).
ZIP_BUILDER = """import os, sys, zipfile
zp, root, pkgs = sys.argv[1], '/opt/ai', sys.argv[2].split()
with zipfile.ZipFile(zp, 'w', zipfile.ZIP_DEFLATED) as z:
    n = 0
    for pkg in pkgs:
        base = os.path.join(root, pkg)
        if not os.path.isdir(base):
            raise SystemExit('%s 가 %s 에 없다' % (pkg, root))
        for d, _, fs in os.walk(base):
            if '__pycache__' in d:
                continue
            for f in fs:
                if f.endswith('.py'):
                    full = os.path.join(d, f)
                    z.write(full, os.path.relpath(full, root))
                    n += 1
print('%s — 패키지 %s · 파일 %d개' % (zp, ','.join(pkgs), n))"""


def scheduler_env(name: str, runner=run_command) -> str:
    """`scheduler` 컨테이너에 실제로 들어간 값을 읽는다.

    `SPARK_DRIVER_HOST`와 `SPARK_EXECUTOR_PYTHON`은 compose가 그 컨테이너에만 넣어 준다.
    호스트에서 짐작하면 드라이버 주소를 틀리게 적게 되므로, 새벽 체인이 보는 값을 그대로
    가져온다. 호스트 환경에 같은 이름이 있으면 그것을 먼저 쓴다(테스트·수동 실행용).
    """
    if os.environ.get(name):
        return os.environ[name]
    code, out = runner(docker_exec("scheduler", ["printenv", name]), 60)
    return out.strip() if code == 0 else ""


def spark_conf(name: str, runner=run_command) -> str:
    return scheduler_env(name, runner) or SPARK_DEFAULTS[name]


def build_common_zip(runner=run_command) -> tuple[int, str]:
    """executor가 쓸 `common` zip을 만든다. 실패하면 그 자리에서 멈춘다."""
    zip_path = spark_conf("SPARK_COMMON_ZIP", runner)
    packages = spark_conf("SPARK_PY_PACKAGES", runner)
    return runner(
        docker_exec("spark-client", ["python3", "-c", ZIP_BUILDER, zip_path, packages]),
        TIMEOUTS["zip"],
    )


def spark_submit(date_str: str, runner=run_command) -> list[str]:
    """ETL 명령 — 새벽 체인(`pipeline-daily.sh` ②)이 만드는 것과 같은 인자다.

    예전 판은 `SPARK_JARS`·`SPARK_PY`·`PY_FILES`를 환경 변수에서 읽었는데, 그 변수들은
    `pipeline-daily.sh` 안의 지역 변수라 호스트에는 없다. 2026-09-14 1일치 E2E에서 인자가
    하나도 붙지 않은 채 제출되어 ETL이 33초 만에 죽었다.
    """
    jdbc = spark_conf("SPARK_JDBC_VERSION", runner)
    scala = spark_conf("SPARK_SCALA_VERSION", runner)
    spark = spark_conf("SPARK_VERSION", runner)
    extra = [
        "--packages",
        f"org.postgresql:postgresql:{jdbc},"
        f"org.apache.spark:spark-sql-kafka-0-10_{scala}:{spark}",
        "--conf", f"spark.jars.ivy={spark_conf('SPARK_IVY_DIR', runner)}",
    ]
    driver_host = scheduler_env("SPARK_DRIVER_HOST", runner)
    if driver_host:
        extra += [
            "--conf", f"spark.driver.host={driver_host}",
            "--conf", "spark.driver.bindAddress=0.0.0.0",
            "--conf", f"spark.driver.port={DRIVER_PORT}",
            "--conf", f"spark.driver.blockManager.port={BLOCKMANAGER_PORT}",
        ]
    executor_python = scheduler_env("SPARK_EXECUTOR_PYTHON", runner)
    if executor_python:
        extra += ["--conf", f"spark.pyspark.python={executor_python}"]
    extra += ["--py-files", spark_conf("SPARK_COMMON_ZIP", runner)]
    return docker_exec(
        "spark-client",
        ["timeout", "-k", "60", str(TIMEOUTS["etl"]), "/opt/spark/bin/spark-submit",
         "--master", "yarn", *extra, "/opt/spark-jobs/etl_news.py", "--date", date_str],
    )


def now_kst() -> datetime:
    """체인의 기본 시계. 새벽 체인 회피는 KST로 판정해야 한다(위 `KST` 주석)."""
    return datetime.now(KST)


def trading_markets(day: str, runner=run_command) -> dict[str, bool] | None:
    """그 날짜에 어느 시장이 열렸는가 — `{"KR": True, "US": False}`.

    PG를 읽는 일은 `ai-batch` 컨테이너의 `backfill.trading_day`가 한다(호스트에는
    psycopg가 없다). **확인하지 못하면 None** — 호출부는 그날을 평소처럼 처리한다.
    모르는데 건너뛰면 데이터가 빠지고, 모르는데 처리하면 시간만 든다.
    """
    code, out = runner(
        docker_exec("ai-batch", ["python", "-m", "backfill.trading_day", "--date", day]),
        TIMEOUTS["probe"],
    )
    if code != 0:
        return None
    for line in reversed(out.strip().splitlines()):
        line = line.strip()
        if line.startswith("{") and line.endswith("}"):
            try:
                data = json.loads(line)
            except ValueError:
                return None
            if not isinstance(data, dict):
                return None
            return {str(k): bool(v) for k, v in data.items()}
    return None


def is_trading_day(day: str, countries: list[str], runner=run_command) -> bool:
    """대상 국가가 따르는 시장 중 하나라도 열렸으면 True.

    달력에 행이 없는 시장은 **열린 것으로 본다** — 달력이 아직 안 깔린 구간에서
    조용히 날짜를 통째로 건너뛰는 것이 가장 나쁘다.
    """
    markets = trading_markets(day, runner)
    if markets is None:
        return True
    needed = {COUNTRY_MARKET.get(c, c.upper()) for c in countries}
    return any(markets.get(m, True) for m in needed)


def archive_state_file(from_date: date, to_date: date) -> str:
    """아카이브 오프셋 파일 — **창(실행 구간)마다 하나다.**

    `backfill.gdelt_archive`는 상태 파일에 적힌 슬롯보다 **뒤의** 슬롯만 받는다
    (`pending()`이 문자열 비교로 자른다). 파일이 하나뿐이면 2026년 창을 돌린 뒤
    2020년 창을 시작할 때 2020년 슬롯이 전부 "이미 받은 것"으로 걸러져 **한 건도
    발행하지 않는다.** 그런데 오류는 나지 않는다 — 하류가 빈 Kafka를 읽어 빈 파티션을
    만들고, 그 날짜가 토픽 0건으로 **완료 기록까지 남는다.** 확정 창 셋이 시간순으로
    거꾸로 돌 수 있으므로(W1 2020 · W2 2022 · W3 최근) 창마다 파일을 나눈다.
    한 창 안에서는 슬롯이 단조 증가하므로 재개 의미는 그대로다.

    경로는 `collector-news-gdelt` 컨테이너 안 기준이다(`/state`는 호스트의
    `data/collector-state/`를 본다).
    """
    return f"/state/gdelt_archive_offset_{from_date}_{to_date}.txt"


def check_archive_output(out: str, label: str) -> None:
    """파일을 받았는데 한 건도 발행하지 않았으면 멈춘다.

    요약 줄이 없으면(형식이 바뀌었거나 로그가 잘렸으면) 판단하지 않는다 — 없는 근거로
    멈추면 멀쩡한 실행이 막힌다.
    """
    m = ARCHIVE_DONE_LINE.search(out)
    if not m:
        return
    files, published = int(m.group(1)), int(m.group(2))
    if files > 0 and published == 0:
        raise StageFailed(
            f"{label} 아카이브가 파일 {files}개를 받고도 한 건도 발행하지 않았다 — "
            "오프셋 파일이 이 창보다 뒤에 있거나 Kafka 발행이 막혔다. 이대로 두면 "
            "빈 파티션이 완료로 기록되므로 여기서 멈춘다"
        )


def published_driver_address(runner=run_command) -> str:
    """`docker port`가 말하는 드라이버 포트의 **호스트 쪽 주소**. 못 읽으면 빈 문자열."""
    code, out = runner(["docker", "port", f"{PROJECT}-spark-client-1", DRIVER_PORT],
                       TIMEOUTS["probe"])
    if code != 0:
        return ""
    for line in out.strip().splitlines():
        line = line.strip()
        if line:
            return line
    return ""


def ensure_driver_reachable(runner=run_command) -> None:
    """드라이버가 광고할 주소로 실제 열려 있는지 **시작 전에** 본다.

    <p>드라이버는 `spark.driver.host:포트`로 자기를 알리고 **executor와
    ApplicationMaster가 그 주소로 되붙는다.** 그것들은 pma에서 돌므로 포트가 루프백으로만
    공개돼 있으면 아무도 닿지 못한다. 증상이 고약하다 — `spark-submit`이 12초 만에
    `Exception thrown in awaitResult`로 죽고, 그 문구만 보면 잡 내용의 문제로 보인다.
    2026-09-15 W3 첫 실행이 여기서 멈췄다(`BACKFILL_SPARK_DRIVER_PORT`가 pm `.env`에
    없어 compose 기본값 `127.0.0.1:7082`가 걸렸다).

    <p>확인은 **거절이 아니라 경고**다. 드라이버 주소가 없으면(로컬 `local[*]`) 애초에
    해당이 없고, `docker port`를 못 읽는 환경도 있다. 판정할 수 있을 때만 막는다.
    """
    driver_host = scheduler_env("SPARK_DRIVER_HOST", runner)
    if not driver_host or driver_host.startswith("127."):
        return
    published = published_driver_address(runner)
    if not published:
        LOG.warning("드라이버 포트 공개 주소를 확인하지 못했다 — 그대로 진행한다")
        return
    if published.startswith("127.") or published.startswith("localhost"):
        raise StageFailed(
            f"시작하지 않는다 — 드라이버는 {driver_host}:{DRIVER_PORT}로 자기를 알리는데 "
            f"그 포트가 {published}로만 열려 있다. pma의 executor가 되붙지 못해 ETL이 "
            f"`Exception thrown in awaitResult`로 죽는다. pm `.env`에 "
            f"BACKFILL_SPARK_DRIVER_PORT={driver_host}:{DRIVER_PORT} · "
            f"BACKFILL_SPARK_BLOCKMANAGER_PORT={driver_host}:{BLOCKMANAGER_PORT}를 넣고 "
            f"백필 compose를 다시 올린다"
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
            stages = row.get("stages", {})
            if stages.get("report") == "ok" or stages.get("etl") == NO_TRADING_DAY:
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
    started = time.time()
    result = DayResult(day=day)

    # 어느 시장도 열지 않은 날은 ETL이 파티션을 만들지 않는다 — `attribute_trading_day`가
    # 주말·휴장일 기사를 **다음 거래일**로 보내기 때문이다. 그래도 제출하면 Kafka 전체를
    # 다시 읽는 5분을 쓰고 `_SUCCESS`도 안 남아 다음 실행이 또 돌린다.
    if not skip_stage_check and not is_trading_day(day, countries, runner):
        result.stages["etl"] = NO_TRADING_DAY
        result.elapsed_seconds = time.time() - started
        return result

    if not skip_stage_check and all(partition_done(day, c, "raw/news", runner) for c in countries):
        result.stages["etl"] = "skip"
    else:
        # zip이 먼저다. 없거나 낡은 채로 제출하면 executor가 `ModuleNotFoundError`로 죽고,
        # 원인이 Spark 로그 깊은 곳에 묻힌다.
        code, out = build_common_zip(runner)
        if code != 0:
            raise StageFailed(f"{day} common zip 생성 실패({code}) — {out.strip()[-400:]}")
        code, out = runner(spark_submit(day, runner), TIMEOUTS["etl"])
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
        # `--source backfill` — 완료 기록이 새벽 체인이 만든 날짜와 섞이지 않게 한다(T011).
        # 새벽 체인은 `pipeline-daily.sh`가 인자 없이 부르므로 기본값 `daily`로 적힌다.
        docker_exec(
            "report-generate",
            ["python", "-m", "report.run", "--source", "backfill", "--date", day],
        ),
        TIMEOUTS["report"],
    )
    result.stages["report"] = "ok" if code == 0 else f"fail({code})"
    if code != 0:
        raise StageFailed(f"{day} 제목 실패({code}) — {out.strip()[-400:]}")
    result.llm_requests = _count(LLM_LINE, out)
    result.elapsed_seconds = time.time() - started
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
    clock=now_kst,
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
    if not skip_archive:
        ensure_driver_reachable(runner)

    done_days = already_recorded(state_file)
    todo = [d for d in days if d not in done_days]
    archive_state = archive_state_file(from_date, to_date)
    LOG.info(
        "뉴스 백필 시작 — %s~%s · %d일(기록으로 건너뜀 %d) · 청크 %d일 · 국가 %s · "
        "아카이브 오프셋 %s",
        from_date, to_date, len(todo), len(days) - len(todo), chunk_days, ",".join(countries),
        archive_state,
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
                         "--to", group[-1], "--state-file", archive_state],
                    ),
                    TIMEOUTS["archive"],
                )
                if code != 0:
                    raise StageFailed(f"{archive_from}~{group[-1]} 아카이브 실패({code}) — "
                                      f"{out.strip()[-400:]}")
                check_archive_output(out, f"{archive_from}~{group[-1]}")

            for day in group:
                day_result = process_day(day, countries, runner)
                results.append(day_result)
                topics += day_result.topics
                llm_requests += day_result.llm_requests
                _append(state_file, day_result.as_record())
                LOG.info("%s 완료 — 토픽 %d · 제목 요청 %d · %.0f초 · %s", day,
                         day_result.topics, day_result.llm_requests,
                         day_result.elapsed_seconds,
                         json.dumps(day_result.stages, ensure_ascii=False))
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

    non_trading = sum(1 for r in results if r.stages.get("etl") == NO_TRADING_DAY)
    summary = {
        "days": len(days),
        "processed": len(results),
        "non_trading_days": non_trading,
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
        "뉴스 백필 끝 — 처리 %d일(휴장 %d) · 토픽 %d · 제목 요청 %d · 예상 크레딧 %d · "
        "실제 %d(오차 %.0f%%)",
        summary["processed"], non_trading, topics, llm_requests, estimate.credits,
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
