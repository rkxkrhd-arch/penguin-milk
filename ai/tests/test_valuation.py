"""T061 — 총 평가자산 재계산 산식 테스트 (⚠ 돈 경로, 헌법 IX: 구현 T040보다 먼저 작성).

대상: jobs/stream_realtime.py 의 순수 함수부 (Spark 없이 임포트 가능해야 한다).

검증 계약:
- 001 FR-026: 총 평가자산 = 현금 + Σ(수량 × 현재가 × 환율). 국내 환율 1, 미국은
  FxGate가 유지하는 `fx:usdkrw:last` 값. 대조 벡터로 증명.
- 001 Money 규약(research R-05): 포지션별 반올림이 아니라 **합산 후 1회 반올림**(HALF_UP)
  — backend AssetValuationService와 동일.
- 헌법 III: 환율은 `fx:usdkrw:last`(형식 "rate|asOfEpochSeconds") 파싱만 — 자체
  조회·계산·캐시 없음.
- FR-023 선별: 현재가 갱신 → 그 종목 보유 지갑만, 환율 갱신 → 전체.
- NF-01: 랭킹 점수 = 지갑 총 평가자산, 같은 환율 1회 파싱 — 같은 함수가 증명.
- FR-024 / 001 공유 계약 ③: Redis price 값 형식 "price|prevClose|asOfEpochSeconds".
  TTL은 갱신 주기(기본 60초)보다 넉넉히 길어야 한다
  — 근거는 `test_price_ttl_outlives_one_poll_cycle`.
"""

import sys
from decimal import Decimal
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "jobs"))
import stream_realtime as sr  # noqa: E402

FX_LAST = "1390.50|1756693200"  # FxCacheWarmer 형식: rate|asOfEpochSeconds


# ── 001 FR-026 산식 대조 벡터 ──────────────────────────────────────────


def test_fr026_total_asset_mixed_wallet():
    """현금 1,000,000 + KR 10×70,000×1 + US 5×130.00×1390.50 = 2,603,825."""
    positions = [
        (10, Decimal("70000"), "KRW"),
        (5, Decimal("130.00"), "USD"),
    ]
    assert sr.total_asset_krw(1_000_000, positions, Decimal("1390.50")) == 2_603_825


def test_fr026_domestic_rate_is_one_without_fx():
    """국내 종목만 보유하면 환율 없이도 계산된다(환율 = 1)."""
    positions = [(3, Decimal("50000"), "KRW")]
    assert sr.total_asset_krw(100_000, positions, None) == 250_000


def test_fr026_cash_only():
    assert sr.total_asset_krw(5_000_000, [], None) == 5_000_000


def test_fr026_usd_without_rate_raises():
    """미국 포지션이 있는데 환율이 없으면 계산하지 않는다(잘못된 값 금지)."""
    with pytest.raises(ValueError):
        sr.total_asset_krw(0, [(1, Decimal("100"), "USD")], None)


# ── 001 Money 규약: 합산 후 1회 반올림(HALF_UP) ────────────────────────


def test_sum_then_round_once():
    """100.4 + 100.4 = 200.8 → 201. 포지션별 반올림이면 100 + 100 = 200 — 실패해야 한다."""
    positions = [
        (1, Decimal("0.10"), "USD"),  # 0.10 × 1004.00 = 100.4
        (1, Decimal("0.10"), "USD"),  # 100.4
    ]
    assert sr.total_asset_krw(0, positions, Decimal("1004.00")) == 201


def test_half_up_rounding():
    """x.5 는 올림(HALF_UP) — backend BigDecimal HALF_UP과 동일."""
    positions = [(1, Decimal("1.005"), "USD")]  # 1.005 × 100 = 100.5
    assert sr.total_asset_krw(0, positions, Decimal("100")) == 101


# ── 헌법 III: fx:usdkrw:last 읽기 전용 파싱 ────────────────────────────


def test_parse_fx_last():
    assert sr.parse_fx_last(FX_LAST) == Decimal("1390.50")


# ── FR-023 재계산 선별 ─────────────────────────────────────────────────


def test_select_wallets_price_update_only_holders():
    holders = {7: {1, 2}, 8: {2, 3}}  # company_id → 보유 wallet_id
    all_wallets = {1, 2, 3, 4}
    assert sr.select_wallets(all_wallets, holders, {7}, fx_updated=False) == {1, 2}


def test_select_wallets_fx_update_all():
    holders = {7: {1}}
    all_wallets = {1, 2, 3}
    assert sr.select_wallets(all_wallets, holders, set(), fx_updated=True) == {1, 2, 3}


def test_select_wallets_no_update_none():
    assert sr.select_wallets({1, 2}, {}, set(), fx_updated=False) == set()


