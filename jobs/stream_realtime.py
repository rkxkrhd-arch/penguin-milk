"""stream-realtime (T040, ⚠ 돈 경로) — `ingest.price.*`·`ingest.fx` → Redis·PG·랭킹.

spark-client에서 제출: spark-submit --master yarn /jobs/stream_realtime.py \
    --checkpoint hdfs:///checkpoints/stream_realtime [--kafka …] [--pg-dsn …] [--redis-url …]

동작 (007 FR-023·024·027, data-model.md §1):
- `ingest.price.us/kr` → Redis `price:{mkt}:{code}` = "price|prevClose|asOfEpochSeconds"
  (001 공유 계약 ③ — backend QuoteService·SeedRunner와 같은 형식), TTL 60s.
- `ingest.fx` → `fx_rate` insert(`as_of` PK, 멱등). **fx:* Redis 키는 쓰지 않는다** —
  캐시 갱신은 001 FxGate/FxCacheWarmer 소관(헌법 III).
- 총 평가자산 재계산(008 FR-008 합의): 현재가 갱신 → 그 종목 보유 지갑만,
  환율 갱신 → 전체. 산식 001 FR-026, 환율은 `fx:usdkrw:last` **읽기 전용**.
  결과 → `ranking:live` ZSET (member = user_id, score = totalAssetKrw — 004 소비)
  + `ranking:updated_at` = epochSeconds. 004 랭킹 헤더의 `갱신 HH:MM`이 이 값을 읽는다 —
  응답 시각을 쓰면 아무 일도 없었는데 매번 새로 계산된 것처럼 보인다
  (요청: specs/004-ranking/contracts/internal.md §1).
- 5초 마이크로배치, 체크포인트 HDFS 경로 인자(FR-027 — 재시작 시 유실·중복 없음).

산식·선별은 아래 순수 함수 — Spark 없이 단위 테스트(ai/tests/test_valuation.py, T061 선행).
pyspark·redis·psycopg는 지연 임포트라 이 모듈 임포트만으로는 필요 없다.
"""

import argparse
import json
import logging
import os
import time
from decimal import ROUND_HALF_UP, Decimal
from typing import NamedTuple

log = logging.getLogger("stream_realtime")

# ── 상수 (001 공유 계약 · arch/infra.md §5) ─────────────────────────────

# 시세 키 수명. **갱신 주기보다 넉넉히 길어야 한다.**
#
# 예전 값 60초는 수집 주기(`PRICE_POLL_INTERVAL`, 기본 60초)와 같았다. 그런데 수집기는
# 48종목을 순서대로 돈 **뒤에** 그 시간만큼 쉬므로(`price_kis.main`), 한 종목이 다시
# 갱신되기까지는 `루프 한 바퀴 + 60초`가 걸린다. 즉 매 주기마다 루프 시간만큼 키가 비고,
# 그 사이 요청은 `QuoteService`가 `QUOTE_UNAVAILABLE`로 막아 **503이 주기적으로 뜬다**
# (2026-09-09 운영에서 `/api/orders/preview`가 간헐 503, 화면은 "현재 시세를 불러오지
# 못했습니다"). Kafka→스트림 5초 마이크로배치가 더해져 간격은 더 벌어진다.
#
# TTL의 목적은 "파이프라인이 죽었을 때 낡은 값을 계속 보여주지 않는 것"이다. 300초면
# 정상 갱신은 여유롭게 덮으면서, 진짜로 멈추면 5분 뒤 사라져 그 목적은 지켜진다.
PRICE_TTL_SECONDS = int(os.environ.get("PRICE_TTL_SECONDS", "300"))
RANKING_KEY = "ranking:live"
# ZSET을 쓴 주체가 함께 SET 한다 — 004 RankingBoard도 같은 키를 쓴다(arch/infra.md §5).
# TTL 없음: 마지막 갱신 시각은 만료되면 안 된다(사라지면 004가 스냅샷 시각으로 폴백한다).
RANKING_UPDATED_AT_KEY = "ranking:updated_at"
FX_LAST_KEY = "fx:usdkrw:last"  # 읽기 전용 — 쓰기는 001 FxGate/FxCacheWarmer만 (헌법 III)

CHANNEL_PRICE_US = "ingest.price.us"
CHANNEL_PRICE_KR = "ingest.price.kr"
CHANNEL_FX = "ingest.fx"


# ── 순수 함수 (T061이 검증) ─────────────────────────────────────────────


class WalletState(NamedTuple):
    wallet_id: int
    user_id: int
    cash_krw: int


