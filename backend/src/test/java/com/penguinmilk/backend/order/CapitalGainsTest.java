package com.penguinmilk.backend.order;

import static org.assertj.core.api.Assertions.assertThat;

import com.penguinmilk.backend.common.config.MarketInfoText;
import com.penguinmilk.backend.order.dto.CapitalGainsView;
import java.math.BigDecimal;
import org.junit.jupiter.api.Test;

/**
 * 돈 경로 선행 테스트(헌법 IX, T058, US5) — {@link CapitalGains}. FR-026, SC-012,
 * quickstart 시나리오 5. 표시 전용이라 잔고·손익·총 평가자산에 반영되지 않는다는 것은
 * {@code FeeCompletenessTest}·{@code NfConsistencyIT}가 별도로 지킨다.
 */
class CapitalGainsTest {

    @Test
    void us_sell_matches_quickstart_scenario_5() {
        // 미국 4주 매도, 평단 $350 · 평균 체결 환율 1,300, 총 입금액 ₩2,142,580
        CapitalGainsView cg = CapitalGains.of(2_142_580L, 4, new BigDecimal("350"), new BigDecimal("1300"));

        assertThat(cg.gainKrw()).isEqualTo(322_580L);   // 2,142,580 − (350 × 4 × 1,300 = 1,820,000)
        assertThat(cg.taxKrw()).isEqualTo(70_968L);     // 322,580 × 22% = 70,967.6 → 70,968
        assertThat(cg.notes()).hasSize(3);
    }

    @Test
    void loss_sale_keeps_negative_gain_and_null_tax() {
        // 매입원가 1,820,000 > 총 입금액 1,000,000 → 손실 매도
        CapitalGainsView cg = CapitalGains.of(1_000_000L, 4, new BigDecimal("350"), new BigDecimal("1300"));

        assertThat(cg.gainKrw()).isEqualTo(-820_000L);
        assertThat(cg.taxKrw()).isNull();               // 화면 "해당 없음 (손실 매도)"
    }

    @Test
    void break_even_sale_has_null_tax() {
        // 양도차익 0도 과세 대상이 아니다(≤ 0)
        CapitalGainsView cg = CapitalGains.of(1_820_000L, 4, new BigDecimal("350"), new BigDecimal("1300"));

        assertThat(cg.gainKrw()).isZero();
        assertThat(cg.taxKrw()).isNull();
    }

    @Test
    void cost_basis_rounds_half_up_to_won() {
        // 매입원가 1.5 × 1 × 1 = 1.5 → HALF_UP → 2 → 차익 10 − 2 = 8
        CapitalGainsView cg = CapitalGains.of(10L, 1, new BigDecimal("1.5"), BigDecimal.ONE);

        assertThat(cg.gainKrw()).isEqualTo(8L);
        assertThat(cg.taxKrw()).isEqualTo(2L);          // 8 × 22% = 1.76 → 2
    }

    @Test
    void notes_come_from_the_single_constant_source() {
        CapitalGainsView cg = CapitalGains.of(2_142_580L, 4, new BigDecimal("350"), new BigDecimal("1300"));

        assertThat(cg.notes()).isEqualTo(MarketInfoText.US_SELL_CAPITAL_GAINS);
    }
}
