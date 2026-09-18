"""백필 실행 전 가드 — 크레딧과 저장 공간 (009 FR-006·FR-007, tasks T009·T010).

<p><b>둘 다 "시작하기 전에" 판정한다.</b> 기존 `run_backfill`은 파티션을 돌면서 누적
크레딧을 셌다. 그러면 예산을 넘긴 사실을 이미 돈을 쓴 뒤에 안다. FR-006은 실행 전에
예상 소모를 계산해 상한을 넘으면 시작하지 않기를, FR-007은 산출물 예상 용량과 현재
여유를 비교해 임계 미만이면 시작하지 않기를 요구한다.

<p><b>추정의 근거는 운영 실측이다.</b> 아래 상수는 2026-09-14에 2026-07-15 하루치를
백필로 관통시키며 잰 값이고, 출처를 각 상수에 적어 두었다. 실측이 바뀌면 상수만 고치면
되고, `estimate_backfill`의 산식은 그대로다.

<p><b>새벽 체인이 아니라 백필을 재야 한다.</b> 처음 판은 새벽 체인 한 바퀴에서 뽑았는데
그 값이 백필을 2.5배 낮잡았다. 새벽 체인은 그날 실시간 수집분만 보고, 백필 아카이브는
GDELT 15분 격자 전체를 번역 스트림까지 받는다.

<p>SC-009는 "실행마다 예상 소모와 실제 소모를 기록해 둘의 차이가 20퍼센트 이내"를
요구한다. 그래서 실행이 끝나면 {@link record_run}이 한 줄짜리 JSON으로 남긴다 —
새 표를 만들지 않는다(plan §Phase 0 R7과 같은 이유).
"""

import json
import os
import shutil
import subprocess
from dataclasses import asdict, dataclass
from datetime import UTC, date, datetime, timedelta

# ── 운영 실측값 (2026-09-14 1일치 백필 E2E · 파티션 2026-07-15) ────────────────
#
# **새벽 체인이 아니라 백필 하루를 쟀다.** 처음 판은 새벽 체인(2026-09-14)에서 뽑았는데
# 그 값이 백필을 크게 낮잡았다. 새벽 체인은 그날 실시간 수집분만 보지만, 백필 아카이브는
# GDELT 15분 격자 전체를 번역 스트림까지 받는다. 그래서 비영어권이 특히 벌어진다 —
# `cn` 3 → 62, `jp` 2 → 19, `de` 3 → 25다(전부 토픽 행 기준).
#
# **크레딧과 저장량의 단위가 다르다.** `report.run`은 `cluster_id` 하나에 한 번 부르고
# 그 결과를 같은 군집을 가진 토픽 행 전부에 붙인다. 한 군집이 여러 업종에 걸리면 행은
# 늘어나도 크레딧은 그대로다. 2026-07-15에 토픽 행 331개가 군집 276개였고 그중 업종
# 라벨이 있어 제목 대상이 된 군집이 194개였다. 행 수로 크레딧을 세면 52퍼센트를 더
# 잡아 SC-009의 20퍼센트 기준을 스스로 어긴다.

# 저장량 산정용 — 국가×날짜 하나가 만드는 `topic` 행 수.
TOPIC_ROWS_PER_PARTITION = {"kr": 37, "us": 188, "cn": 62, "jp": 19, "de": 25}
DEFAULT_TOPIC_ROWS_PER_PARTITION = 66  # 모르는 국가는 5국 평균으로 본다

# 크레딧 산정용 — 국가×날짜 하나가 부르는 LLM 요청 수(= 업종 라벨이 있는 군집 수).
LLM_REQUESTS_PER_PARTITION = {"kr": 23, "us": 109, "cn": 34, "jp": 10, "de": 18}
DEFAULT_LLM_REQUESTS_PER_PARTITION = 39

# 근거 ID 검증에 걸린 군집은 다음 실행이 다시 부른다. 2026-07-15에 194개를 붙이는 데
# 218번을 썼다(1.124). 가드는 보수적이어야 하므로 올려 잡는다.
LLM_RETRY_FACTOR = 1.15

# HDFS 바이트 (논리 크기). `hdfs dfs -du -s /warehouse/{raw/news,topics}/country=*/date=2026-07-15`
RAW_BYTES_PER_PARTITION = {"kr": 80_302, "us": 568_773, "cn": 139_044, "jp": 40_960, "de": 74_641}
TOPICS_BYTES_PER_PARTITION = {"kr": 14_075, "us": 70_227, "cn": 23_901, "jp": 9_255, "de": 14_381}
DEFAULT_RAW_BYTES = 180_744
DEFAULT_TOPICS_BYTES = 26_368
# `hdfs dfs -du -s -h /warehouse/raw`가 논리 19.0M · 실제 38.1M로 찍혔다 — 복제 2.
HDFS_REPLICATION = 2

