package com.penguinmilk.backend.replay.calc;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 009 S71 — 벤치마크는 구간 양끝 종가의 비율이고, 구멍이 있으면 값이 아니라 사유다(FR-044). */
class BenchmarkTest {

    @Test
    @DisplayName("(끝 ÷ 시작 − 1) × 100, 소수 2자리 — 2,500 → 2,750은 +10.00%")
    void ratioOfEndpoints() {
        Benchmark.Result r = Benchmark.of(new BigDecimal("2500.00"), new BigDecimal("2750.00"));

        assertThat(r.available()).isTrue();
        assertThat(r.spxReturnPct()).isEqualByComparingTo("10.00");
        assertThat(r.cashReturnPct()).isEqualByComparingTo("0.00");
        assertThat(r.unavailableReason()).isNull();
    }

    @Test
    @DisplayName("하락도 같은 식 — 3,386.15 → 2,304.92(2020-02-19 → 03-20)는 −31.93%")
    void covidDrawdown() {
        Benchmark.Result r = Benchmark.of(new BigDecimal("3386.15"), new BigDecimal("2304.92"));

        assertThat(r.spxReturnPct()).isEqualByComparingTo("-31.93");
    }

    @Test
    @DisplayName("한쪽 종가가 없으면 null + 사유 — 보간하지 않는다")
    void missingEndpointIsUnavailable() {
        assertThat(Benchmark.of(null, new BigDecimal("2750")).available()).isFalse();
        assertThat(Benchmark.of(new BigDecimal("2500"), null).unavailableReason()).isNotBlank();
        assertThat(Benchmark.of(null, null).cashReturnPct()).as("현금 벤치마크는 언제나 0").isEqualByComparingTo("0.00");
    }

    @Test
    @DisplayName("시작 종가 0은 나눌 수 없다 — 값 대신 사유")
    void zeroStartIsUnavailable() {
        Benchmark.Result r = Benchmark.of(BigDecimal.ZERO, new BigDecimal("100"));

        assertThat(r.available()).isFalse();
        assertThat(r.unavailableReason()).contains("0");
    }
}
