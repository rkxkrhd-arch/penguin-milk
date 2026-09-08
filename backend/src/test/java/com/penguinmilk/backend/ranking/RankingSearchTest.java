package com.penguinmilk.backend.ranking;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Nested;

/**
 * {@link RankingSearch} — 닉네임 부분 일치 (FR-010·011).
 *
 * <p>컨테이너 없이 도는 단위 테스트다({@link RankingOrderingTest}와 같은 자리). 이 클래스가
 * 지키는 것은 <b>검색이 순위를 바꾸지 않는다</b>는 성질이다 — 결과 안에서 1위부터 다시 매기면
 * 87위가 검색창에서는 2위로 보인다.
 */
class RankingSearchTest {

    private static RankingOrder.Ranked ranked(int rank, long userId, String nickname) {
        return new RankingOrder.Ranked(rank, userId, nickname, 10_000_000L - rank, new BigDecimal("0.5000"));
    }

    /** 전체 순위 오름차순 — 실제 입력({@code RankingOrder.rank}의 결과)과 같은 모양이다. */
    private static final List<RankingOrder.Ranked> BOARD = List.of(
            ranked(1, 1L, "펭귄대장"),
            ranked(2, 2L, "milkyway"),
            ranked(3, 3L, "새우깡"),
            ranked(4, 4L, "아기펭귄"),
            ranked(5, 5L, "MilkTea"));

    @Test
    @DisplayName("닉네임 어디에 있어도 걸린다 — 접두사만 보지 않는다")
    void matches_anywhere_in_nickname() {
        RankingSearch.Result result = RankingSearch.match(BOARD, "펭귄");

        assertThat(result.items()).extracting(RankingOrder.Ranked::nickname)
                .containsExactly("펭귄대장", "아기펭귄");
        assertThat(result.total()).isEqualTo(2);
    }

    @Test
    @DisplayName("대소문자를 무시한다 — 닉네임 유니크 인덱스가 ci라 사용자에겐 같은 이름이다")
    void ignores_case() {
        assertThat(RankingSearch.match(BOARD, "MILK").items())
                .extracting(RankingOrder.Ranked::nickname)
                .containsExactly("milkyway", "MilkTea");
    }

    @Test
    @DisplayName("결과 안에서 순위를 다시 매기지 않는다 — 전체 순위 그대로다")
    void keeps_global_rank() {
        RankingSearch.Result result = RankingSearch.match(BOARD, "펭귄");

        // 1위와 4위가 함께 걸렸다. 여기서 1·2로 다시 매기면 "검색했더니 순위가 올랐다"가 된다.
        assertThat(result.items()).extracting(RankingOrder.Ranked::rank).containsExactly(1, 4);
    }

    @Test
    @DisplayName("결과는 순위 오름차순 — 입력 순서를 흐트러뜨리지 않는다")
    void keeps_rank_order() {
        List<RankingOrder.Ranked> hits = RankingSearch.match(BOARD, "i").items();

        assertThat(hits).extracting(RankingOrder.Ranked::rank).isSorted();
    }

    @Test
    @DisplayName("일치가 없으면 빈 결과 — 0건은 오류가 아니다")
    void no_match_is_empty_not_error() {
        RankingSearch.Result result = RankingSearch.match(BOARD, "고래");

        assertThat(result.items()).isEmpty();
        assertThat(result.total()).isZero();
    }

    @Nested
    @DisplayName("상한 20명")
    class Limit {

        /** 같은 조각을 가진 25명 — 전부 걸리지만 화면에는 20명만 간다. */
        private List<RankingOrder.Ranked> crowd(int n) {
            List<RankingOrder.Ranked> rows = new ArrayList<>();
            for (int i = 1; i <= n; i++) {
                rows.add(ranked(i, i, String.format("펭귄%03d", i)));
            }
            return rows;
        }

        @Test
        @DisplayName("상위 20명까지만 준다 — 순위가 앞선 쪽이 남는다")
        void caps_items_at_limit() {
            RankingSearch.Result result = RankingSearch.match(crowd(25), "펭귄");

            assertThat(result.items()).hasSize(RankingSearch.LIMIT);
            assertThat(result.items().get(RankingSearch.LIMIT - 1).rank()).isEqualTo(RankingSearch.LIMIT);
        }

        @Test
        @DisplayName("total은 자르기 전 수다 — 잘랐다는 사실을 화면이 알아야 좁히라고 말할 수 있다")
        void total_counts_all_matches() {
            assertThat(RankingSearch.match(crowd(25), "펭귄").total()).isEqualTo(25);
        }
    }
}