# PostgreSQL 증가량. topic 2,560kB/4,377행 · topic_article 13MB/26,825행(토픽당 6.13건)
# · topic_keyword 4,632kB/34,677행을 합쳐 토픽 행 하나당 약 7.9kB로 잡는다.
#
# 1일치 E2E에서는 331행에 데이터베이스가 63MB → 65MB였다(행당 약 6.3kB). 낮추지 않는다 —
# `pg_size_pretty`가 MB 단위로 반올림한 값이라 이 비교로는 상수를 내릴 만큼 정밀하지 않고,
# 가드는 높게 잡아도 시작을 막을 뿐이지만 낮게 잡으면 디스크가 찬 뒤에 안다.
PG_BYTES_PER_TOPIC = 7_900

# 예상량의 이 배수만큼 여유가 없으면 시작하지 않는다. 2026-09-10에 도커 이미지가 쌓여
# 디스크가 90%를 넘자 NodeManager가 UNHEALTHY로 빠지고 ETL이 3시간 46분 대기했다 —
# "딱 맞게 남았다"는 안전하지 않다.
DISK_SAFETY_FACTOR = 2.0
# 로컬 디스크는 Spark 셔플·임시 파일이 쓴다. 산출물보다 훨씬 크게 잡는다.
LOCAL_TEMP_FACTOR = 5.0

LEDGER_PATH = os.environ.get("BACKFILL_LEDGER", "/state/credit-ledger.jsonl")

# 예산 단위는 **달러가 아니라 GMS 크레딧**이다 (2026-09-03 GMS 전환). 팀 키가 총 10만이다.
#
# ⚠️ **값의 출처는 GMS 콘솔의 "1회 평균 크레딧"이다.** 2026-09-18에 키를 다 쓰고 나서야
# 실제 단가를 봤는데, `gemini-2.5-flash-lite`가 **1이 아니라 2.0**이었다. 그 한 자리 때문에
# 이 파일이 내던 추정이 전부 절반이었고, "예산이 넉넉하다"고 읽은 채로 키를 소진했다
# (콘솔 실측 100,007 / 100,000). 호출 하나하나는 1.35~2.71로 흩어지고 평균이 2.0이다.
#
# **모르는 값을 1로 두지 않는다.** 콘솔에서 확인한 것만 적고, 나머지는 아래 기본값으로
# 비싸게 잡는다. 콘솔에서 본 값(2026-09-18): flash-lite 2.0 · haiku 11.0 · opus 43.0.
#
# 여기 둔 이유: 같은 표를 컨테이너 안(`backfill.run`)과 pm 호스트(`backfill.chain`)가
# 함께 읽는다. 호스트에는 pyarrow 같은 배치 의존이 없어 `backfill.run`을 import할 수 없다.
CREDITS_PER_TOPIC = {
    "gemini-2.5-flash-lite": 2,             # 콘솔 실측 2.0 (2026-09-18)
    "claude-haiku-4-5-20251001": 11,        # 콘솔 실측 11.0
    "claude-opus-4-5-20251101": 43,         # 콘솔 실측 43.0
    # 아래는 콘솔에서 확인하지 못했다. 옛 추정값이라 쓰기 전에 콘솔과 대조한다.
    "gemini-3.5-flash": 20,
    "claude-sonnet-4-5-20250929": 49,
    "claude-sonnet-4-6": 49,
}
DEFAULT_CREDITS_PER_TOPIC = 86  # 모르는 모델은 비싸게 잡는다 — 가드는 보수적이어야

# **주말에는 파티션이 생기지 않는다.** `jobs/etl_news.py`가 기사를 다음 **거래일**에
# 귀속하므로 토요일·일요일 파티션은 애초에 만들어지지 않고, 그 날짜는 토픽도 크레딧도 0이다.
# 달력 날짜로 세면 12주 창 하나가 84일이 아니라 60일인데도 84일치를 잡아 **1.4배 부풀린다.**
#
# 공휴일은 빼지 않는다. 대상이 다섯 나라이고 KR·US 둘 중 하나만 열려도 그날 파티션이
# 생기므로, 평일인데 양쪽이 모두 쉬는 날은 드물다. 실제로 확정 창 셋은 평일 수와 거래일 수가
# 60으로 같다(2026-09-16 `market_calendar` 실측). 남는 오차는 가드가 높게 잡는 쪽이다.
WEEKDAYS = (0, 1, 2, 3, 4)
# 10만 중 일일 운영분을 남긴다. **이 값은 크레딧이지 요청 수가 아니다** — 단가가 2라서
# 6만 크레딧은 요청 3만 건이다. 원장(`credit-ledger.jsonl`)의 `actual.credits`도 크레딧이므로
# 둘을 그대로 견주면 된다.
DEFAULT_BUDGET_CREDITS = 60_000
# `report.run`의 기본 모델과 같은 값. 호스트에서는 그 모듈을 import할 수 없어 여기 적는다.
DEFAULT_LLM_MODEL = "gemini-2.5-flash-lite"


