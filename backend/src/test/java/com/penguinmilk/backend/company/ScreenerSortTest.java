package com.penguinmilk.backend.company;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.penguinmilk.backend.common.error.CustomError;
import java.math.BigDecimal;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;

/**
 * 정렬 4종 — 002 FR-003, {@code specs/002-stock-page/data-model.md §3}.
 *
 * <p><b>여기서 지키는 것은 "결손을 어디에 두는가"다.</b> 자료가 없는 종목이 앞으로 오면
 * 사용자는 그것을 <i>가장 싼 종목</i>·<i>가장 빠르게 크는 종목</i>으로 읽는다.
 * {@code null}을 0으로 바꿔 정렬하면 정확히 그렇게 된다 — PER이 없는 종목이 `이익 대비 싼 순`
 * 1위가 된다.
 *
 * <p>PER은 하나 더 있다: <b>음수(적자)도 뒤로 간다.</b> 오름차순에 그냥 넣으면 적자 기업이
 * 맨 앞에 서고, 그건 "가장 싸다"가 아니라 "이익이 없다"다.
 */
class ScreenerSortTest {

    /** 정렬만 보는 최소 카드. `badge.value`가 per·revenueYoy의 값 자리다(FR-005). */
    private static ScreenerService.CompanyCard card(String code, String changePct, String volumeRatio,
            String badgeValue) {
        ScreenerService.Badge badge = badgeValue == null ? null
                : new ScreenerService.Badge("per", new BigDecimal(badgeValue), null);
        return new ScreenerService.CompanyCard(
                new CompanyService.CompanyRef(1L, "KR", code, code, "semiconductor", "KRW"),
                BigDecimal.ONE, 1L, new BigDecimal(changePct),
                volumeRatio == null ? null : new BigDecimal(volumeRatio), 0, badge);
    }

    /** `badge`가 없는 카드 — change·volume 정렬에서는 뱃지가 null이다. */
    private static ScreenerService.CompanyCard plain(String code, String changePct, String volumeRatio) {
        return card(code, changePct, volumeRatio, null);
    }

    private static List<String> codesAfterSort(String sort, List<ScreenerService.CompanyCard> cards) {
        return cards.stream().sorted(ScreenerSort.of(sort).comparator())
                .map(c -> c.company().code()).toList();
    }

    @Nested
    @DisplayName("change — 많이 오른 순")
    class Change {

        @Test
        @DisplayName("등락률 내림차순")
        void descending() {
            assertThat(codesAfterSort("change", List.of(
                    plain("A", "1.0", null), plain("B", "3.0", null), plain("C", "-2.0", null))))
                    .containsExactly("B", "A", "C");
        }

        @Test
        @DisplayName("같은 등락률이면 종목코드 순 — 새로고침마다 순서가 바뀌지 않는다")
        void deterministicTiebreak() {
            assertThat(codesAfterSort("change", List.of(
                    plain("C", "1.0", null), plain("A", "1.0", null), plain("B", "1.0", null))))
                    .containsExactly("A", "B", "C");
        }
    }

    @Nested
    @DisplayName("volume — 평소보다 많이 거래된 순")
    class Volume {

        @Test
        @DisplayName("거래량 배수 내림차순")
        void descending() {
            assertThat(codesAfterSort("volume", List.of(
                    plain("A", "0", "1.1"), plain("B", "0", "3.2"), plain("C", "0", "0.5"))))
                    .containsExactly("B", "A", "C");
        }

        /**
         * ★ 거래일 20일 미만이면 {@code volumeRatio}가 {@code null}이다(신규 상장).
         * 0으로 바꿔 정렬해도 맨 뒤로 가지만, <b>0과 null은 다르다</b> — 배수가 실제로 0인 종목
         * (거래 정지)보다도 뒤여야 한다. 모르는 값이 아는 값보다 앞에 설 수는 없다.
         */
        @Test
        @DisplayName("★ null은 맨 뒤 — 실제로 0인 종목보다도 뒤다")
        void nullsLast() {
            assertThat(codesAfterSort("volume", List.of(
                    plain("A", "0", null), plain("B", "0", "0"), plain("C", "0", "1.0"))))
                    .containsExactly("C", "B", "A");
        }
    }

    @Nested
    @DisplayName("per — 이익 대비 싼 순")
    class Per {

        @Test
        @DisplayName("PER 오름차순 — 낮을수록 앞")
        void ascending() {
            assertThat(codesAfterSort("per", List.of(
                    card("A", "0", null, "22.1"), card("B", "0", null, "8.4"),
                    card("C", "0", null, "15.0"))))
                    .containsExactly("B", "C", "A");
        }

