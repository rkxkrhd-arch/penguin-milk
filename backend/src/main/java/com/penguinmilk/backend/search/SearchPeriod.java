package com.penguinmilk.backend.search;

import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import java.time.LocalDate;
import java.util.Arrays;
import java.util.Map;
import java.util.function.UnaryOperator;
import java.util.stream.Collectors;

/**
 * 기간 필터 4종 — 006 FR-005, 계약 {@code search-matching.md} §7.
 *
 * <table>
 *   <tr><th>{@code period}</th><th>라벨</th><th>조건</th></tr>
 *   <tr><td>{@code all}(기본)</td><td>전체</td><td>조건 없음</td></tr>
 *   <tr><td>{@code 1w}</td><td>1주</td><td>{@code occurred_on >= 기준일 - 7일}</td></tr>
 *   <tr><td>{@code 1m}</td><td>1개월</td><td>{@code occurred_on >= 기준일 - 1개월}</td></tr>
 *   <tr><td>{@code 3m}</td><td>3개월</td><td>{@code occurred_on >= 기준일 - 3개월}</td></tr>
 * </table>
 *
 * <p><b>기준일은 평소에 오늘이고 과거 모의투자 세션에서는 그 주차의 종료일이다</b>(006 FR-017).
 * 이 enum이 고칠 것이 없었던 이유가 그것이다 — 애초에 "어떤 날짜를 받아 거꾸로 센다"는 함수라
 * 부르는 쪽이 넘기는 날짜만 달라지면 된다({@link #startFrom}).
 *
 * <p><b>{@code ScreenerSort}(002)와 같은 모양이다</b> — 파라미터 이름·검증·기본값·창 계산이 한
 * 상수에 붙어 있다. 그 클래스가 적어 둔 실패를 되풀이하지 않으려는 것이다: 어휘가 검증 {@code Set}과
 * {@code switch} 두 곳에 있으면, 계약에 기간을 하나 더하고 한쪽을 잊었을 때 <b>검증만 통과하고
 * 조용히 전체 기간으로 떨어진다.</b> 응답은 {@code period}를 에코하고 화면은 그 칩을 활성으로
 * 그리므로 아무도 모른다.
 *
 * <p>기간을 더하려면 enum 상수를 추가해야 하고, 추가하면 창 계산을 안 쓸 방법이 없다(추상 메서드).
 *
 * <h2>왜 {@code 3m}이 상한인가</h2>
 * 검색 범위 자체가 최근 3개월이다(FR-008 — 화면 하단에 상시 표시). {@code 3m}은 그 범위와 같아
 * 실질적으로 {@code all}과 같은 결과를 낸다. 그래도 계약에 있는 값이므로 조건을 건다 —
 * 007이 보관 기간을 늘리면 그때부터 둘이 갈린다.
 */
enum SearchPeriod {

    /** 조건 없음. 계약 {@code period} enum의 default. */
    ALL("all", anchor -> null),

    ONE_WEEK("1w", anchor -> anchor.minusDays(7)),

    ONE_MONTH("1m", anchor -> anchor.minusMonths(1)),

    THREE_MONTHS("3m", anchor -> anchor.minusMonths(3));

    /** 계약 {@code period} enum의 default. 이 값이 기본값의 유일한 출처다. */
    static final SearchPeriod DEFAULT = ALL;

    private static final Map<String, SearchPeriod> BY_PARAM = Arrays.stream(values())
            .collect(Collectors.toUnmodifiableMap(SearchPeriod::param, period -> period));

    private final String param;
    private final UnaryOperator<LocalDate> start;

    SearchPeriod(String param, UnaryOperator<LocalDate> start) {
        this.param = param;
        this.start = start;
    }

    /** 계약 쿼리 파라미터 값. enum 이름({@code ONE_WEEK})과 표기가 다르다. */
    String param() {
        return param;
    }

    /**
     * 파라미터 → 기간. {@code null}이면 {@link #DEFAULT}.
     *
     * <p><b>검증도 여기서 한다</b> — 알 수 없는 값은 400이고 조용히 기본값으로 떨어지지 않는다.
     * 필터가 무시된 목록은 사용자에게 "필터가 안 먹는다"가 아니라 "결과가 저렇다"로 보인다.
     */
    static SearchPeriod of(String param) {
        if (param == null) {
            return DEFAULT;
        }
        SearchPeriod period = BY_PARAM.get(param);
        if (period == null) {
            throw new CustomError(ErrorCode.VALIDATION, "지원하지 않는 period 값입니다",
                    Map.of("period", "allowed: " + String.join(", ", BY_PARAM.keySet())));
        }
        return period;
    }

    /**
     * 이 기간의 시작 날짜 — {@code occurred_on >= 여기}.
     *
     * @param anchor 기준일 — 평소에는 오늘, 세션 안에서는 그 주차의 종료일. <b>인자로 받는다</b> —
     *     {@code LocalDate.now()}를 안에서 부르면 창 계산을 DB도 시계도 없이 검증할 수 없고,
     *     과거 시점으로 옮길 방법도 사라진다. 존을 고정하는 책임은 부르는 쪽에 있다
     *     ({@code SearchController} — UTC 컨테이너에서 KST 00~09시에 하루가 밀린다)
     * @return {@code all}이면 {@code null} = 조건 없음
     */
    LocalDate startFrom(LocalDate anchor) {
        return start.apply(anchor);
    }
}
