"""미니 백필 3개월 (T046, FR-025·031 · SC-007).

개발 시작일 직전 3개월(5국 × 90일 ≈ 2,700 토픽)을 소급 생성한다. 백필 없이 오픈하면
차트 마커·관련 뉴스·검색이 오픈 후 쌓인 만큼만 나와 데모 무기가 죽는다(arch §6).

**파티션 처리는 US1의 `batch.run.process_partition`이 한다.** 여기는 루프·재개·예산
가드만 얹는다 — 군집·매핑 로직을 복제하지 않는다(FR-025 "재개 가능 패턴으로 짜서
2차에 재사용"). 3개월이면 1시간에 끝나지만 2차 10년 백필에서 이 패턴이 필수가 된다.

재개는 `_SUCCESS` 마커가 담당한다(contracts/parquet-layout.md) — 상태 테이블이 없어
진실이 한 곳뿐이다. 중단 후 재실행하면 완료된 파티션은 건너뛴다.

실행:
  python -m backfill.run --from 2026-05-30 --to 2026-08-28 --warehouse /warehouse
  python -m backfill.run --from ... --to ... --mock        # 목 LLM(비용 0)
"""

import argparse
import time
from collections.abc import Callable
from datetime import date, timedelta

from backfill import guards
from batch.run import process_partition
from common import config, metrics

LOG = metrics.setup_logging("backfill")

# 001 schema.sql country_code CHECK와 동일 — 구조 상수이지 튜닝 값이 아니다
COUNTRIES = ["kr", "us", "cn", "jp", "de"]

# 예산 단위가 **달러가 아니라 GMS 크레딧**이다 (2026-09-03, GMS 전환). 팀 키는 총
# 10만 크레딧이고 만료가 있다 — 달러 추정은 이제 아무것도 지키지 못한다.
#
# 2026-09-03 GMS 실측 — 기사 8건 군집 1개(입력 982토큰 · 출력 약 140토큰):
#   claude-haiku-4-5-20251001    17 크레딧
#   claude-sonnet-4-6            49 크레딧
#   claude-opus-4-5-20251101     86 크레딧
#
# 3개월 백필 ≈ 2,700 토픽이면 haiku 45,900 · sonnet 132,300 · opus 232,200 크레딧.
# **10만 크레딧 안에 드는 것은 haiku뿐이다** — 상위 티어는 백필 한 번으로 예산을
# 넘긴다. 티어 판단은 T055에서 품질을 보고 하되, 산술은 이미 정해져 있다.
#
# ponytail: 실제 사용량이 아니라 토픽 수 기반 **추정**이다. 가드 목적(예산 초과 전
# 중단)에는 추정으로 충분하다. 큰 군집은 입력이 늘어 이보다 더 든다.
CREDITS_PER_TOPIC = {
    "gemini-2.5-flash-lite": 1,
    "gemini-3.5-flash": 20,
    "claude-haiku-4-5-20251001": 17,
    "claude-sonnet-4-5-20250929": 49,
    "claude-sonnet-4-6": 49,
    "claude-opus-4-5-20251101": 86,
}
DEFAULT_CREDITS_PER_TOPIC = 86  # 모르는 모델은 비싸게 잡는다 — 가드는 보수적이어야
DEFAULT_BUDGET_CREDITS = 60_000  # 10만 중 일일 운영분을 남긴다
HOUR_SECONDS = 3600.0


# 실행 전 가드가 쓰는 예외를 그대로 다시 내보낸다 — 호출부가 `backfill.run`만 import해도
# 잡을 수 있게 한다. 실행 중 누적 가드도 같은 `BudgetExceeded`를 쓴다(009 tasks T009).
BudgetExceeded = guards.BudgetExceeded
DiskInsufficient = guards.DiskInsufficient


def partitions(from_date: date, to_date: date, countries: list[str]) -> list[tuple[str, str]]:
    """(국가, 날짜) 목록 — 날짜 오름차순, 각 날짜 안에서 주어진 국가 순서.

    날짜순으로 도는 이유: 중단됐을 때 "어디까지 됐나"가 날짜로 읽히고,
    부분 완료 상태에서도 과거 구간이 연속으로 채워져 화면이 앞부터 자연스럽게 찬다.
    """
    if to_date < from_date:
        raise ValueError(f"--to({to_date})가 --from({from_date})보다 앞이다")
    out: list[tuple[str, str]] = []
    day = from_date
    while day <= to_date:
        out.extend((country, str(day)) for country in countries)
        day += timedelta(days=1)
    return out


