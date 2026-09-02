package com.penguinmilk.backend.company.calc;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 업종 평균 등락률 — 002 FR-001, {@code data-model.md §2-4}.
 *
 * <p><b>시총 가중이 아니라 단순평균이다.</b> 업종당 종목이 3~5개뿐이라 가중의 의미가 없고,
 * {@code spec/plan.md §14}가 시총을 확정 상수로 두지 않는다. "정확하게" 시총 가중으로 바꾸려는
 * 순간이 오면 이 테스트가 막는다 — 근거가 스펙에 없다.
 */
class IndustryChangeAverageTest {

    private static BigDecimal pct(String v) {
        return new BigDecimal(v);
    }

    @Test
    @DisplayName("단순평균이다 — 시총 가중이 아니다")
    void simpleMean() {
        // (1.0 + 2.0 + 3.0) / 3 = 2.00
        assertThat(IndustryChangeAverage.of(List.of(pct("1.0"), pct("2.0"), pct("3.0"))))
                .isEqualByComparingTo("2.00");
    }

    @Test
    @DisplayName("소수 2자리로 사사오입한다 — 요약 줄이 `업종 평균 +1.8%`다")
    void roundsToTwoScale() {
        // (1.0 + 1.0 + 2.0) / 3 = 1.3333… → 1.33
        assertThat(IndustryChangeAverage.of(List.of(pct("1.0"), pct("1.0"), pct("2.0"))))
                .isEqualByComparingTo("1.33");
        assertThat(IndustryChangeAverage.of(List.of(pct("1.0"), pct("1.0"), pct("1.0"))).scale())
                .isEqualTo(2);
    }

    @Test
    @DisplayName("음수가 섞여도 평균이다 — 절댓값을 쓰지 않는다")
    void handlesNegatives() {
        // (-2.0 + 4.0) / 2 = 1.00
        assertThat(IndustryChangeAverage.of(List.of(pct("-2.0"), pct("4.0"))))
                .isEqualByComparingTo("1.00");
    }

    /**
     * <b>빈 목록에 0을 주지 않는다.</b> 종목이 없는 (업종, 시장) 조합에서 {@code 0.00%}는
     * "평균이 0이다"라는 거짓이다 — 002 FR-023이 <i>"0이나 `-`로 표시하지 않는다"</i>를 요구한다.
     * 화면은 {@code null}을 받아 요약 줄의 평균 부분을 빼야 한다.
     */
    @Test
    @DisplayName("종목이 없으면 null — 0%가 아니다")
    void emptyIsNullNotZero() {
        assertThat(IndustryChangeAverage.of(List.of())).isNull();
    }

    @Test
    @DisplayName("한 종목이면 그 값이 평균이다")
    void singleCompany() {
        assertThat(IndustryChangeAverage.of(List.of(pct("2.40")))).isEqualByComparingTo("2.40");
    }
}
