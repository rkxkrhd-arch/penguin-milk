package com.penguinmilk.backend.company.calc;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.util.Arrays;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;

/**
 * 업종 지표 평균 — 002 FR-020, {@code specs/002-stock-page/data-model.md §2-5}.
 *
 * <p><b>여기서 지키는 것은 분모다.</b> 결손 종목을 분모에 넣으면 평균이 0쪽으로 끌려간다 —
 * PER 자료가 5종목 중 3종목에만 있는데 5로 나누면 업종이 실제보다 싸 보이고, 사용자는 그
 * 평균과 자기 종목을 비교한다.
 *
 * <p>{@code industryCount}가 0이면 평균이 없고, 그러면 <b>화면은 그 지표를 렌더하지
 * 않는다</b>(FR-023a). 값이 있어도 비교 기준이 없으면 3급 숫자를 홀로 두지 않는 것이 헌법 II다.
 */
class IndustryMetricAverageTest {

    private static BigDecimal num(String v) {
        return v == null ? null : new BigDecimal(v);
    }

    /** 값 목록 하나로 평균을 낸다. {@code null}은 결손이다. */
    private static IndustryMetricAverage.Stat of(String... values) {
        List<BigDecimal> list = Arrays.stream(values).map(IndustryMetricAverageTest::num).toList();
        return IndustryMetricAverage.of(list);
    }

    @Nested
    @DisplayName("일반 지표 — 단순평균")
    class Ordinary {

        @Test
        @DisplayName("★ 결손 종목을 분모에서 제외한다")
        void excludesMissingFromDenominator() {
            // 값이 있는 것은 셋(10·20·30) → 60/3 = 20. 5로 나누면 12가 된다.
            IndustryMetricAverage.Stat stat = of("10", null, "20", null, "30");

            assertThat(stat.count()).isEqualTo(3);
            assertThat(stat.average()).isEqualByComparingTo("20.0000");
        }

        @Test
        @DisplayName("전부 결손이면 count 0 · average null — 화면이 그 지표를 감춘다")
        void allMissing() {
            IndustryMetricAverage.Stat stat = of(null, null);

            assertThat(stat.count()).isZero();
            assertThat(stat.average()).isNull();
        }

        @Test
        @DisplayName("빈 업종도 count 0이다 — 0으로 나누지 않는다")
        void emptyIndustry() {
            assertThat(of().count()).isZero();
            assertThat(of().average()).isNull();
        }

        @Test
        @DisplayName("음수도 평균에 든다 — 매출 역성장은 결손이 아니다")
        void negativesCount() {
            // (-0.20 + 0.40) / 2 = 0.10
            assertThat(of("-0.20", "0.40").average()).isEqualByComparingTo("0.1000");
        }

        @Test
        @DisplayName("한 종목이면 그 값이 평균이다")
        void single() {
            IndustryMetricAverage.Stat stat = of("22.1");
            assertThat(stat.count()).isEqualTo(1);
            assertThat(stat.average()).isEqualByComparingTo("22.1000");
        }
    }

    @Nested
    @DisplayName("ocf_sign — 부호 지표라 평균이 다르다")
    class OcfSign {

        /**
         * ★ 영업현금흐름은 <b>부호</b>다(-1 또는 1). 산술평균을 내면 `0.2` 같은 값이 나오는데
         * 그건 "평균 부호"라는 없는 개념이다. §2-5가 <b>양수 종목 비율</b>로 정했다 —
         * 화면 표기 {@code 업종 4/5 +}의 분자·분모가 그것이다.
         */
        @Test
        @DisplayName("★ 양수 비율이다 — 산술평균이 아니다")
        void positiveRatioNotArithmeticMean() {
            // +1, +1, +1, +1, -1 → 양수 4/5 = 0.8. 산술평균은 (4-1)/5 = 0.6이다.
            IndustryMetricAverage.Stat stat =
                    IndustryMetricAverage.ofSign(List.of(num("1"), num("1"), num("1"), num("1"), num("-1")));

            assertThat(stat.count()).isEqualTo(5);
            assertThat(stat.average()).isEqualByComparingTo("0.8000");
        }

