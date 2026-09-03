package com.penguinmilk.backend.wallet;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import org.junit.jupiter.api.Test;

/**
 * 돈 경로 선행 테스트(헌법 IX, C1) — {@link Position} upsert.
 * FR-014, research.md R-08, data-model.md §2. 매수는 수량 가중 평균(위탁수수료 미포함),
 * 매도는 평단·평균 환율 불변, 전량 매도 후 재매수는 새 기준으로 다시 누적.
 */
class PositionMathTest {

    @Test
    void open_sets_initial_qty_avg_and_fx() {
        Position p = Position.open(10L, 20L, 3, new BigDecimal("71200"), BigDecimal.ONE);
        assertThat(p.getQty()).isEqualTo(3);
        assertThat(p.getAvgPriceLocal()).isEqualByComparingTo("71200");
        assertThat(p.getAvgFxRate()).isEqualByComparingTo("1");
    }

    @Test
    void addBuy_weights_avg_price_by_quantity_excluding_commission() {
        Position p = Position.open(10L, 20L, 3, new BigDecimal("71200"), BigDecimal.ONE);
        p.addBuy(2, new BigDecimal("80000"), BigDecimal.ONE);
        assertThat(p.getQty()).isEqualTo(5);
        // (3*71200 + 2*80000) / 5 = 373600 / 5 = 74720
        assertThat(p.getAvgPriceLocal()).isEqualByComparingTo("74720");
    }

    @Test
    void addBuy_weights_avg_fx_rate_by_quantity() {
        Position p = Position.open(10L, 20L, 3, new BigDecimal("412.30"), new BigDecimal("1300"));
        p.addBuy(2, new BigDecimal("412.30"), new BigDecimal("1350"));
        // (3*1300 + 2*1350) / 5 = 6600 / 5 = 1320
        assertThat(p.getAvgFxRate()).isEqualByComparingTo("1320");
    }

    @Test
    void reduce_keeps_avg_unchanged() {
        Position p = Position.open(10L, 20L, 5, new BigDecimal("74720"), BigDecimal.ONE);
        p.reduce(2);
        assertThat(p.getQty()).isEqualTo(3);
        assertThat(p.getAvgPriceLocal()).isEqualByComparingTo("74720");
    }

    @Test
    void reduce_to_zero_leaves_qty_zero_for_caller_to_delete() {
        Position p = Position.open(10L, 20L, 3, new BigDecimal("74720"), BigDecimal.ONE);
        p.reduce(3);
        assertThat(p.getQty()).isZero();
    }
}
