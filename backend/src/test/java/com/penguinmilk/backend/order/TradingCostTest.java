package com.penguinmilk.backend.order;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import org.junit.jupiter.api.Test;

/**
 * 돈 경로 선행 테스트(헌법 IX, R-14) — {@link TradingCost}. 국내 매수 검산은 {@code quickstart.md}
 * 시나리오 1·검산식 표의 숫자 그대로. FR-025, data-model.md §3.
 *
 * <p>미국 매수(T037)·매도(T049)의 검산은 US2·US4에서 각 스토리 테스트가 더한다 —
 * 여기서는 US1 체크포인트(국내 매수)만.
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
}