        @Test
        @DisplayName("결손은 분모에서 빠진다 — 화면 분수의 분모가 자료 있는 종목 수다")
        void excludesMissing() {
            IndustryMetricAverage.Stat stat =
                    IndustryMetricAverage.ofSign(Arrays.asList(num("1"), null, num("-1")));

            assertThat(stat.count()).isEqualTo(2);
            assertThat(stat.average()).isEqualByComparingTo("0.5000");
        }

        @Test
        @DisplayName("전부 양수면 1, 전부 음수면 0")
        void extremes() {
            assertThat(IndustryMetricAverage.ofSign(List.of(num("1"), num("1"))).average())
                    .isEqualByComparingTo("1.0000");
            assertThat(IndustryMetricAverage.ofSign(List.of(num("-1"), num("-1"))).average())
                    .isEqualByComparingTo("0.0000");
        }

        /**
         * 화면은 {@code round(avg * count)}로 분자를 만든다(§2-5). 그 계산이 성립하려면
         * 비율 × 분모가 정수로 돌아와야 한다.
         */
        @Test
        @DisplayName("avg × count가 양수 종목 수로 되돌아간다 — `업종 4/5 +` 표기의 근거")
        void numeratorRoundTrips() {
            IndustryMetricAverage.Stat stat =
                    IndustryMetricAverage.ofSign(List.of(num("1"), num("1"), num("1"), num("-1")));

            assertThat(stat.average().multiply(BigDecimal.valueOf(stat.count())).setScale(0,
                    java.math.RoundingMode.HALF_UP)).isEqualByComparingTo("3");
        }
    }

    /**
     * ★ PER 평균에서 <b>적자(음수)를 뺀다.</b> 001 DB 뷰가
     * {@code AVG(per) FILTER (WHERE per > 0)}로 같은 일을 하고, 그 이유는 음수 PER이 평균을
     * 아래로 끌어당겨 <b>업종이 실제보다 싸 보이게</b> 만들기 때문이다. 그러면 사용자가
     * 자기 종목을 잘못된 기준과 비교한다.
     */
    @Nested
    @DisplayName("per — 적자는 평균에서 뺀다")
    class Per {

        @Test
        @DisplayName("★ 음수 PER은 분모에서도 빠진다")
        void excludesNegative() {
            // 10·20만 남아 15.0. 음수를 넣으면 (10+20-5)/3 = 8.33으로 끌려간다.
            IndustryMetricAverage.Stat stat =
                    IndustryMetricAverage.ofPositiveOnly(List.of(num("10"), num("20"), num("-5")));

            assertThat(stat.count()).isEqualTo(2);
            assertThat(stat.average()).isEqualByComparingTo("15.0000");
        }

        /**
         * ★ <b>0도 뺀다</b> — 001 뷰가 {@code FILTER (WHERE per > 0)}이다.
         * 처음엔 {@code >= 0}으로 두고 "뷰와 같은 일을 한다"고 적었는데 <b>0에서 갈렸다</b>:
         * PER 0인 종목이 Java 평균에는 들고 뷰 평균에는 빠져 같은 업종의 평균과 분모가
         * 두 값이 됐다(코드리뷰 2026-09-02).
         */
        @Test
        @DisplayName("★ 0도 분모에서 빠진다 — 뷰의 `per > 0`과 같다")
        void zeroExcluded() {
            IndustryMetricAverage.Stat stat =
                    IndustryMetricAverage.ofPositiveOnly(List.of(num("0"), num("10")));
            assertThat(stat.count()).isEqualTo(1);
            assertThat(stat.average()).isEqualByComparingTo("10.0000");
        }

        @Test
        @DisplayName("전부 적자면 count 0 — 화면이 PER을 감춘다")
        void allNegative() {
            IndustryMetricAverage.Stat stat =
                    IndustryMetricAverage.ofPositiveOnly(List.of(num("-1"), num("-5")));

            assertThat(stat.count()).isZero();
            assertThat(stat.average()).isNull();
        }
    }
}
