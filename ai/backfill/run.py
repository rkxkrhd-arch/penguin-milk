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

from batch.run import process_partition
from common import config, metrics

LOG = metrics.setup_logging("backfill")

# 001 schema.sql country_code CHECK와 동일 — 구조 상수이지 튜닝 값이 아니다
COUNTRIES = ["kr", "us", "cn", "jp", "de"]

# arch §6: 3개월 ≈ 2,700 토픽에 LLM $8~$40. 상단을 쓰면 토픽당 약 $0.0148.
# ponytail: 실제 사용량이 아니라 토픽 수 기반 **추정**이다 — Batches API 응답의
# usage를 집계하려면 report/run.py가 그 값을 반환해야 한다. 가드 목적(예산 초과 전
# 중단)에는 추정으로 충분하고, 실비용 집계가 필요해지면 그때 usage를 흘려보낸다.
USD_PER_TOPIC = 40.0 / 2700.0
HOUR_SECONDS = 3600.0


class BudgetExceeded(RuntimeError):
    """LLM 비용 추정이 예산을 넘었다. 이미 끝난 파티션은 보존된다(재개 가능)."""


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


def estimate_llm_cost_usd(topic_count: int) -> float:
    """생성 대상 토픽 수로 LLM 비용을 추정한다(위 USD_PER_TOPIC 주석 참조)."""
    return topic_count * USD_PER_TOPIC


def run_backfill(
    from_date: date,
    to_date: date,
    countries: list[str],
    warehouse: str,
    dictionaries_dir: str = "dictionaries",
    macro_csv: str | None = None,
    budget_usd: float = 40.0,
    mock: bool = False,
    processor: Callable[..., dict] = process_partition,
) -> dict:
    """파티션을 순회하며 처리하고 요약을 반환한다.

    `processor`는 테스트에서 대역을 주입하기 위한 이음매다 — 기본값이 실제 파이프라인이다.
    예산을 넘기면 BudgetExceeded를 던지되 **그때까지의 파티션은 이미 `_SUCCESS`로
    확정돼 있어** 예산을 올려 재실행하면 이어서 돈다.
    """
    todo = partitions(from_date, to_date, countries)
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

        cost = 0.0 if mock else estimate_llm_cost_usd(topics)
        if cost > budget_usd:
            LOG.info(
                f"중단 — LLM 비용 추정 ${cost:.2f}가 예산 ${budget_usd:.2f} 초과. "
                f"파티션 {index}/{len(todo)}까지 확정됨(재개 가능)"
            )
            raise BudgetExceeded(
                f"LLM 비용 추정 ${cost:.2f} > 예산 ${budget_usd:.2f} — "
                f"토픽 {topics}건까지 처리됨. 예산을 올려 재실행하면 이어서 돈다"
            )

        if index % 25 == 0 or index == len(todo):
            LOG.info(
                f"진행 {index}/{len(todo)} — 처리 {processed} · 스킵 {skipped} · 토픽 {topics}"
            )

    elapsed = time.time() - started
    cost = 0.0 if mock else estimate_llm_cost_usd(topics)
    summary = {
        "partitions": len(todo),
        "processed": processed,
        "skipped": skipped,
        "empty": empty,
        "topics": topics,
        "labeled": labeled,
        "estimated_cost_usd": round(cost, 2),
        "elapsed_seconds": round(elapsed, 1),
        "within_hour": elapsed <= HOUR_SECONDS,
    }

    metrics.emit(
        "backfill",
        {
            metrics.BATCH_DURATION_SECONDS: elapsed,
            metrics.LLM_COST_USD: cost,
            metrics.INDUSTRY_COVERAGE_RATIO: labeled / topics if topics else 0.0,
        },
        {"from": str(from_date), "to": str(to_date)},
    )
    LOG.info(
        f"백필 완료 — 처리 {processed} · 스킵 {skipped} · 입력없음 {empty} · "
        f"토픽 {topics}(라벨 {labeled}) · "
        f"{elapsed:.0f}초{'' if summary['within_hour'] else ' ⚠️ 1시간 초과(SC-007)'} · "
        f"비용 추정 ${cost:.2f}"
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
    ap.add_argument("--budget-usd", type=float, default=40.0, help="LLM 비용 상한 (SC-007)")
    ap.add_argument("--mock", action="store_true", help="목 LLM — 비용 0")
    args = ap.parse_args()

    run_backfill(
        date.fromisoformat(args.from_date),
        date.fromisoformat(args.to_date),
        [c.strip() for c in args.countries.split(",") if c.strip()],
        args.warehouse,
        args.dictionaries,
        args.macro_csv,
        args.budget_usd,
        args.mock,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
