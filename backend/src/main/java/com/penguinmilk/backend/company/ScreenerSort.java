package com.penguinmilk.backend.company;

import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import java.math.BigDecimal;
import java.util.Arrays;
import java.util.Comparator;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * 스크리너 정렬 4종 — 002 FR-003, {@code specs/002-stock-page/data-model.md §3}.
 *
 * <table>
 *   <tr><th>{@code sort}</th><th>라벨</th><th>정렬</th><th>결손</th></tr>
 *   <tr><td>{@code change}(기본)</td><td>많이 오른 순</td><td>{@code changePct} 내림</td><td>—</td></tr>
 *   <tr><td>{@code volume}</td><td>평소보다 많이 거래된 순</td><td>{@code volumeRatio} 내림</td><td>null 뒤</td></tr>
 *   <tr><td>{@code per}</td><td>이익 대비 싼 순</td><td>PER 오름</td><td><b>없거나 음수 뒤</b></td></tr>
 *   <tr><td>{@code revenueYoy}</td><td>잘 크고 있는 순</td><td>매출 YoY 내림</td><td>null 뒤</td></tr>
 * </table>
 *
 * <h2>왜 enum인가 (코드리뷰 2026-09-02)</h2>
 *
 * 처음에는 정렬 어휘가 <b>세 곳</b>에 있었다 — {@code ScreenerService}의 검증 {@code Set},
 * 이 클래스의 {@code switch}, 그리고 프론트의 배열. {@code switch}에 {@code default ->}가 있어
 * <b>계약에 정렬을 하나 더하고 여기를 잊으면 조용히 통과했다</b>: 응답은
 * {@code sort: "marketCap"}을 에코하고, 화면은 그 칩을 활성으로 그리고, 목록은 등락률 순으로
 * 나온다. 검증만 통과하니 아무도 모른다.
 *
 * <p>이제 <b>파라미터 이름 · 검증 · 비교자 · 뱃지 여부</b>가 한 상수에 붙어 있다. 정렬을 더하려면
 * enum 상수를 추가해야 하고, 상수를 추가하면 비교자를 안 쓸 방법이 없다(추상 메서드).
 *
 * <h2>결손을 0으로 바꾸지 않는다</h2>
 *
 * <p>{@code null}을 0으로 치환해 정렬하면 자료가 없는 종목이 <b>`이익 대비 싼 순` 1위</b>가 된다.
 * 사용자는 그걸 "가장 싼 종목"으로 읽는다 — 값이 없다는 것과 값이 낮다는 것은 다르다.
 *
 * <p>PER은 하나 더 있다. <b>음수(적자)도 뒤로 보낸다.</b> 오름차순에 그냥 넣으면 적자 기업이
 * 맨 앞에 서고, FR-003이 <i>"없거나 적자는 뒤"</i>로 못박은 이유가 그것이다.
 * PER {@code 0}은 적자가 아니므로 양수 구간에 남는다.
 *
 * <h2>per·revenueYoy 값은 {@code badge}에서 읽는다</h2>
 *
 * 그 두 정렬에서만 {@code badge}가 붙고(FR-005) 그 {@code value}가 곧 정렬 키다.
 * 카드에 PER 필드를 따로 두지 않는다 — <b>카드에 재무 지표를 넣지 않는다</b>는 FR-004를
 * 데이터 모양으로 지키는 것이다. 필드가 있으면 언젠가 화면에 그려진다.
 *
 * <h2>동점은 종목코드 순</h2>
 *
 * 안 정하면 새로고침마다 순서가 바뀐다 — 사용자에게는 목록이 흔들리는 것으로 보인다.
 */
enum ScreenerSort {

    /** 많이 오른 순 — 계약 {@code sort} enum의 default. */
    CHANGE("change", false) {
        @Override
        Comparator<ScreenerService.CompanyCard> primary() {
            return Comparator.comparing(ScreenerService.CompanyCard::changePct).reversed();
        }
    },

    /** 평소보다 많이 거래된 순. 거래일 부족(= null)은 뒤. */
    VOLUME("volume", false) {
        @Override
        Comparator<ScreenerService.CompanyCard> primary() {
            return descendingNullsLast(ScreenerService.CompanyCard::volumeRatio);
        }
    },

