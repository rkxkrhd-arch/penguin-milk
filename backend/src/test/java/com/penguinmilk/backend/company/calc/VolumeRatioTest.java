package com.penguinmilk.backend.company.calc;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 거래량 배수 — 002 FR-013·FR-011, specs/002-stock-page/data-model.md §2-2.
 *
 * <p>US1(차트 급증 강조) · US2(겹침 캡션 판정) · US3(카드 배수)가 전부 이 함수를 쓴다.
 * 여기가 틀리면 세 곳이 조용히 같이 틀린다. 먼저 실패(헌법 IX).
 *
 * <p>정의: {@code volumeAvg20[i] = mean(volume[i-20 .. i-1])} — <b>자기 제외</b>.
 * FR-013이 "직전 20거래일 평균"이라고 못박았고, 급증일이 자기 기준선을 희석하면 안 되기 때문이다.
 * {@code MovingAverage}(자기 포함)와 다르다.
 */
class VolumeRatioTest {

    /** 편의 — 같은 거래량이 n일 이어진 배열. */
    private static long[] flat(int n, long v) {
        long[] a = new long[n];
        java.util.Arrays.fill(a, v);
        return a;
    }

    private static long[] concat(long[] head, long... tail) {
        long[] a = java.util.Arrays.copyOf(head, head.length + tail.length);
        System.arraycopy(tail, 0, a, head.length, tail.length);
        return a;
    }

    @Test
    @DisplayName("선행 20거래일이 없으면 세 값 모두 null — 20일치만 있어도 전부 null")
    void noPrecedingWindow_allNull() {
        List<VolumeRatio.Stat> stats = VolumeRatio.compute(flat(20, 100));

        assertThat(stats).hasSize(20);
        assertThat(stats).allSatisfy(s -> {
            assertThat(s.avg20()).isNull();
            assertThat(s.ratio()).isNull();
            assertThat(s.spike()).isFalse();
        });
    }

    @Test
    @DisplayName("21번째 거래일부터 값이 나온다 — 앞 20개는 여전히 null")
    void firstValueAppearsOnDay21() {
        List<VolumeRatio.Stat> stats = VolumeRatio.compute(concat(flat(20, 100), 150));

        assertThat(stats).hasSize(21);
        assertThat(stats.subList(0, 20)).allSatisfy(s -> assertThat(s.ratio()).isNull());

        VolumeRatio.Stat day21 = stats.get(20);
        assertThat(day21.avg20()).isEqualTo(100.0);
        assertThat(day21.ratio()).isEqualTo(1.5);
        assertThat(day21.spike()).isFalse();
    }

    @Test
    @DisplayName("★ 자기를 제외한다 — 급증일이 자기 기준선을 희석하면 안 된다")
    void excludesSelfFromBaseline() {
        // 100이 20일 이어지다가 21일째 200.
        //   자기 제외(정의):  avg = 100      -> ratio 2.00 -> 급증 O
        //   자기 포함(오답):  avg = 105      -> ratio 1.90 -> 급증 X
        List<VolumeRatio.Stat> stats = VolumeRatio.compute(concat(flat(20, 100), 200));

        VolumeRatio.Stat day21 = stats.get(20);
        assertThat(day21.avg20()).isEqualTo(100.0);
        assertThat(day21.ratio()).isEqualTo(2.0);
        assertThat(day21.spike()).isTrue();
    }

    @Test
    @DisplayName("급증 경계 — 정확히 2배는 급증, 그 아래는 아니다")
    void spikeThresholdIsInclusive() {
        assertThat(VolumeRatio.compute(concat(flat(20, 100), 200)).get(20).spike()).isTrue();
        assertThat(VolumeRatio.compute(concat(flat(20, 100), 199)).get(20).spike()).isFalse();
        assertThat(VolumeRatio.compute(concat(flat(20, 100), 1000)).get(20).spike()).isTrue();
    }

    @Test
    @DisplayName("창이 굴러간다 — 각 날의 기준선은 그 날 직전 20일이다")
    void windowSlides() {
        // 앞 20일 100, 21일 200, 22일 100.
        // 22일의 기준선 = [1..20]일 = 100 x 19 + 200 = 2100 / 20 = 105
        List<VolumeRatio.Stat> stats = VolumeRatio.compute(concat(flat(20, 100), 200, 100));

        assertThat(stats.get(21).avg20()).isEqualTo(105.0);
        assertThat(stats.get(21).ratio()).isEqualTo(100.0 / 105.0);
        assertThat(stats.get(21).spike()).isFalse();
    }

    @Test
    @DisplayName("직전 20일 거래량이 전부 0이면 배수를 낼 수 없다 — 0으로 나누지 않고 null")
    void zeroBaseline_ratioIsNull() {
        List<VolumeRatio.Stat> stats = VolumeRatio.compute(concat(flat(20, 0), 500));

        VolumeRatio.Stat day21 = stats.get(20);
        assertThat(day21.avg20()).isEqualTo(0.0);
        assertThat(day21.ratio()).isNull();
        assertThat(day21.spike()).isFalse();
    }

    @Test
    @DisplayName("빈 입력은 빈 결과 — 예외를 던지지 않는다")
    void emptyInput() {
        assertThat(VolumeRatio.compute(new long[0])).isEmpty();
    }
}
