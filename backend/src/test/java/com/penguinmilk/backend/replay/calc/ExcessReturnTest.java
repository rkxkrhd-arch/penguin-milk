package com.penguinmilk.backend.replay.calc;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 009 S73 — 초과수익률 = 내 수익률 − 벤치마크. 벤치마크가 없으면 0이 아니라 null이다(헌법 II). */
class ExcessReturnTest {

    @Test
    @DisplayName("+3.50% − (−31.93%) = +35.43%p")
    void subtracts() {
        assertThat(ExcessReturn.of(new BigDecimal("3.50"), new BigDecimal("-31.93"))).isEqualByComparingTo("35.43");
    }

    @Test
    @DisplayName("지수와 같으면 0.00")
    void zeroWhenEqual() {
        assertThat(ExcessReturn.of(new BigDecimal("10.00"), new BigDecimal("10.00"))).isEqualByComparingTo("0.00");
    }

    @Test
    @DisplayName("벤치마크가 없으면 null — '지수와 같았다'가 아니라 '모른다'")
    void nullWithoutBenchmark() {
        assertThat(ExcessReturn.of(new BigDecimal("10.00"), null)).isNull();
    }
}
