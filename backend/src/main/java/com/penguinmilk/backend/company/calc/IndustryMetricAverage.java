package com.penguinmilk.backend.company.calc;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.Collection;
import java.util.Objects;

/**
 * 업종 지표 평균 — 002 FR-020, {@code specs/002-stock-page/data-model.md §2-5}.
 *
 * <pre>
 * 대상 = 같은 (industry, market)에서 그 지표에 값이 있는 종목만   // ★ 결손 제외
 * industryCount = 그 종목 수
 * industryAvg   = 단순평균
 *
 * ocf_sign만 다르다:
 *   industryAvg = 양수 종목 수 / industryCount        // 0~1 비율
 *   화면 표기    = `업종 {round(avg*count)}/{count} +`
 * </pre>
 *
 * <h2>왜 DB 뷰를 쓰지 않는가</h2>
 *
 * 001 스키마에 {@code industry_metric_avg} 뷰가 있는데 두 가지가 §2-5와 다르다.
 *
 * <table>
 *   <tr><th></th><th>뷰</th><th>§2-5</th></tr>
 *   <tr><td>묶는 기준</td><td>{@code GROUP BY c.industry}</td><td><b>(industry, market)</b></td></tr>
 *   <tr><td>분모</td><td>없다</td><td><b>{@code industryCount}</b> — 화면 분수 표기의 분모</td></tr>
 * </table>
 *
 * 계약 {@code Metric.industryCount}가 <i>"그 지표의 업종 평균 집계에 실제로 든 종목 수"</i>를
 * 요구하므로 뷰만으로는 응답을 만들 수 없다. 시장 구분도 §2-5가 명시한 것이라 헌법 I을 따른다.
 *
 * <p>⚠️ <b>US3 스크리너 뱃지도 이 함수로 옮겼다.</b> 처음에는 뷰를 그대로 읽고
 * <i>"지표는 회사 펀더멘털이라 상장 시장으로 갈라도 의미가 없다"</i>는 주석을 달았는데,
 * 그건 §2-5를 조용히 어긴 것이었다(AGENTS.md — <i>"조용히 다르게 짜지 않는다"</i>).
 * 뱃지와 참고 지표가 <b>같은 업종 평균</b>을 보여야 한다는 점도 있다 — 카드에서 `업종 17.4`,
 * 상세에서 `업종 22.1`이면 사용자는 어느 쪽이 맞는지 알 수 없다.
 * 뷰는 남겨 두었다(007이 쓸 수 있고 002가 지울 파일이 아니다) — 정정 요청은
 * {@code contracts/README.md §2-7}에 적었다.
 *
 * <h2>왜 세 진입점인가</h2>
 *
 * 지표마다 "무엇을 평균에 넣는가"가 다르다. 한 함수에 {@code metric} 문자열을 넘기면
 * 그 안에 분기가 생기고, 지표가 늘 때 분기를 잊는다. 규칙을 이름으로 나눠 둔다.
 *
 * <ul>
 *   <li>{@link #of} — 대부분. 결손만 뺀다</li>
 *   <li>{@link #ofPositiveOnly} — PER. <b>적자도 뺀다</b>(음수가 평균을 끌어내려 업종이 싸 보인다)</li>
 *   <li>{@link #ofSign} — ocf_sign. <b>양수 비율</b>(부호의 산술평균은 없는 개념이다)</li>
 * </ul>
 */
public final class IndustryMetricAverage {

    /** 계약 {@code Metric.industryAvg}·{@code industryCount}와 1:1. */
    public record Stat(BigDecimal average, int count) {

        /** 집계에 든 종목이 없다 — 화면은 그 지표를 렌더하지 않는다(FR-023a). */
        static final Stat NONE = new Stat(null, 0);
    }

    /** 평균 소수 자리. 화면이 지표별로 다시 자른다(PER은 1자리, 비율은 %). */
    private static final int SCALE = 4;

    private IndustryMetricAverage() {
    }

    /**
     * 단순평균, <b>결손 제외</b>.
     *
     * @param values 같은 (업종, 시장) 종목들의 그 지표 값. {@code null}은 결손
     */
    public static Stat of(Collection<BigDecimal> values) {
        return mean(values, value -> true);
    }

    /**
     * PER 전용 — <b>결손과 적자(음수)를 함께 뺀다.</b>
     *
     * <p>001 DB 뷰도 {@code FILTER (WHERE per > 0)}으로 같은 일을 한다. 음수 PER을 평균에
     * 넣으면 업종 평균이 아래로 끌려가 <b>업종이 실제보다 싸 보이고</b>, 사용자는 자기 종목을
     * 그 잘못된 기준과 비교한다.
     *
     * <p>⚠️ <b>{@code 0}도 뺀다</b>(코드리뷰 2026-09-02). 처음엔 {@code >= 0}으로 두고
     * <i>"뷰와 같은 일을 한다"</i>고 적었는데 뷰는 {@code > 0}이라 <b>0에서 갈렸다</b> —
     * PER 0인 종목이 Java 평균에는 들고 뷰 평균에는 빠져 같은 업종의 평균과 분모가 두 값이
     * 됐다. 이름을 {@code ofPositiveOnly}로 지어 놓고 0을 넣은 것도 앞뒤가 안 맞았다.
     *
     * <p>⚠️ <b>적자 제외는 §2-5에 없는 규칙이다.</b> §2-5는 <i>"그 지표에 값이 있는 종목만"</i>
     * (= 결손 제외)까지만 정했다. 001 뷰가 그렇게 하고 있어 따랐지만 스펙에 근거가 없다 —
     * 정정 요청에 함께 적었다({@code contracts/README.md §2-7} 요청 ⑲).
     */
    public static Stat ofPositiveOnly(Collection<BigDecimal> values) {
        return mean(values, value -> value.signum() > 0);
    }

    /**
     * ocf_sign 전용 — <b>양수 종목 비율</b>(0~1).
     *
     * <p>값이 {@code -1} 또는 {@code 1}이라 산술평균을 내면 {@code 0.6} 같은 수가 나오는데
     * 그건 "평균 부호"라는 없는 개념이다. §2-5가 비율로 정했고 화면은
     * {@code round(avg × count)}로 분자를 되돌려 {@code 업종 4/5 +}를 만든다.
     */
    public static Stat ofSign(Collection<BigDecimal> values) {
        Objects.requireNonNull(values, "values");
        int count = 0;
        int positive = 0;
        for (BigDecimal value : values) {
            if (value == null) {
                continue;
            }
            count++;
            if (value.signum() > 0) {
                positive++;
            }
        }
        if (count == 0) {
            return Stat.NONE;
        }
        return new Stat(BigDecimal.valueOf(positive)
                .divide(BigDecimal.valueOf(count), SCALE, RoundingMode.HALF_UP), count);
    }

    private static Stat mean(Collection<BigDecimal> values, java.util.function.Predicate<BigDecimal> include) {
        Objects.requireNonNull(values, "values");
        BigDecimal sum = BigDecimal.ZERO;
        int count = 0;
        for (BigDecimal value : values) {
            if (value == null || !include.test(value)) {
                continue;
            }
            sum = sum.add(value);
            count++;
        }
        if (count == 0) {
            return Stat.NONE;
        }
        return new Stat(sum.divide(BigDecimal.valueOf(count), SCALE, RoundingMode.HALF_UP), count);
    }
}