def credits_for(model: str | None = None) -> tuple[str, int]:
    """(모델 이름, 토픽당 크레딧)."""
    name = model or os.environ.get("LLM_MODEL", DEFAULT_LLM_MODEL)
    return name, CREDITS_PER_TOPIC.get(name, DEFAULT_CREDITS_PER_TOPIC)


class BudgetExceeded(RuntimeError):
    """예상 크레딧이 예산을 넘었다. 파티션을 하나도 처리하지 않는다."""


class DiskInsufficient(RuntimeError):
    """예상 산출물이 현재 여유 공간에 비해 크다. 파티션을 하나도 처리하지 않는다."""


@dataclass(frozen=True)
class Estimate:
    """구간 하나의 예상치. 숫자를 만든 근거가 보이도록 단계별로 남긴다."""

    days: int
    partitions: int
    topics: int
    llm_requests: int
    credits: int
    credits_per_topic: int
    model: str
    hdfs_bytes: int
    pg_bytes: int
    local_bytes: int

    @property
    def row_credits(self) -> int:
        """토픽 **행** 수로 센 크레딧.

        `backfill.run`은 파티션이 만든 토픽 행을 세므로 예상도 같은 단위여야 오차가
        뜻을 가진다. `backfill.chain`은 `report.run`의 요청 수를 세므로 `credits`를 쓴다.
        같은 실행을 두 단위로 재면 2026-07-15 기준 331 대 218로 갈린다.
        """
        return self.topics * self.credits_per_topic

    def lines(self) -> list[str]:
        """사람이 읽는 계산 근거. 로그와 보고서에 그대로 쓴다."""
        return [
            f"구간 평일 {self.days}일 × 국가 = 파티션 {self.partitions}개",
            f"→ 예상 토픽 행 {self.topics:,}건 (국가별 실측 토픽 행/일)",
            f"→ 예상 제목 요청 {self.llm_requests:,}건 "
            f"(업종 라벨 군집 × 재시도 {LLM_RETRY_FACTOR})",
            f"→ 예상 크레딧 {self.credits:,} ({self.model} · 요청당 {self.credits_per_topic})",
            f"→ 예상 HDFS {self.hdfs_bytes / 2**30:.2f}GiB (복제 {HDFS_REPLICATION} 포함)",
            f"→ 예상 PostgreSQL {self.pg_bytes / 2**20:.0f}MiB · "
            f"로컬 임시 {self.local_bytes / 2**30:.2f}GiB",
        ]


def working_days(from_date: date, to_date: date) -> int:
    """구간 안의 평일 수 — 산출이 생길 수 있는 날만 센다(위 `WEEKDAYS` 주석)."""
    total = (to_date - from_date).days + 1
    return sum(1 for i in range(total) if (from_date + timedelta(days=i)).weekday() in WEEKDAYS)


def estimate_backfill(
    from_date: date, to_date: date, countries: list[str], credits_per_topic: int, model: str
) -> Estimate:
    """구간·국가로 토픽 수와 크레딧·저장량을 추정한다. 네트워크도 DB도 보지 않는다.

    <p>`days`는 **평일 수**다. 주말에는 파티션이 생기지 않아 토픽도 크레딧도 0이므로,
    달력 날짜로 세면 12주 창 하나를 1.4배 부풀린다(2026-09-16 실측).
    """
    span = (to_date - from_date).days + 1
    if span < 1:
        raise ValueError(f"구간이 거꾸로다: {from_date} ~ {to_date}")
    days = working_days(from_date, to_date)
    topics = sum(
        TOPIC_ROWS_PER_PARTITION.get(c, DEFAULT_TOPIC_ROWS_PER_PARTITION) * days
        for c in countries
    )
    llm_requests = sum(
        LLM_REQUESTS_PER_PARTITION.get(c, DEFAULT_LLM_REQUESTS_PER_PARTITION) * days
        for c in countries
    )
    raw = sum(RAW_BYTES_PER_PARTITION.get(c, DEFAULT_RAW_BYTES) * days for c in countries)
    topic_files = sum(
        TOPICS_BYTES_PER_PARTITION.get(c, DEFAULT_TOPICS_BYTES) * days for c in countries
    )
    hdfs_bytes = (raw + topic_files) * HDFS_REPLICATION
    return Estimate(
        days=days,
        partitions=days * len(countries),
        topics=topics,
        llm_requests=int(llm_requests * LLM_RETRY_FACTOR),
        credits=int(llm_requests * LLM_RETRY_FACTOR) * credits_per_topic,
        credits_per_topic=credits_per_topic,
        model=model,
        hdfs_bytes=hdfs_bytes,
        pg_bytes=topics * PG_BYTES_PER_TOPIC,
        local_bytes=int((raw + topic_files) * LOCAL_TEMP_FACTOR),
    )


