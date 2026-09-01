package com.penguinmilk.backend.company.calc;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 가격 이동평균 — 002 FR-010 (ST-13), {@code specs/002-stock-page/data-model.md §2-1}.
 *
 * <p><b>자기를 포함한다.</b> {@code ma20[i] = mean(close[i-19 .. i])} — 거래량 기준선
 * ({@link VolumeRatio}, 자기 제외)과 반대다. 이동평균은 "오늘까지의 평균 가격"이라
 * 오늘이 들어가야 하고, 거래량 기준선은 "평소 대비 오늘"이라 오늘이 빠져야 한다.
 * 둘을 헷갈리면 선이 하루씩 밀리거나 급증 판정이 무뎌진다. 먼저 실패(헌법 IX).
 */
class MovingAverageTest {

    private static BigDecimal[] flat(int n, long v) {
        BigDecimal[] a = new BigDecimal[n];
        java.util.Arrays.fill(a, BigDecimal.valueOf(v));
        return a;
    }

    /** 1, 2, 3, ... n */
    private static BigDecimal[] ramp(int n) {
        BigDecimal[] a = new BigDecimal[n];
        for (int i = 0; i < n; i++) {
            a[i] = BigDecimal.valueOf(i + 1L);
        }
        return a;
    }

    @Test
    @DisplayName("선행이 모자라면 null — 20일치만 있으면 앞 19개가 null이고 마지막만 값")
    void shortWindowIsNull() {
        List<Double> ma = MovingAverage.compute(flat(20, 100), 20);

        assertThat(ma).hasSize(20);
        assertThat(ma.subList(0, 19)).allSatisfy(v -> assertThat(v).isNull());
        assertThat(ma.get(19)).isEqualTo(100.0);
    }

    @Test
    @DisplayName("★ 자기를 포함한다 — 20일 이동평균의 첫 값은 20번째 봉에서 나온다")
    void includesSelf() {
        // 1..20의 평균은 10.5. 자기를 제외했다면 1..19의 평균 10.0이 되고,
        // 첫 값도 21번째 봉으로 밀린다.
        List<Double> ma = MovingAverage.compute(ramp(20), 20);

        assertThat(ma.get(19)).isEqualTo(10.5);
    }

    @Test
    @DisplayName("★ 거래량 기준선과 정의가 반대다 — 같은 데이터에서 값이 갈린다")
    void differsFromVolumeBaseline() {
        // 100이 20일 이어지다 21일째 200.
        //   이동평균(자기 포함):  (100 x 19 + 200) / 20 = 105
        //   거래량 기준선(자기 제외): 100
        BigDecimal[] closes = flat(21, 100);
        closes[20] = BigDecimal.valueOf(200);
        long[] volumes = new long[21];
        java.util.Arrays.fill(volumes, 100);
        volumes[20] = 200;

        Double ma = MovingAverage.compute(closes, 20).get(20);
        Double baseline = VolumeRatio.compute(volumes).get(20).avg20();

        assertThat(ma).isEqualTo(105.0);
        assertThat(baseline).isEqualTo(100.0);
    }

    @Test
    @DisplayName("창이 굴러간다 — 각 봉의 평균은 그 봉까지의 최근 20개")
    void windowSlides() {
        List<Double> ma = MovingAverage.compute(ramp(22), 20);

        assertThat(ma.get(19)).isEqualTo(10.5);  // 1..20
        assertThat(ma.get(20)).isEqualTo(11.5);  // 2..21
        assertThat(ma.get(21)).isEqualTo(12.5);  // 3..22
    }

    @Test
    @DisplayName("60일선은 상장 60거래일 미만이면 전 구간 null — 선을 그리지 않는다(FR-010)")
    void longWindowAllNullWhenTooShort() {
        List<Double> ma60 = MovingAverage.compute(flat(59, 100), 60);

        assertThat(ma60).hasSize(59);
        assertThat(ma60).allSatisfy(v -> assertThat(v).isNull());
    }

    @Test
    @DisplayName("빈 입력은 빈 결과")
    void emptyInput() {
        assertThat(MovingAverage.compute(new BigDecimal[0], 20)).isEmpty();
    }
}