def credits_per_topic(model: str | None = None) -> tuple[str, int]:
    """(모델 이름, 토픽당 크레딧). 모르는 모델은 비싸게 잡는다 — 가드는 보수적이어야 한다."""
    from report.run import LLM_MODEL

    name = model or LLM_MODEL
    return name, CREDITS_PER_TOPIC.get(name, DEFAULT_CREDITS_PER_TOPIC)


def estimate_llm_credits(topic_count: int, model: str | None = None) -> int:
    """생성 대상 토픽 수로 GMS 크레딧을 추정한다(위 CREDITS_PER_TOPIC 주석 참조)."""
    return topic_count * credits_per_topic(model)[1]


def run_backfill(
    from_date: date,
    to_date: date,
    countries: list[str],
    warehouse: str,
    dictionaries_dir: str = "dictionaries",
    macro_csv: str | None = None,
    budget_credits: int = DEFAULT_BUDGET_CREDITS,
    mock: bool = False,
    processor: Callable[..., dict] = process_partition,
    used_credits: int = 0,
    ledger_path: str | None = None,
    hdfs_free: Callable[[], int] | None = None,
    local_free: Callable[[], int] | None = None,
) -> dict:
    """파티션을 순회하며 처리하고 요약을 반환한다.

    `processor`는 테스트에서 대역을 주입하기 위한 이음매다 — 기본값이 실제 파이프라인이다.
    예산을 넘기면 BudgetExceeded를 던지되 **그때까지의 파티션은 이미 `_SUCCESS`로
    확정돼 있어** 예산을 올려 재실행하면 이어서 돈다.
    """
    todo = partitions(from_date, to_date, countries)

    # ── 실행 전 가드 (009 FR-006·FR-007) ─────────────────────────────────────
    #
    # **파티션을 하나도 건드리기 전에** 판정한다. 예산을 넘긴 것을 돈을 쓴 뒤에 아는
    # 것과, 디스크가 모자란 것을 NodeManager가 UNHEALTHY로 빠진 뒤에 아는 것을 막는다.
    model, rate = credits_per_topic()
    estimate = guards.estimate_backfill(from_date, to_date, countries, rate, model)
    for line in estimate.lines():
        LOG.info(f"  {line}")
    if mock:
        LOG.info("목 LLM — 크레딧·디스크 가드를 건너뛴다(비용 0, 산출물은 같은 경로)")
    else:
        guards.ensure_budget(estimate, budget_credits, used_credits)
        # 기본값을 인자에 박지 않는다 — 그러면 테스트가 대역을 갈아 끼울 수 없다.
        free_hdfs = (hdfs_free or guards.hdfs_free_bytes)()
        free_local = (local_free or guards.local_free_bytes)()
        if free_hdfs < 0 or free_local < 0:
            raise guards.DiskInsufficient(
                f"시작하지 않는다 — 여유 공간을 확인할 수 없다(HDFS {free_hdfs} · 로컬 "
                f"{free_local}). `hdfs dfs -df`가 도는 곳에서 실행하라"
            )
        guards.ensure_disk(estimate, free_hdfs, free_local)
        LOG.info(
            f"가드 통과 — 예상 크레딧 {estimate.credits:,} ≤ 남은 예산 "
            f"{budget_credits - used_credits:,} · HDFS 여유 {free_hdfs / 2**30:.1f}GiB · "
            f"로컬 여유 {free_local / 2**30:.1f}GiB"
        )

    started = time.time()
    processed = skipped = empty = topics = labeled = 0

    LOG.info(
        f"백필 시작 — {from_date}~{to_date}, {len(countries)}국, 파티션 {len(todo)}개"
        f"{' (목 LLM)' if mock else ''}"
    )

    for index, (country, date_str) in enumerate(todo, start=1):
        stats = processor(country, date_str, warehouse, dictionaries_dir, macro_csv)
        if stats["skipped"]:
            skipped += 1
            continue
        if stats["articles"] == 0:
            # 입력이 없는 파티션 — 처리와 구분해서 센다. 450개 파티션 백필에서
            # "처리 450 · 토픽 0"만 보이면 수집이 안 된 것인지 군집이 안 된 것인지
            # 구분이 안 된다. _SUCCESS도 남지 않으므로 다음 실행이 다시 시도한다.
            empty += 1
            continue

        processed += 1
        topics += stats["topics"]
        labeled += stats["labeled"]

        credits = 0 if mock else estimate_llm_credits(topics)
        if credits > budget_credits:
            LOG.info(
                f"중단 — LLM 크레딧 추정 {credits:,}가 예산 {budget_credits:,} 초과. "
                f"파티션 {index}/{len(todo)}까지 확정됨(재개 가능)"
            )
            raise BudgetExceeded(
                f"LLM 크레딧 추정 {credits:,} > 예산 {budget_credits:,} — "
                f"토픽 {topics}건까지 처리됨. 예산을 올리거나 더 싼 모델로 재실행하면 "
                f"이어서 돈다(LLM_MODEL)"
            )

        if index % 25 == 0 or index == len(todo):
            LOG.info(
                f"진행 {index}/{len(todo)} — 처리 {processed} · 스킵 {skipped} · 토픽 {topics}"
            )

    elapsed = time.time() - started
    credits = 0 if mock else estimate_llm_credits(topics)
    summary = {
        "partitions": len(todo),
        "processed": processed,
        "skipped": skipped,
        "empty": empty,
        "topics": topics,
        "labeled": labeled,
        "estimated_credits": credits,
        "expected_credits": estimate.credits,
        "expected_topics": estimate.topics,
        "credit_deviation": round(guards.deviation_ratio(estimate.credits, credits), 4),
        "elapsed_seconds": round(elapsed, 1),
        "within_hour": elapsed <= HOUR_SECONDS,
    }

    metrics.emit(
        "backfill",
        {
            metrics.BATCH_DURATION_SECONDS: elapsed,
            metrics.LLM_CREDITS: float(credits),
            metrics.INDUSTRY_COVERAGE_RATIO: labeled / topics if topics else 0.0,
        },
        {"from": str(from_date), "to": str(to_date)},
    )
    # SC-009 증빙 — 실행마다 예상·실제·오차를 한 줄로 남긴다. 표를 만들지 않는다.
    record = guards.run_record(
        estimate, topics, credits,
        range={"from": str(from_date), "to": str(to_date)},
        countries=countries,
        budget={"limit": budget_credits, "used_before": used_credits},
        partitions={"total": len(todo), "processed": processed, "skipped": skipped,
                    "empty": empty},
        elapsed_seconds=round(elapsed, 1),
        mock=mock,
    )
    written = guards.record_run(record, ledger_path)
    summary["ledger"] = written
    if summary["credit_deviation"] > 0.2:
        LOG.warning(
            f"⚠️ 예상 대비 실제 크레딧 오차 {summary['credit_deviation']:.0%} — SC-009는 20% "
            f"이내를 요구한다. 예상 {estimate.credits:,} · 실제 {credits:,}. "
            f"국가별 토픽/일 실측값(guards.TOPICS_PER_PARTITION)을 다시 재라"
        )
    LOG.info(
        f"백필 완료 — 처리 {processed} · 스킵 {skipped} · 입력없음 {empty} · "
        f"토픽 {topics}(라벨 {labeled}) · "
        f"{elapsed:.0f}초{'' if summary['within_hour'] else ' ⚠️ 1시간 초과(SC-007)'} · "
        f"크레딧 추정 {credits:,}"
    )
    if empty and not processed:
        LOG.info("⚠️ 모든 파티션에 입력이 없다 — raw/news 수집·ETL이 먼저 돌아야 한다")
    return summary


