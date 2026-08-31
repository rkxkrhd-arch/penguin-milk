package com.penguinmilk.backend.company.calc;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import org.assertj.core.data.Offset;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 52주 위치 — 002 FR-012 (ST-18), {@code specs/002-stock-page/data-model.md §2-3}.
 *
 * <p>{@code 52주 최고 대비 -8.2%}를 헤더에 작게 붙인다. 종가 기준이다 —
 * {@code daily_price}에 장중 고가·저가가 없다. 먼저 실패(헌법 IX).
 */
class Week52PositionTest {

    private static BigDecimal bd(String v) {
        return new BigDecimal(v);
    }

    /** 최소 거래일을 넘긴 정상 구간. */
    private static final long ENOUGH = 250;

    @Test
    @DisplayName("최고 대비 얼마나 내려왔는지 — 음수 퍼센트")
    void percentBelowHigh() {
        Week52Position.Result r =
                Week52Position.of(bd("100"), bd("80"), ENOUGH, bd("91.8"));

        assertThat(r).isNotNull();
        assertThat(r.high()).isEqualByComparingTo("100");
        assertThat(r.low()).isEqualByComparingTo("80");
        assertThat(r.fromHighPct()).isCloseTo(-8.2, Offset.offset(0.001));
    }

    @Test
    @DisplayName("신고가면 0%")
    void atHighIsZero() {
        assertThat(Week52Position.of(bd("100"), bd("80"), ENOUGH, bd("100")).fromHighPct())
                .isEqualTo(0.0);
    }

    @Test
    @DisplayName("현재가가 52주 최고를 넘으면 양수 — 오늘 신고가를 찍은 경우")
    void aboveHighIsPositive() {
        // 현재가는 오늘 시세라 구간 집계에 아직 없을 수 있다.
        assertThat(Week52Position.of(bd("100"), bd("80"), ENOUGH, bd("110")).fromHighPct())
                .isEqualTo(10.0);
    }

    @Test
    @DisplayName("★ 거래일이 없으면 null — 신규 상장은 52주 위치를 표시하지 않는다(Edge Case)")
    void noHistoryIsNull() {
        assertThat(Week52Position.of(null, null, 0, bd("100"))).isNull();
    }

    @Test
    @DisplayName("★ 하루치로는 표시하지 않는다 — 숫자는 나오지만 뜻이 없다")
    void singleDayIsNull() {
        // 상장 1일차: high == low == 그 종가라 0.0%가 나온다. 그럴싸하지만 52주가 아니다.
        assertThat(Week52Position.of(bd("100"), bd("100"), 1, bd("100"))).isNull();
    }

    @Test
    @DisplayName("최소 거래일 경계 — 20일 미만은 null, 20일부터 표시")
    void minimumTradingDaysBoundary() {
        assertThat(Week52Position.MIN_TRADING_DAYS).isEqualTo(20);
        assertThat(Week52Position.of(bd("100"), bd("80"), 19, bd("90"))).isNull();
        assertThat(Week52Position.of(bd("100"), bd("80"), 20, bd("90"))).isNotNull();
    }

    @Test
    @DisplayName("최고가 0이면 null — 0으로 나누지 않는다")
    void zeroHighIsNull() {
        assertThat(Week52Position.of(bd("0"), bd("0"), ENOUGH, bd("0"))).isNull();
    }
}
