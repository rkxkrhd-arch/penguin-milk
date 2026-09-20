package com.penguinmilk.backend.quote;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 현재가에서 파생되는 값 — <b>두 경로가 같은 값을 내는지</b>가 요점이다.
 *
 * <p>같은 종목의 현재가가 {@code GET /api/quotes/{id}}와 011의 시세 통로 둘로 화면에 닿는다.
 * 등락률을 각자 계산하면 반올림 자리가 한쪽만 바뀌는 날 같은 값에 다른 등락률이 붙고, 화면은
 * 두 경로를 구분하지 않으므로 숫자가 깜빡이는 것으로 보인다.
 */
class QuoteMathTest {

    private static BigDecimal pct(String price, String prevClose) {
        return QuoteMath.changePct(new BigDecimal(price), new BigDecimal(prevClose));
    }

    @Test
    @DisplayName("오르면 양수, 내리면 음수")
    void sign() {
        assertThat(pct("71500", "70800")).isEqualByComparingTo("0.99");
        assertThat(pct("70000", "70800")).isEqualByComparingTo("-1.13");
    }

    @Test
    @DisplayName("소수 둘째 자리에서 반올림한다 — 화면이 그대로 그리는 값이라 자릿수가 계약이다")
    void scale() {
        assertThat(pct("71500", "70800").scale()).isEqualTo(2);
        // 0.9887...% → 0.99. 내림이면 0.98이 되어 REST와 갈린다.
        assertThat(pct("71500", "70800")).isEqualByComparingTo("0.99");
    }

    @Test
    @DisplayName("전일 종가가 0이면 0이다 — 예외로 끊으면 시세 한 건이 통로 전체를 멈춘다")
    void zeroBase() {
        assertThat(QuoteMath.changePct(new BigDecimal("71500"), BigDecimal.ZERO))
                .isEqualByComparingTo("0");
        assertThat(QuoteMath.changePct(new BigDecimal("71500"), null)).isEqualByComparingTo("0");
    }

    @Test
    @DisplayName("변동이 없으면 0이다")
    void flat() {
        assertThat(pct("70800", "70800")).isEqualByComparingTo("0");
    }

    @Test
    @DisplayName("미국만 15분 지연이다 — 종목의 성질이지 시세 한 건의 성질이 아니다")
    void delayed() {
        assertThat(QuoteMath.delayedMinutes("US")).isEqualTo(15);
        assertThat(QuoteMath.delayedMinutes("KR")).isZero();
        assertThat(QuoteMath.delayedMinutes(null)).isZero();
    }
}
