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
 * <p>페이지 경계는 quickstart 시나리오 1의 검산 표를 그대로 쓴다(FR-002 개정 2026-09-21).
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

    // ── 페이지 (FR-002 개정 2026-09-21) ────────────────────────────

    /** 커서 없이 첫 페이지. 기본 `limit`으로 부른다. */
    private static RankingOrder.Page first(List<RankingOrder.Ranked> ranked, Long me) {
        return RankingOrder.page(ranked, null, RankingOrder.DEFAULT_LIMIT, me);
    }

    private static List<Integer> ranksOf(RankingOrder.Page page) {
        return page.items().stream().map(RankingOrder.Ranked::rank).toList();
    }

    @Test
    @DisplayName("첫 페이지는 1위부터 limit행 — 내 순위가 47이어도 목록은 1위부터다")
    void first_page_starts_at_rank_one() {
        RankingOrder.Page page = first(RankingOrder.rank(distinctAssets(100)), 47L);

        assertThat(ranksOf(page)).containsExactlyElementsOf(rangeOf(1, 30));
        assertThat(page.nextCursor()).isNotNull();
    }

    @Test
    @DisplayName("내 행은 페이지 밖에 있어도 함께 온다 — 화면이 고정해 그린다(SC-001)")
    void me_comes_with_every_page() {
        List<RankingOrder.Ranked> ranked = RankingOrder.rank(distinctAssets(100));

        RankingOrder.Page page = first(ranked, 47L);
        assertThat(page.me()).isNotNull();
        assertThat(page.me().rank()).isEqualTo(47);
        // 47위는 첫 페이지(1~30) 안에 없다 — 그래도 me는 채워진다.
        assertThat(ranksOf(page)).doesNotContain(47);

        RankingOrder.Page second = RankingOrder.page(ranked, page.nextCursor(), 30, 47L);
        assertThat(second.me()).isNotNull();
        assertThat(second.me().rank()).isEqualTo(47);
    }

    @Test
    @DisplayName("커서로 이어 읽으면 31위부터 — 겹치는 행이 없다")
    void second_page_continues_without_overlap() {
        List<RankingOrder.Ranked> ranked = RankingOrder.rank(distinctAssets(100));
        RankingOrder.Page page1 = first(ranked, null);

        RankingOrder.Page page2 = RankingOrder.page(ranked, page1.nextCursor(), 30, null);

        assertThat(ranksOf(page2)).containsExactlyElementsOf(rangeOf(31, 60));
        assertThat(ranksOf(page2)).doesNotContainAnyElementsOf(ranksOf(page1));
    }

    @Test
    @DisplayName("끝까지 이어 읽으면 전원이 정확히 한 번씩 나온다 (SC-012)")
    void walking_all_pages_covers_everyone_once() {
        List<RankingOrder.Ranked> ranked = RankingOrder.rank(distinctAssets(100));

        List<Integer> seen = new ArrayList<>();
        String cursor = null;
        int pages = 0;
        do {
            RankingOrder.Page page = RankingOrder.page(ranked, cursor, 30, null);
            seen.addAll(ranksOf(page));
            cursor = page.nextCursor();
            pages++;
        } while (cursor != null && pages < 10);

        assertThat(seen).containsExactlyElementsOf(rangeOf(1, 100));
        assertThat(pages).isEqualTo(4);
    }

    @Test
    @DisplayName("마지막 페이지에는 커서가 없다 — 화면은 이 null로 `더 없음`을 안다")
    void last_page_has_no_cursor() {
        List<RankingOrder.Ranked> ranked = RankingOrder.rank(distinctAssets(100));

        RankingOrder.Page last = RankingOrder.page(ranked, null, 100, null);

        assertThat(last.items()).hasSize(100);
        assertThat(last.nextCursor()).isNull();
    }

    @Test
    @DisplayName("사용자 수가 한 페이지보다 적으면 한 페이지로 끝난다 (spec Edge Cases)")
    void fewer_users_than_one_page() {
        RankingOrder.Page page = first(RankingOrder.rank(distinctAssets(3)), 2L);

        assertThat(page.items()).hasSize(3);
        assertThat(page.nextCursor()).isNull();
        assertThat(page.me().rank()).isEqualTo(2);
    }

    @Test
    @DisplayName("딱 떨어지게 끝나도 빈 페이지를 하나 더 만들지 않는다")
    void exact_multiple_ends_without_empty_page() {
        List<RankingOrder.Ranked> ranked = RankingOrder.rank(distinctAssets(60));

        RankingOrder.Page page1 = RankingOrder.page(ranked, null, 30, null);
        RankingOrder.Page page2 = RankingOrder.page(ranked, page1.nextCursor(), 30, null);

        assertThat(ranksOf(page2)).containsExactlyElementsOf(rangeOf(31, 60));
        assertThat(page2.nextCursor()).isNull();
    }

    /**
     * 커서가 가리키던 행이 <b>위로 올라간</b> 뒤 다시 쓰는 경우.
     *
     * <p>자리 번호였다면 그 아래가 통째로 한 칸 밀린다. 정렬 키라서 밀리는 것은 <b>그 한 행</b>뿐이고
     * 나머지 순서는 그대로다 — 이것이 offset 대신 커서를 쓰는 이유다(research R-16).
     */
    @Test
    @DisplayName("첫 페이지 아래의 누군가가 1위로 올라와도 같은 사람을 두 번 주지 않는다 (SC-012)")
    void cursor_survives_a_moving_list() {
        List<RankingOrder.Row> rows = distinctAssets(100);
        RankingOrder.Page page1 = RankingOrder.page(RankingOrder.rank(rows), null, 30, null);
        String cursor = page1.nextCursor();

        // 첫 페이지에 없던 u060이 1위가 된다 — 그 아래가 통째로 한 칸씩 내려간다.
        List<RankingOrder.Row> moved = new ArrayList<>(rows);
        moved.set(59, row(60, "u060", 99_999_999L, "0.5000"));
        RankingOrder.Page page2 = RankingOrder.page(RankingOrder.rank(moved), cursor, 30, null);

        /*
         * `offset=30`이었다면 그 자리는 이제 u030이고, u030은 첫 페이지에 이미 나왔다 —
         * 스크롤을 내리는 사람에게 같은 닉네임이 두 번 보인다. 커서는 자리가 아니라 키를
         * 가리키므로 u030 다음인 u031부터 이어진다. 순위 번호는 밀린 대로 32다.
         */
        assertThat(page2.items().get(0).nickname()).isEqualTo("u031");
        assertThat(page2.items().get(0).rank()).isEqualTo(32);
        assertThat(page2.items()).noneMatch(r -> r.nickname().equals("u030"));
    }

    @Test
    @DisplayName("커서가 가리키던 사람이 사라져도 400이 아니다 — 찾는 것은 그 사람이 아니라 그 자리다")
    void cursor_works_after_its_user_left() {
        List<RankingOrder.Row> rows = distinctAssets(100);
        String cursor = RankingOrder.page(RankingOrder.rank(rows), null, 30, null).nextCursor();

        List<RankingOrder.Row> withoutU030 = new ArrayList<>(rows);
        withoutU030.remove(29);
        RankingOrder.Page page2 = RankingOrder.page(RankingOrder.rank(withoutU030), cursor, 30, null);

        assertThat(page2.items().get(0).nickname()).isEqualTo("u031");
    }

    @Test
    @DisplayName("한 행만 남은 커서는 그 행만 주고 커서를 닫는다")
    void cursor_near_the_end_returns_the_last_row() {
        List<RankingOrder.Ranked> ranked = RankingOrder.rank(distinctAssets(100));
        String cursor = RankingOrder.page(ranked, null, 99, null).nextCursor();

        RankingOrder.Page tail = RankingOrder.page(ranked, cursor, 30, null);

        assertThat(ranksOf(tail)).containsExactly(100);
        assertThat(tail.nextCursor()).isNull();
    }

    @Test
    @DisplayName("꼴등을 가리키는 커서는 빈 페이지 — 터지지 않는다")
    void cursor_at_the_very_end_returns_empty() {
        List<RankingOrder.Ranked> ranked = RankingOrder.rank(distinctAssets(100));
        String cursor = RankingCursor.encode(ranked.get(ranked.size() - 1));

        RankingOrder.Page beyond = RankingOrder.page(ranked, cursor, 30, null);

        assertThat(beyond.items()).isEmpty();
        assertThat(beyond.nextCursor()).isNull();
    }

    @Test
    @DisplayName("동점 구간을 가로질러도 이어진다 — 시드 금액 동점이 기본값이다")
    void cursor_crosses_a_tie_block() {
        List<RankingOrder.Row> tied = new ArrayList<>();
        for (int i = 1; i <= 50; i++) {
            tied.add(row(i, String.format("t%03d", i), 10_000_000L, "0.5000"));
        }
        List<RankingOrder.Ranked> ranked = RankingOrder.rank(tied);

        RankingOrder.Page page1 = RankingOrder.page(ranked, null, 20, null);
        RankingOrder.Page page2 = RankingOrder.page(ranked, page1.nextCursor(), 20, null);

        assertThat(page1.items()).hasSize(20);
        assertThat(ranksOf(page2)).containsExactlyElementsOf(rangeOf(21, 40));
        assertThat(page2.items().get(0).nickname()).isEqualTo("t021");
    }

    @Test
    @DisplayName("확인율 null 경계를 가로질러도 이어진다 — 빈 칸을 0%로 읽으면 여기서 어긋난다")
    void cursor_crosses_the_null_check_rate_boundary() {
        List<RankingOrder.Row> rows = new ArrayList<>();
        rows.add(row(1, "a", 10_000_000L, "0.5000"));
        rows.add(row(2, "b", 10_000_000L, null));
        rows.add(row(3, "c", 10_000_000L, null));
        List<RankingOrder.Ranked> ranked = RankingOrder.rank(rows);

        RankingOrder.Page page1 = RankingOrder.page(ranked, null, 2, null);
        RankingOrder.Page page2 = RankingOrder.page(ranked, page1.nextCursor(), 2, null);

        assertThat(page1.items()).extracting(RankingOrder.Ranked::nickname).containsExactly("a", "b");
        assertThat(page2.items()).extracting(RankingOrder.Ranked::nickname).containsExactly("c");
    }

    @Test
    @DisplayName("내가 목록에 없으면 me는 null이고 목록은 그대로 — 목록은 정상 응답한다")
    void missing_me_still_returns_items() {
        RankingOrder.Page page = first(RankingOrder.rank(distinctAssets(20)), 9_999L);

        assertThat(page.me()).isNull();
        assertThat(page.items()).hasSize(20);
    }

    @Test
    @DisplayName("빈 순위표도 터지지 않는다 — 복원 전 첫 조회")
    void empty_board() {
        RankingOrder.Page page = first(RankingOrder.rank(List.of()), 1L);

        assertThat(page.me()).isNull();
        assertThat(page.items()).isEmpty();
        assertThat(page.nextCursor()).isNull();
    }

    /** `[from, to]` 1-based 순위 목록 — 기대값을 손으로 적지 않으려고 둔다. */
    private static List<Integer> rangeOf(int from, int to) {
        List<Integer> ranks = new ArrayList<>();
        for (int i = from; i <= to; i++) {
            ranks.add(i);
        }
        return ranks;
    }
}