def ensure_budget(estimate: Estimate, budget_credits: int, used_credits: int = 0) -> None:
    """예상 크레딧이 남은 예산을 넘으면 시작하지 않는다 (FR-006).

    `used_credits`는 이번 예산 안에서 이미 쓴 양이다. 여러 날에 나눠 돌릴 때 앞선
    실행분을 빼고 판단한다.
    """
    remaining = budget_credits - used_credits
    if estimate.credits > remaining:
        raise BudgetExceeded(
            f"시작하지 않는다 — 예상 크레딧 {estimate.credits:,} > 남은 예산 {remaining:,}"
            f"(예산 {budget_credits:,} · 사용 {used_credits:,}). "
            f"구간을 줄이거나 예산을 올려라. 계산 근거: " + " ".join(estimate.lines())
        )


def ensure_disk(
    estimate: Estimate,
    hdfs_free: int,
    local_free: int,
    safety: float = DISK_SAFETY_FACTOR,
) -> None:
    """산출물 예상 용량 × 여유 계수보다 남은 공간이 적으면 시작하지 않는다 (FR-007)."""
    need_hdfs = int(estimate.hdfs_bytes * safety)
    need_local = int(estimate.local_bytes * safety)
    if hdfs_free < need_hdfs:
        raise DiskInsufficient(
            f"시작하지 않는다 — HDFS 여유 {hdfs_free / 2**30:.1f}GiB < 필요 "
            f"{need_hdfs / 2**30:.1f}GiB(예상 {estimate.hdfs_bytes / 2**30:.1f} × 여유 {safety})"
        )
    if local_free < need_local:
        raise DiskInsufficient(
            f"시작하지 않는다 — 로컬 여유 {local_free / 2**30:.1f}GiB < 필요 "
            f"{need_local / 2**30:.1f}GiB(Spark 임시 파일 포함)"
        )


def hdfs_free_bytes(runner=subprocess.run, hdfs_bin: str | None = None) -> int:
    """`hdfs dfs -df`의 Available 열(바이트). 명령이 없거나 실패하면 -1.

    -1은 "모른다"는 뜻이고 호출부가 판단한다 — 0으로 돌려주면 여유가 없는 것과 구별되지
    않아 멀쩡한 실행이 막힌다.
    """
    binary = hdfs_bin or os.environ.get("HDFS_BIN", "hdfs")
    try:
        out = runner([binary, "dfs", "-df"], capture_output=True, text=True, timeout=60)
    except (OSError, subprocess.SubprocessError):
        return -1
    if getattr(out, "returncode", 1) != 0:
        return -1
    lines = [line.split() for line in (out.stdout or "").splitlines() if line.strip()]
    for parts in lines[1:]:  # 첫 줄은 헤더
        if len(parts) >= 4 and parts[-2].isdigit():
            return int(parts[-2])  # Filesystem Size Used Available Use%
    return -1


def local_free_bytes(path: str = "/") -> int:
    try:
        return shutil.disk_usage(path).free
    except OSError:
        return -1


def deviation_ratio(expected: int, actual: int) -> float:
    """|실제 - 예상| / 예상. 예상이 0이면 실제도 0일 때만 0, 아니면 1.0으로 본다."""
    if expected == 0:
        return 0.0 if actual == 0 else 1.0
    return abs(actual - expected) / expected


def record_run(payload: dict, path: str | None = None) -> str | None:
    """실행 한 건을 JSON 한 줄로 덧붙인다 (SC-009 증빙). 실패해도 실행을 깨지 않는다."""
    target = path or LEDGER_PATH
    payload = {"recorded_at": datetime.now(UTC).isoformat(), **payload}
    try:
        os.makedirs(os.path.dirname(target) or ".", exist_ok=True)
        with open(target, "a", encoding="utf-8") as f:
            f.write(json.dumps(payload, ensure_ascii=False) + "\n")
            f.flush()
            os.fsync(f.fileno())
        return target
    except OSError:
        return None


def run_record(estimate: Estimate, actual_topics: int, actual_credits: int, **extra) -> dict:
    """예상·실제·오차를 한 덩어리로 만든다."""
    return {
        "model": estimate.model,
        "expected": asdict(estimate),
        "actual": {"topics": actual_topics, "credits": actual_credits},
        "deviation": {
            "topics": round(deviation_ratio(estimate.topics, actual_topics), 4),
            "credits": round(deviation_ratio(estimate.credits, actual_credits), 4),
        },
        **extra,
    }
