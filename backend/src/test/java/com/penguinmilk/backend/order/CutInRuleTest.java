package com.penguinmilk.backend.order;

import static org.assertj.core.api.Assertions.assertThat;

import com.penguinmilk.backend.order.CutInRule.Context;
import java.math.BigDecimal;
import org.junit.jupiter.api.Test;

/**
 * 컷인 판정(T063, US6) — FR-016·017, R-11, contracts/constants.md §4.
 * 체결 시점 조건 ①②④⑧만 여기서 판정한다(③⑤⑥⑦은 포트폴리오 열람 = 004).
 *
 * <p>"같은 조건 하루 1회"는 표시 이력 저장 위치가 미정이라 {@link CutInRule#decide}에 없다 —
 * 호출부에서 거를 항목(클래스 Javadoc 참조).
 */
class CutInRuleTest {

    private static final BigDecimal FLAT = BigDecimal.ZERO;

    // ── ① 첫 매수 ─────────────────────────────────────────────────

    @Test
    void first_buy_wins() {
        assertThat(CutInRule.decide(buy().firstBuy(true).build())).isEqualTo(CutInRule.FIRST_BUY);
    }

    @Test
    void first_buy_does_not_apply_to_a_sell() {
        // 첫 주문이 매도일 수는 없지만, 조건은 매수에만 건다
        assertThat(CutInRule.decide(sell().firstBuy(true).build())).isNull();
    }

    // ── ② 직전 5거래일 −5% 이하 매수 ─────────────────────────────

    @Test
    void averaging_down_fires_at_and_below_minus_five_percent() {
        assertThat(CutInRule.decide(buy().fiveDay("-5").build())).isEqualTo(CutInRule.AVERAGING_DOWN);
        assertThat(CutInRule.decide(buy().fiveDay("-12.4").build())).isEqualTo(CutInRule.AVERAGING_DOWN);
    }

    @Test
    void averaging_down_does_not_fire_just_above_the_threshold() {
        assertThat(CutInRule.decide(buy().fiveDay("-4.99").build())).isNull();
    }

    @Test
    void averaging_down_does_not_apply_to_a_sell() {
        assertThat(CutInRule.decide(sell().fiveDay("-20").build())).isNull();
    }

    // ── ④ +10% 이상 익절 매도 ────────────────────────────────────

    @Test
    void take_profit_fires_at_and_above_ten_percent() {
        assertThat(CutInRule.decide(sell().gain("10").build())).isEqualTo(CutInRule.TAKE_PROFIT);
        assertThat(CutInRule.decide(sell().gain("37.5").build())).isEqualTo(CutInRule.TAKE_PROFIT);
    }

    @Test
    void take_profit_does_not_fire_below_threshold_or_on_a_buy() {
        assertThat(CutInRule.decide(sell().gain("9.99").build())).isNull();
        assertThat(CutInRule.decide(buy().gain("50").build())).isNull();
    }

    // ── ⑧ 한 종목 비중 80% 이상 ──────────────────────────────────

    @Test
    void all_in_fires_at_and_above_eighty_percent_on_both_sides() {
        assertThat(CutInRule.decide(buy().weight("80").build())).isEqualTo(CutInRule.ALL_IN);
        assertThat(CutInRule.decide(sell().weight("95.2").build())).isEqualTo(CutInRule.ALL_IN);
    }

    @Test
    void all_in_does_not_fire_just_below_the_threshold() {
        assertThat(CutInRule.decide(buy().weight("79.99").build())).isNull();
    }

    // ── 우선순위: 동시 충족 시 ①→⑧ 중 1개 ───────────────────────

    @Test
    void highest_priority_condition_wins_when_several_match() {
        // ①+②+⑧ 동시 충족 → ①
        assertThat(CutInRule.decide(buy().firstBuy(true).fiveDay("-30").weight("90").build()))
                .isEqualTo(CutInRule.FIRST_BUY);
        // ②+⑧ → ②
        assertThat(CutInRule.decide(buy().fiveDay("-30").weight("90").build()))
                .isEqualTo(CutInRule.AVERAGING_DOWN);
        // ④+⑧ → ④
        assertThat(CutInRule.decide(sell().gain("40").weight("90").build()))
                .isEqualTo(CutInRule.TAKE_PROFIT);
    }

    // ── 판정 데이터 결측 → null (체결은 정상) ────────────────────

    @Test
    void missing_judgement_data_yields_no_cut_in() {
        assertThat(CutInRule.decide(new Context(false, false, null, null, null))).isNull();
        assertThat(CutInRule.decide(new Context(true, false, null, null, null))).isNull();
    }

    @Test
    void ordinary_trade_yields_no_cut_in() {
        assertThat(CutInRule.decide(buy().fiveDay("1.2").weight("12").build())).isNull();
        assertThat(CutInRule.decide(sell().gain("3").weight("12").build())).isNull();
    }

    // ── 판정 시점 분류 — ③⑤⑥⑦은 003이 판정하지 않는다 ──────────

    @Test
    void only_the_four_placement_rules_are_judged_here() {
        assertThat(CutInRule.AT_PLACEMENT).containsExactly(
                CutInRule.FIRST_BUY, CutInRule.AVERAGING_DOWN, CutInRule.TAKE_PROFIT, CutInRule.ALL_IN);
    }

    // ── helpers ───────────────────────────────────────────────────

    private static Builder buy() {
        return new Builder(false);
    }

    private static Builder sell() {
        return new Builder(true);
    }

    /** 읽기 쉬운 {@link Context} 조립기 — 지정하지 않은 판정 데이터는 "충족 안 함" 값. */
    private static final class Builder {
        private final boolean sell;
        private boolean firstBuy;
        private BigDecimal fiveDay = FLAT;
        private BigDecimal gain = FLAT;
        private BigDecimal weight = FLAT;

        private Builder(boolean sell) {
            this.sell = sell;
        }

        Builder firstBuy(boolean value) {
            this.firstBuy = value;
            return this;
        }

        Builder fiveDay(String pct) {
            this.fiveDay = new BigDecimal(pct);
            return this;
        }

        Builder gain(String pct) {
            this.gain = new BigDecimal(pct);
            return this;
        }

        Builder weight(String pct) {
            this.weight = new BigDecimal(pct);
            return this;
        }

        Context build() {
            return new Context(sell, firstBuy, fiveDay, gain, weight);
        }
    }
}
