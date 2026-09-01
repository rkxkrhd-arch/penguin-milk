package com.penguinmilk.backend.order;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import org.junit.jupiter.api.Test;

/**
 * 돈 경로 선행 테스트(헌법 IX, R-14) — {@link TradingCost}. 국내 매수 검산은 {@code quickstart.md}
 * 시나리오 1·검산식 표의 숫자 그대로. FR-025, data-model.md §3.
 *
 * <p>국내 매수(T019, US1) + 미국 매수(T037, US2). 매도(T049)의 검산은 US4에서 더한다.
 */
class TradingCostTest {

    @Test
    void kr_buy_matches_quickstart_scenario_1() {
        TradingCost.Result r = TradingCost.of("buy", "KRW", new BigDecimal("71200"), 3, BigDecimal.ONE);

        assertThat(r.amountKrw()).isEqualTo(213_600L);   // 71,200 × 3
        assertThat(r.feeKrw()).isEqualTo(32L);           // 213,600 × 0.015% = 32.04 → 32
        assertThat(r.taxKrw()).isZero();                 // 매수는 세금 0
        assertThat(r.settleKrw()).isEqualTo(213_632L);   // 총 출금액 = 213,600 + 32
    }

    @Test
    void fee_rounds_half_up_at_the_boundary() {
        // 10,000 × 0.015% = 1.5 → HALF_UP → 2
        TradingCost.Result r = TradingCost.of("buy", "KRW", new BigDecimal("10000"), 1, BigDecimal.ONE);
        assertThat(r.feeKrw()).isEqualTo(2L);
    }

    @Test
    void sub_won_fee_floors_to_zero_and_settle_equals_amount() {
        // 1,000 × 0.015% = 0.15 → 0 (Edge Case: 비용 원 단위 미만 시 ₩0, 차감 0)
        TradingCost.Result r = TradingCost.of("buy", "KRW", new BigDecimal("1000"), 1, BigDecimal.ONE);
        assertThat(r.feeKrw()).isZero();
        assertThat(r.settleKrw()).isEqualTo(1_000L);
    }

    @Test
    void amount_uses_price_times_qty_for_domestic() {
        TradingCost.Result r = TradingCost.of("buy", "KRW", new BigDecimal("71234.5"), 7, BigDecimal.ONE);
        assertThat(r.amountKrw()).isEqualTo(498_642L);   // 71,234.5 × 7 = 498,641.5 → 498,642
    }

    // ── 미국 매수 (T037, US2) — FR-025, 헌법 III, data-model.md §3 ──────

    @Test
    void us_buy_matches_us2_scenario_1() {
        // $412.30 × 3주 @ 환율 1,300.5 (spec US2 Independent Test)
        TradingCost.Result r = TradingCost.of("buy", "USD", new BigDecimal("412.30"), 3, new BigDecimal("1300.5"));

        assertThat(r.amountKrw()).isEqualTo(1_608_588L);  // 412.30 × 3 × 1,300.5 = 1,608,588.45 → 1,608,588
        assertThat(r.feeKrw()).isEqualTo(1_609L);         // 1,608,588 × 0.1% = 1,608.588 → 1,609
        assertThat(r.taxKrw()).isZero();                  // 매수는 세금 0
        assertThat(r.settleKrw()).isEqualTo(1_610_197L);  // 총 출금액 = 1,608,588 + 1,609
    }

    @Test
    void us_buy_applies_commission_to_won_amount_not_dollars() {
        // 달러로 계산 후 환산이 아니라 원화 체결금액에 요율 (헌법 III)
        // $100.00 × 1주 @ 1,000 = ₩100,000 → 수수료 = 100,000 × 0.1% = ₩100
        TradingCost.Result r = TradingCost.of("buy", "USD", new BigDecimal("100.00"), 1, new BigDecimal("1000"));
        assertThat(r.amountKrw()).isEqualTo(100_000L);
        assertThat(r.feeKrw()).isEqualTo(100L);
        assertThat(r.settleKrw()).isEqualTo(100_100L);
    }

    @Test
    void us_buy_amount_rounds_half_up_after_fx_conversion() {
        // $10.00 × 1주 × 1,234.55 = 12,345.5 → HALF_UP → 12,346
        TradingCost.Result r = TradingCost.of("buy", "USD", new BigDecimal("10.00"), 1, new BigDecimal("1234.55"));
        assertThat(r.amountKrw()).isEqualTo(12_346L);
    }
}
