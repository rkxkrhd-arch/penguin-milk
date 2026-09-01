package com.penguinmilk.backend.order;

import static org.assertj.core.api.Assertions.assertThat;

import com.penguinmilk.backend.common.config.TradingCostRates;
import java.math.BigDecimal;
import org.junit.jupiter.api.Test;

/**
 * 돈 경로 선행 테스트(헌법 IX, R-14) — {@link MaxQuantity}. FR-001·SC-007.
 * <b>위탁수수료를 포함</b>해야 매수 후 현금이 음수가 되지 않는다.
 */
class MaxQuantityTest {

    @Test
    void kr_buy_includes_commission_quickstart_scenario_1() {
        // floor(9,786,368 / (71,200 × 1.00015 × 1)) = floor(137.42…) = 137
        int max = MaxQuantity.forBuy(9_786_368L, new BigDecimal("71200"),
                TradingCostRates.KR_COMMISSION, BigDecimal.ONE);
        assertThat(max).isEqualTo(137);
    }

    @Test
    void returns_zero_when_one_share_plus_fee_is_unaffordable() {
        int max = MaxQuantity.forBuy(1_000L, new BigDecimal("71200"),
                TradingCostRates.KR_COMMISSION, BigDecimal.ONE);
        assertThat(max).isZero();
    }

    @Test
    void us_buy_applies_fx_rate_and_us_commission() {
        // unit = 412.30 × 1.001 × 1300.5 ≈ 536,732.35 → floor(2,000,000 / …) = 3
        int max = MaxQuantity.forBuy(2_000_000L, new BigDecimal("412.30"),
                TradingCostRates.US_COMMISSION, new BigDecimal("1300.5"));
        assertThat(max).isEqualTo(3);
    }

    @Test
    void zero_cash_yields_zero() {
        assertThat(MaxQuantity.forBuy(0L, new BigDecimal("71200"),
                TradingCostRates.KR_COMMISSION, BigDecimal.ONE)).isZero();
    }
}