def main() -> int:
    ap = argparse.ArgumentParser(description="미니 백필 — 파티션 재개 가능")
    ap.add_argument("--from", dest="from_date", required=True, help="YYYY-MM-DD")
    ap.add_argument("--to", dest="to_date", required=True, help="YYYY-MM-DD")
    ap.add_argument("--countries", default=",".join(COUNTRIES))
    ap.add_argument("--warehouse", default=config.WAREHOUSE_ROOT)
    ap.add_argument("--dictionaries", default="dictionaries")
    ap.add_argument("--macro-csv", default=None, help="로컬 검증용 — PG_DSN 없을 때 대체")
    ap.add_argument("--used-credits", type=int, default=0,
                    help="이번 예산에서 이미 쓴 크레딧 — 여러 날에 나눠 돌릴 때 뺀다")
    ap.add_argument("--ledger", default=None,
                    help="예상·실제·오차를 남길 JSONL 경로 (기본 BACKFILL_LEDGER)")
    ap.add_argument("--budget-credits", type=int, default=DEFAULT_BUDGET_CREDITS,
                    help="GMS 크레딧 상한 (SC-007)")
    ap.add_argument("--mock", action="store_true", help="목 LLM — 비용 0")
    args = ap.parse_args()

    run_backfill(
        date.fromisoformat(args.from_date),
        date.fromisoformat(args.to_date),
        [c.strip() for c in args.countries.split(",") if c.strip()],
        args.warehouse,
        args.dictionaries,
        args.macro_csv,
        args.budget_credits,
        args.mock,
        used_credits=args.used_credits,
        ledger_path=args.ledger,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