    /** 이익 대비 싼 순. <b>없거나 적자는 뒤.</b> */
    PER("per", true) {
        @Override
        Comparator<ScreenerService.CompanyCard> primary() {
            // 등급을 먼저 나눈다(있는 양수 = 0, 없거나 음수 = 1). 음수를 큰 수로 치환하면
            // 적자끼리의 순서가 값과 반대가 된다.
            Comparator<ScreenerService.CompanyCard> byTier = Comparator.comparingInt(card -> {
                BigDecimal value = badgeValue(card);
                return value == null || value.signum() < 0 ? 1 : 0;
            });
            // 뒤 등급은 값으로 정렬하지 않는다 — 동점이 되어 코드 순으로 떨어진다.
            return byTier.thenComparing(card -> {
                BigDecimal value = badgeValue(card);
                return value == null || value.signum() < 0 ? BigDecimal.ZERO : value;
            });
        }
    },

    /** 잘 크고 있는 순. 매출 감소(음수)는 별도 등급이 아니라 그냥 낮은 성장이다. */
    REVENUE_YOY("revenueYoy", true) {
        @Override
        Comparator<ScreenerService.CompanyCard> primary() {
            return descendingNullsLast(ScreenerSort::badgeValue);
        }
    };

    /** 계약 {@code sort} enum의 default. 이 값이 기본값의 유일한 출처다. */
    static final ScreenerSort DEFAULT = CHANGE;

    private static final Map<String, ScreenerSort> BY_PARAM = Arrays.stream(values())
            .collect(Collectors.toUnmodifiableMap(ScreenerSort::param, sort -> sort));

    private final String param;
    private final boolean badge;

    ScreenerSort(String param, boolean badge) {
        this.param = param;
        this.badge = badge;
    }

    /** 계약 쿼리 파라미터 값. enum 이름({@code REVENUE_YOY})과 표기가 다르다. */
    String param() {
        return param;
    }

    /**
     * 이 정렬에서 카드에 뱃지가 붙는가 (FR-005).
     *
     * <p>여기 있는 이유: 뱃지가 없는 정렬에서는 서비스가 <b>재무·업종평균 조회를 아예 건너뛴다.</b>
     * 조건을 서비스에 문자열로 다시 쓰면({@code !"per".equals(...)}) 정렬을 더할 때 그쪽만 낡는다.
     */
    boolean hasBadge() {
        return badge;
    }

    /**
     * 파라미터 → 정렬. {@code null}이면 {@link #DEFAULT}.
     *
     * <p><b>검증도 여기서 한다</b> — 알 수 없는 값은 400이고 조용히 기본값으로 떨어지지 않는다.
     * 예전에는 서비스의 {@code Set}이 검증하고 {@code switch}의 {@code default}가 기본값을 만들어
     * 둘이 갈릴 수 있었다.
     */
    static ScreenerSort of(String param) {
        if (param == null) {
            return DEFAULT;
        }
        ScreenerSort sort = BY_PARAM.get(param);
        if (sort == null) {
            throw new CustomError(ErrorCode.VALIDATION, "지원하지 않는 sort 값입니다",
                    Map.of("sort", "allowed: " + String.join(", ", BY_PARAM.keySet())));
        }
        return sort;
    }

    /** 동점 시 종목코드 순까지 포함한 최종 비교자. */
    Comparator<ScreenerService.CompanyCard> comparator() {
        return primary().thenComparing(card -> card.company().code());
    }

    abstract Comparator<ScreenerService.CompanyCard> primary();

    /**
     * 내림차순이면서 <b>{@code null}은 맨 뒤</b>.
     *
     * <p>예전에는 {@code nullsLast}라는 이름으로 실제로는 <i>nullsFirst</i> 비교자를 만들어 두고
     * 호출부가 {@code .reversed()}를 붙여 결과만 맞췄다(코드리뷰 2026-09-02). 이름과 동작이
     * 어긋나 있어 <b>오름차순으로 쓰는 순간 결손이 1위</b>가 됐다 — 이 클래스가 막겠다고
     * 선언한 바로 그 실패다. 그래서 "내림차순 + null 뒤"를 한 덩어리로 묶어 이름에 담았다.
     */
    private static Comparator<ScreenerService.CompanyCard> descendingNullsLast(
            Function<ScreenerService.CompanyCard, BigDecimal> key) {
        return Comparator.comparing(key, Comparator.nullsLast(Comparator.reverseOrder()));
    }

    private static BigDecimal badgeValue(ScreenerService.CompanyCard card) {
        return card.badge() == null ? null : card.badge().value();
    }
}