class Position(NamedTuple):
    company_id: int
    qty: int
    currency: str  # 'KRW' | 'USD' (001 company.currency)


def price_key(market: str, code: str) -> str:
    """001 계약 ③ 키 — market은 company 테이블 값 그대로('KR'/'US')."""
    return f"price:{market}:{code}"


def price_redis_value(price: Decimal, prev_close: Decimal, as_of_epoch: int) -> str:
    """QuoteService가 읽는 값 형식: "price|prevClose|asOfEpochSeconds"."""
    return f"{price}|{prev_close}|{as_of_epoch}"


def parse_fx_last(raw: str) -> Decimal:
    """FxCacheWarmer가 쓴 "rate|asOfEpochSeconds"에서 rate만. 파싱일 뿐 환산·조회가 아니다."""
    return Decimal(raw.split("|", 1)[0])


def total_asset_krw(
    cash_krw: int,
    positions: list[tuple[int, Decimal, str]],
    usdkrw: Decimal | None,
) -> int:
    """001 FR-026: 총 평가자산 = 현금 + Σ(수량 × 현재가 × 환율). 국내 환율 1.

    Money 규약(001 R-05): 합산 후 1회 반올림(HALF_UP) — backend AssetValuationService 동일.
    """
    stock_sum = Decimal(0)
    for qty, price, currency in positions:
        if currency == "USD":
            if usdkrw is None:
                raise ValueError("미국 포지션 환율 없음 — fx:usdkrw:last 미존재")
            rate = usdkrw
        else:
            rate = Decimal(1)
        stock_sum += Decimal(qty) * price * rate
    return cash_krw + int(stock_sum.quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def select_wallets(
    all_wallet_ids: set[int],
    holders_by_company: dict[int, set[int]],
    updated_company_ids: set[int],
    fx_updated: bool,
) -> set[int]:
    """FR-023 재계산 선별: 현재가 갱신 → 그 종목 보유 지갑만, 환율 갱신 → 전체."""
    if fx_updated:
        return set(all_wallet_ids)
    selected: set[int] = set()
    for company_id in updated_company_ids:
        selected |= holders_by_company.get(company_id, set())
    return selected


def recompute_scores(
    wallets: list[WalletState],
    positions_by_wallet: dict[int, list[Position]],
    prices: dict[int, Decimal],
    fx_last_raw: str | None,
    targets: set[int],
) -> dict[int, int]:
    """대상 지갑의 총 평가자산 → {user_id: totalAssetKrw} (ranking:live ZADD 입력).

    환율은 배치당 1회 파싱해 모든 지갑에 같은 값(NF-01). 보유 종목 현재가가 없거나
    미국 포지션인데 환율이 없으면 그 지갑은 건너뛴다 — 이전 점수 유지가 틀린 점수보다 낫다.
    """
    rate = parse_fx_last(fx_last_raw) if fx_last_raw else None
    scores: dict[int, int] = {}
    for wallet in wallets:
        if wallet.wallet_id not in targets:
            continue
        positions = positions_by_wallet.get(wallet.wallet_id, [])
        if any(p.company_id not in prices for p in positions):
            log.warning("지갑 %s 건너뜀: 현재가 없음", wallet.wallet_id)
            continue
        if rate is None and any(p.currency == "USD" for p in positions):
            log.warning("지갑 %s 건너뜀: fx:usdkrw:last 없음", wallet.wallet_id)
            continue
        valued = [(p.qty, prices[p.company_id], p.currency) for p in positions]
        scores[wallet.user_id] = total_asset_krw(wallet.cash_krw, valued, rate)
    return scores


# ── I/O 래퍼 (integration에서만 검증 — Kafka·Redis·PG·Spark 필요) ──────


def process_batch(rows, pg_dsn: str, redis_url: str) -> None:
    """마이크로배치 하나: rows = [(channel, value_bytes)]. 멱등 — 재전달을 흡수한다."""
    import psycopg
    import redis as redis_lib

    price_updates: list[dict] = []
    fx_updates: list[dict] = []
    for channel, value in rows:
        message = json.loads(value)
        if channel == CHANNEL_FX:
            fx_updates.append(message)
        else:
            price_updates.append(message)
    if not price_updates and not fx_updates:
        return

    r = redis_lib.Redis.from_url(redis_url, decode_responses=True)
    with psycopg.connect(pg_dsn) as conn:
        # 1) 현재가 → Redis (001 계약 ③, TTL 60s, 최신값 덮어쓰기)
        for m in price_updates:
            value = price_redis_value(
                Decimal(str(m["price"])), Decimal(str(m["prevClose"])), int(m["asOf"])
            )
            r.set(price_key(m["market"], m["code"]), value, ex=PRICE_TTL_SECONDS)

        # 2) 환율 고시 → fx_rate insert (as_of PK 멱등). fx:* 캐시는 건드리지 않는다.
        with conn.cursor() as cur:
            for m in fx_updates:
                cur.execute(
                    "INSERT INTO fx_rate (as_of, rate, source) "
                    "VALUES (to_timestamp(%s), %s, %s) ON CONFLICT (as_of) DO NOTHING",
                    (int(m["asOf"]), str(m["rate"]), m.get("source", "koreaexim")),
                )

        # 3) 재계산 대상 선별 → ranking:live 갱신
        with conn.cursor() as cur:
            cur.execute("SELECT id, user_id, cash_krw FROM wallet WHERE kind = 'live'")
            wallets = [WalletState(*row) for row in cur.fetchall()]
            cur.execute(
                "SELECT p.wallet_id, p.company_id, p.qty, c.currency, c.market, c.code "
                "FROM position p JOIN company c ON c.id = p.company_id"
            )
            positions_by_wallet: dict[int, list[Position]] = {}
            holders_by_company: dict[int, set[int]] = {}
            key_by_company: dict[int, str] = {}
            company_id_by_mkt_code: dict[tuple[str, str], int] = {}
            for wallet_id, company_id, qty, currency, market, code in cur.fetchall():
                positions_by_wallet.setdefault(wallet_id, []).append(
                    Position(company_id, qty, currency)
                )
                holders_by_company.setdefault(company_id, set()).add(wallet_id)
                key_by_company[company_id] = price_key(market, code)
                company_id_by_mkt_code[(market, code)] = company_id
        conn.commit()

    updated_company_ids = {
        company_id_by_mkt_code[(m["market"], m["code"])]
        for m in price_updates
        if (m["market"], m["code"]) in company_id_by_mkt_code  # 미보유 종목은 선별 불필요
    }
    targets = select_wallets(
        {w.wallet_id for w in wallets}, holders_by_company,
        updated_company_ids, fx_updated=bool(fx_updates),
    )
    if not targets:
        return

    # 보유 종목 현재가 일괄 조회 (Redis 마지막 값 — FR-024 원천 장애 시 마지막 값 유지)
    needed = sorted({p.company_id for wid in targets for p in positions_by_wallet.get(wid, [])})
    prices: dict[int, Decimal] = {}
    if needed:
        raw_values = r.mget([key_by_company[cid] for cid in needed])
        for cid, raw in zip(needed, raw_values, strict=True):
            if raw is not None:
                prices[cid] = Decimal(raw.split("|", 1)[0])

    scores = recompute_scores(
        wallets, positions_by_wallet, prices, r.get(FX_LAST_KEY), targets
    )
    if scores:
        r.zadd(RANKING_KEY, {str(user_id): score for user_id, score in scores.items()})
        r.set(RANKING_UPDATED_AT_KEY, int(time.time()))
    log.info(
        "batch done: price=%d fx=%d targets=%d scored=%d",
        len(price_updates), len(fx_updates), len(targets), len(scores),
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="007 stream-realtime")
    parser.add_argument("--checkpoint", required=True, help="HDFS 체크포인트 경로 (008 R7)")
    parser.add_argument("--kafka", default=os.environ.get("KAFKA_BOOTSTRAP", "kafka:9092"))
    parser.add_argument("--pg-dsn", default=os.environ.get("PG_DSN", ""))
    parser.add_argument("--redis-url", default=os.environ.get("REDIS_URL", ""))
    args = parser.parse_args()

    from pyspark.sql import SparkSession

    spark = SparkSession.builder.appName("stream-realtime").getOrCreate()
    stream = (
        spark.readStream.format("kafka")
        .option("kafka.bootstrap.servers", args.kafka)
        .option("subscribe", f"{CHANNEL_PRICE_US},{CHANNEL_PRICE_KR},{CHANNEL_FX}")
        .option("startingOffsets", "earliest")  # 하류 멱등(as_of PK·덮어쓰기)이 중복 흡수
        .load()
    )

    def handle(batch_df, _epoch_id):
        rows = [
            (row["topic"], row["value"])
            for row in batch_df.selectExpr("topic", "CAST(value AS STRING) AS value").collect()
        ]
        process_batch(rows, args.pg_dsn, args.redis_url)

    (
        stream.writeStream.foreachBatch(handle)
        .option("checkpointLocation", args.checkpoint)
        .trigger(processingTime="5 seconds")
        .start()
        .awaitTermination()
    )


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    main()
