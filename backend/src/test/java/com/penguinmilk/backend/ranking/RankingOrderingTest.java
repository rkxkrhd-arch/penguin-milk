package com.penguinmilk.backend.ranking;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 돈 경로 선행 테스트(헌법 IX, R-14) — {@link RankingOrder}. FR-001·002, SC-001·004.
 *
 * <p><b>동점 규칙을 Redis 안에서 만들 수 없어서 이 클래스가 있다.</b> ZSET의 동점 순서는 멤버
 * 문자열 순인데 FR-001은 확인율 내림차순 → 닉네임 오름차순으로 가르라고 한다. 그리고 동점은
 * 예외가 아니라 기본값이다 — 거래가 없는 사용자는 전부 정확히 시드 금액이다.
 *
 * <p>창(top/around) 경계는 quickstart 시나리오 1의 검산 표를 그대로 쓴다.
 */
class RankingOrderingTest {

    private static RankingOrder.Row row(long userId, String nickname, long asset, String checkRate) {
        return new RankingOrder.Row(userId, nickname, asset, checkRate == null ? null : new BigDecimal(checkRate));
    }

    /** 자산이 서로 다른 n명 — 1위가 가장 부자. 닉네임은 `u001` 꼴. */
    private static List<RankingOrder.Row> distinctAssets(int n) {
        List<RankingOrder.Row> rows = new ArrayList<>();
        for (int i = 1; i <= n; i++) {
            rows.add(row(i, String.format("u%03d", i), 10_000_000L + (n - i) * 1_000L, "0.5000"));
        }
        return rows;
    }

    // ── 정렬 (FR-001) ──────────────────────────────────────────────

    @Test
    @DisplayName("총 평가자산 내림차순이 1순위")
    void sorts_by_total_asset_descending() {
        List<RankingOrder.Ranked> ranked = RankingOrder.rank(List.of(
                row(1, "가난", 9_000_000L, "0.9000"),
                row(2, "부자", 11_000_000L, "0.1000"),
                row(3, "보통", 10_000_000L, "0.5000")));

        assertThat(ranked).extracting(RankingOrder.Ranked::nickname)
                .containsExactly("부자", "보통", "가난");
        assertThat(ranked).extracting(RankingOrder.Ranked::rank).containsExactly(1, 2, 3);
    }

    @Test
    @DisplayName("동점이면 확인율 내림차순 → 닉네임 오름차순 (quickstart 시나리오 1-6)")
    void ties_break_by_check_rate_then_nickname() {
        List<RankingOrder.Ranked> ranked = RankingOrder.rank(List.of(
                row(1, "b", 10_000_000L, "0.8000"),
                row(2, "a", 10_000_000L, null),
                row(3, "a2", 10_000_000L, "0.8000")));

        // 확인율 80이 먼저(a2·b), 그 둘은 닉네임 순으로 a2 → b. null은 최후
        assertThat(ranked).extracting(RankingOrder.Ranked::nickname).containsExactly("a2", "b", "a");
    }

    @Test
    @DisplayName("확인율 null은 0%가 아니라 최후 — 주문 0건과 `아무것도 확인 안 함`은 다르다")
    void null_check_rate_sorts_after_zero() {
        List<RankingOrder.Ranked> ranked = RankingOrder.rank(List.of(
                row(1, "미거래", 10_000_000L, null),
                row(2, "무확인", 10_000_000L, "0.0000")));

        assertThat(ranked).extracting(RankingOrder.Ranked::nickname).containsExactly("무확인", "미거래");
    }

    @Test
    @DisplayName("동점이어도 순위는 1씩 갈린다 — 스펙이 그렇게 정했다(FR-001)")
    void tied_rows_still_get_distinct_ranks() {
        List<RankingOrder.Ranked> ranked = RankingOrder.rank(List.of(
                row(1, "a", 10_000_000L, "0.5000"),
                row(2, "b", 10_000_000L, "0.5000"),
                row(3, "c", 10_000_000L, "0.5000")));

        assertThat(ranked).extracting(RankingOrder.Ranked::rank).containsExactly(1, 2, 3);
    }