        /**
         * ★ <b>음수 PER(적자)은 뒤로.</b> 오름차순에 그냥 넣으면 적자 기업이 "가장 싼 종목"
         * 1위가 된다 — FR-003이 <i>"없거나 적자는 뒤"</i>로 못박은 이유다.
         */
        @Test
        @DisplayName("★ 적자(음수)는 뒤로 — 오름차순 1위가 되지 않는다")
        void negativeLast() {
            assertThat(codesAfterSort("per", List.of(
                    card("A", "0", null, "-5.0"), card("B", "0", null, "22.1"),
                    card("C", "0", null, "8.4"))))
                    .containsExactly("C", "B", "A");
        }

        @Test
        @DisplayName("★ 자료 없음(null)도 뒤로")
        void nullLast() {
            assertThat(codesAfterSort("per", List.of(
                    card("A", "0", null, null), card("B", "0", null, "22.1"))))
                    .containsExactly("B", "A");
        }

        /** 적자와 자료 없음이 함께 있으면 둘 다 뒤이고, 그 안에서는 코드 순이다. */
        @Test
        @DisplayName("적자와 자료 없음은 같은 등급 — 그 안에서 코드 순")
        void negativeAndNullShareTail() {
            assertThat(codesAfterSort("per", List.of(
                    card("Z", "0", null, "-1.0"), card("A", "0", null, null),
                    card("M", "0", null, "10.0"))))
                    .containsExactly("M", "A", "Z");
        }

        @Test
        @DisplayName("PER 0은 적자가 아니다 — 양수 구간에 남는다")
        void zeroIsNotLoss() {
            // 0은 음수가 아니므로 뒤로 보내지 않는다. 가장 낮은 값이라 맨 앞이다.
            assertThat(codesAfterSort("per", List.of(
                    card("A", "0", null, "5.0"), card("B", "0", null, "0"))))
                    .containsExactly("B", "A");
        }
    }

    @Nested
    @DisplayName("revenueYoy — 잘 크고 있는 순")
    class RevenueYoy {

        @Test
        @DisplayName("매출 YoY 내림차순 — 음수는 그대로 낮은 값이다")
        void descending() {
            // 매출 감소(음수)는 적자와 달라 별도 등급이 아니다 — 그냥 낮은 성장이다.
            assertThat(codesAfterSort("revenueYoy", List.of(
                    card("A", "0", null, "0.09"), card("B", "0", null, "0.22"),
                    card("C", "0", null, "-0.05"))))
                    .containsExactly("B", "A", "C");
        }

        @Test
        @DisplayName("★ null은 뒤 — 음수 성장보다도 뒤다")
        void nullLast() {
            assertThat(codesAfterSort("revenueYoy", List.of(
                    card("A", "0", null, null), card("B", "0", null, "-0.05"))))
                    .containsExactly("B", "A");
        }
    }

    @Test
    @DisplayName("sort를 생략하면 기본은 change다 — 계약의 default")
    void defaultsToChange() {
        assertThat(codesAfterSort(null, List.of(
                plain("A", "1.0", null), plain("B", "3.0", null))))
                .containsExactly("B", "A");
    }

    /**
     * ★ <b>정렬 어휘가 한 곳에만 있다</b>(코드리뷰 2026-09-02).
     *
     * <p>예전에는 검증 {@code Set} · {@code switch} · 프론트 배열 셋이 따로 있었고
     * {@code switch}에 {@code default ->}가 있어 <b>계약에 정렬을 더하고 여기를 잊으면
     * 조용히 등락률 순으로 나왔다.</b> 이제 상수를 추가하지 않으면 파라미터가 통과하지 않고,
     * 상수를 추가하면 추상 메서드 때문에 비교자를 안 쓸 수 없다.
     */
    @Test
    @DisplayName("★ 계약 sort enum 네 값이 전부 비교자를 갖는다")
    void everyContractSortHasComparator() {
        for (String param : List.of("change", "volume", "per", "revenueYoy")) {
            assertThat(ScreenerSort.of(param).comparator()).isNotNull();
        }
        assertThat(ScreenerSort.values()).hasSize(4);
    }

    @Test
    @DisplayName("★ 모르는 정렬은 400이다 — 조용히 기본값으로 떨어지지 않는다")
    void unknownSortThrows() {
        assertThatThrownBy(() -> ScreenerSort.of("marketCap"))
                .isInstanceOf(CustomError.class)
                .hasMessageContaining("sort");
    }

    /**
     * ★ 뱃지 여부가 정렬에 붙어 있다 — 서비스가 이 값으로 재무·업종평균 조회를 건너뛴다.
     * 문자열 비교를 서비스에 다시 쓰면 정렬을 더할 때 그쪽만 낡는다.
     */
    @Test
    @DisplayName("★ per·revenueYoy만 뱃지를 갖는다")
    void badgeOnlyForMetricSorts() {
        assertThat(ScreenerSort.of("per").hasBadge()).isTrue();
        assertThat(ScreenerSort.of("revenueYoy").hasBadge()).isTrue();
        assertThat(ScreenerSort.of("change").hasBadge()).isFalse();
        assertThat(ScreenerSort.of("volume").hasBadge()).isFalse();
    }
}