# ── NF-01: 랭킹 점수 = 지갑 총 평가자산, 동일 환율 ─────────────────────


def test_nf01_ranking_score_equals_wallet_valuation():
    wallets = [
        sr.WalletState(wallet_id=1, user_id=11, cash_krw=1_000_000),
        sr.WalletState(wallet_id=2, user_id=22, cash_krw=500_000),
    ]
    positions = {
        1: [sr.Position(company_id=7, qty=5, currency="USD"),
            sr.Position(company_id=9, qty=10, currency="KRW")],
        2: [sr.Position(company_id=7, qty=2, currency="USD")],
    }
    prices = {7: Decimal("130.00"), 9: Decimal("70000")}

    scores = sr.recompute_scores(wallets, positions, prices, FX_LAST, targets={1, 2})

    rate = sr.parse_fx_last(FX_LAST)  # 같은 환율 1회 — 지갑 화면과 동일 산식으로 대조
    assert scores[11] == sr.total_asset_krw(
        1_000_000, [(5, Decimal("130.00"), "USD"), (10, Decimal("70000"), "KRW")], rate
    )
    assert scores[22] == sr.total_asset_krw(500_000, [(2, Decimal("130.00"), "USD")], rate)
    assert scores[11] == 2_603_825  # FR-026 벡터와 동일 지갑 → 동일 값


def test_recompute_skips_wallet_with_missing_price():
    """보유 종목 현재가가 없으면(캐시 만료 등) 그 지갑은 건너뛴다 — 틀린 점수 금지."""
    wallets = [sr.WalletState(1, 11, 0), sr.WalletState(2, 22, 100)]
    positions = {1: [sr.Position(7, 1, "KRW")], 2: []}
    scores = sr.recompute_scores(wallets, positions, prices={}, fx_last_raw=None,
                                 targets={1, 2})
    assert 11 not in scores
    assert scores[22] == 100


def test_recompute_skips_usd_wallet_without_fx():
    wallets = [sr.WalletState(1, 11, 0)]
    positions = {1: [sr.Position(7, 1, "USD")]}
    scores = sr.recompute_scores(wallets, positions, {7: Decimal("1")}, None, {1})
    assert scores == {}


def test_recompute_only_targets():
    wallets = [sr.WalletState(1, 11, 100), sr.WalletState(2, 22, 200)]
    scores = sr.recompute_scores(wallets, {}, {}, None, targets={2})
    assert scores == {22: 200}


# ── 001 공유 계약 ③: Redis price 값 형식 · TTL ─────────────────────────


def test_price_redis_value_format():
    """QuoteService가 읽는 형식: "price|prevClose|asOfEpochSeconds"."""
    value = sr.price_redis_value(Decimal("130.00"), Decimal("128.00"), 1756693200)
    assert value == "130.00|128.00|1756693200"
    price, prev, as_of = value.split("|")
    assert Decimal(price) == Decimal("130.00")
    assert Decimal(prev) == Decimal("128.00")
    assert int(as_of) == 1756693200


def test_price_key_and_ttl():
    assert sr.price_key("US", "NVDA") == "price:US:NVDA"
    assert sr.RANKING_KEY == "ranking:live"
    # 004가 이 키 이름으로 읽는다 — 바뀌면 랭킹 헤더의 갱신 시각이 조용히 사라진다.
    assert sr.RANKING_UPDATED_AT_KEY == "ranking:updated_at"
    assert sr.FX_LAST_KEY == "fx:usdkrw:last"


def test_price_ttl_outlives_one_poll_cycle():
    """★ TTL은 시세가 다시 채워지는 주기보다 **넉넉히** 길어야 한다.

    수집기는 48종목을 순서대로 돈 **뒤에** `PRICE_POLL_INTERVAL`(기본 60초)만큼 쉰다
    (`price_kis.main`). 그래서 한 종목의 갱신 간격은 `루프 한 바퀴 + 60초`이고, 여기에
    Kafka→스트림 5초 마이크로배치가 더 붙는다.

    TTL이 60초였을 때 매 주기마다 루프 시간만큼 키가 비었고, 그 구간의 요청이
    `QuoteService`의 `QUOTE_UNAVAILABLE`에 걸려 **503이 주기적으로 떴다**
    (2026-09-09 운영: `/api/orders/preview` 간헐 503, 화면은 "현재 시세를 불러오지 못했습니다").

    같게 두는 것으로는 부족하다 — 여유가 없으면 루프가 조금만 느려져도 다시 빈다.
    """
    poll_interval_default = 60  # docker-compose.yml `PRICE_POLL_INTERVAL:-60`
    assert sr.PRICE_TTL_SECONDS >= poll_interval_default * 3