    @Test
    @DisplayName("확인율은 자산 순서를 뒤집지 못한다 — SC-004 `정렬에 확인율이 영향을 준 사례 0건`")
    void check_rate_never_outranks_asset() {
        List<RankingOrder.Ranked> ranked = RankingOrder.rank(List.of(
                row(1, "확인왕", 10_000_000L, "1.0000"),
                row(2, "무확인부자", 10_000_001L, null)));

        assertThat(ranked.get(0).nickname()).isEqualTo("무확인부자");
    }

    // ── 창 (FR-002) ────────────────────────────────────────────────

    @Test
    @DisplayName("내 순위 47 → top 1~10 + around 44~50 (quickstart 시나리오 1-2)")
    void slice_around_rank_47() {
        RankingOrder.Slice slice = RankingOrder.slice(RankingOrder.rank(distinctAssets(100)), 47L);

        assertThat(slice.me()).isNotNull();
        assertThat(slice.me().rank()).isEqualTo(47);
        assertThat(slice.top()).extracting(RankingOrder.Ranked::rank).containsExactly(1, 2, 3, 4, 5, 6, 7, 8, 9, 10);
        assertThat(slice.around()).extracting(RankingOrder.Ranked::rank)
                .containsExactly(44, 45, 46, 47, 48, 49, 50);
    }

    @Test
    @DisplayName("내 순위 12 → around는 11부터 — top과 겹치는 9·10을 다시 보내지 않는다")
    void slice_does_not_overlap_top() {
        RankingOrder.Slice slice = RankingOrder.slice(RankingOrder.rank(distinctAssets(100)), 12L);

        assertThat(slice.around()).extracting(RankingOrder.Ranked::rank).containsExactly(11, 12, 13, 14, 15);
    }

    @Test
    @DisplayName("내가 top 안이면 around는 빈 배열 (계약 description)")
    void slice_is_empty_when_i_am_in_top() {
        RankingOrder.Slice slice = RankingOrder.slice(RankingOrder.rank(distinctAssets(100)), 5L);

        assertThat(slice.me().rank()).isEqualTo(5);
        assertThat(slice.around()).isEmpty();
    }

    @Test
    @DisplayName("사용자 수가 N 미만이면 전부 top이고 around는 없다 (spec Edge Cases)")
    void fewer_users_than_top_n() {
        RankingOrder.Slice slice = RankingOrder.slice(RankingOrder.rank(distinctAssets(3)), 2L);

        assertThat(slice.top()).hasSize(3);
        assertThat(slice.around()).isEmpty();
    }

    @Test
    @DisplayName("꼴등이어도 around는 목록을 넘지 않는다")
    void slice_clamps_at_the_end() {
        RankingOrder.Slice slice = RankingOrder.slice(RankingOrder.rank(distinctAssets(100)), 99L);

        assertThat(slice.around()).extracting(RankingOrder.Ranked::rank).containsExactly(96, 97, 98, 99, 100);
    }

    @Test
    @DisplayName("around는 최대 7행 — 계약 maxItems와 같다")
    void around_never_exceeds_seven() {
        List<RankingOrder.Ranked> ranked = RankingOrder.rank(distinctAssets(100));

        for (long me = 1; me <= 100; me++) {
            assertThat(RankingOrder.slice(ranked, me).around()).hasSizeLessThanOrEqualTo(7);
        }
    }

    @Test
    @DisplayName("내가 목록에 없으면 me는 null이고 top은 그대로 — 목록은 정상 응답한다")
    void missing_me_still_returns_top() {
        RankingOrder.Slice slice = RankingOrder.slice(RankingOrder.rank(distinctAssets(20)), 9_999L);

        assertThat(slice.me()).isNull();
        assertThat(slice.around()).isEmpty();
        assertThat(slice.top()).hasSize(10);
    }

    @Test
    @DisplayName("빈 순위표도 터지지 않는다 — 복원 전 첫 조회")
    void empty_board() {
        RankingOrder.Slice slice = RankingOrder.slice(RankingOrder.rank(List.of()), 1L);

        assertThat(slice.me()).isNull();
        assertThat(slice.top()).isEmpty();
        assertThat(slice.around()).isEmpty();
    }
}
