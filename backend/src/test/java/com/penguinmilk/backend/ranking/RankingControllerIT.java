package com.penguinmilk.backend.ranking;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.oidcLogin;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.penguinmilk.backend.auth.PenguinPrincipal;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import com.penguinmilk.backend.user.User;
import com.penguinmilk.backend.user.UserRepository;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.core.oidc.OidcIdToken;
import org.springframework.security.oauth2.core.oidc.user.DefaultOidcUser;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.RequestBuilder;

/**
 * {@code GET /api/ranking} (FR-001~005·012, SC-001·004).
 *
 * <p>{@code seed} 프로파일이라 {@code SeedRunner}가 현재가·환율 캐시·{@code ranking:live}를 채운 상태로
 * 시작한다 — 001 {@code Nf01FxConsistencyIT}와 같은 방식이다. seed 사용자는 penguin1·2·3 셋이고
 * penguin1의 확인율은 주문 3건 합 8 → 66.67%다.
 *
 * <p>여기서 만든 픽스처는 {@code @AfterEach}에서 반드시 되돌린다 — 컨테이너가 클래스 사이에
 * 공유되므로 남기면 seed 상태를 세는 다른 테스트를 깨뜨린다(한 번 겪었다).
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("seed")
class RankingControllerIT extends PostgresRedisContainers {

    private static final ObjectMapper JSON = new ObjectMapper();

    @Autowired
    private MockMvc mvc;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private RankingBoard rankingBoard;

    @Autowired
    private RankingRefresher rankingRefresher;

    @Autowired
    private JdbcTemplate jdbc;

    /** 갱신 시각 키를 지우는 것은 테스트만의 필요다 — 운영 코드에 삭제 API를 두지 않는다. */
    @Autowired
    private StringRedisTemplate redis;

    private final List<Long> fixtureUserIds = new ArrayList<>();

    @AfterEach
    void removeFixtures() {
        fixtureUserIds.forEach(id -> {
            rankingBoard.remove(id);
            jdbc.update("delete from users where id = ?", id);   // wallet은 FK CASCADE
        });
        fixtureUserIds.clear();
        jdbc.update("delete from ranking_snapshot where captured_at > ?",
                java.sql.Timestamp.valueOf("2090-01-01 00:00:00"));
        rankingRefresher.refreshAll();   // seed 3명만 남은 상태로 되돌린다
    }

    // ── 도우미 ─────────────────────────────────────────────────────

    private long userId(String googleSub) {
        return userRepository.findByGoogleSub(googleSub).map(User::getId).orElseThrow();
    }

    /** 닉네임까지 확정한 사용자로 요청한다. 401·403은 SecurityConfig가 먼저 처리한다. */
    private PenguinPrincipal as(String googleSub) {
        User user = userRepository.findByGoogleSub(googleSub).orElseThrow();
        OidcIdToken token = new OidcIdToken("provider-token", Instant.now(), Instant.now().plusSeconds(3600),
                Map.of("sub", googleSub));
        var providerUser = new DefaultOidcUser(List.of(new SimpleGrantedAuthority("OIDC_USER")), token);
        return PenguinPrincipal.of(providerUser, user.getId(), user.getNickname());
    }

    private JsonNode board(RequestBuilder request) throws Exception {
        String body = mvc.perform(request)
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return JSON.readTree(body);
    }

    /** 닉네임으로 행을 찾는다 — seed 사용자의 순위는 목 시세에 달려 있어 인덱스로 집지 않는다. */
    private static JsonNode rowOf(JsonNode board, String nickname) {
        for (JsonNode row : board.get("items")) {
            if (nickname.equals(row.get("nickname").asText())) {
                return row;
            }
        }
        throw new AssertionError("items에 " + nickname + " 행이 없다: " + board.get("items"));
    }

    /** 배열에서 닉네임으로 행 찾기 — 검색 결과의 순서는 순위 순이라 인덱스로 집지 않는다. */
    private static JsonNode rowByNickname(JsonNode rows, String nickname) {
        for (JsonNode row : rows) {
            if (nickname.equals(row.get("nickname").asText())) {
                return row;
            }
        }
        throw new AssertionError(nickname + " 행이 없다: " + rows);
    }

    /** 자동완성 200 본문. */
    private JsonNode suggest(String q, String googleSub) throws Exception {
        return board(get("/api/ranking/suggest").param("q", q)
                .with(oidcLogin().oidcUser(as(googleSub))));
    }

    /** 검색 200 본문. {@link #board}와 같은 일이지만 부르는 곳에서 무엇을 읽는지 드러나게 이름을 나눴다. */
    private JsonNode search(String q, String googleSub) throws Exception {
        return board(get("/api/ranking/search").param("q", q)
                .with(oidcLogin().oidcUser(as(googleSub))));
    }

    /**
     * seed 3명보다 <b>부유한</b> 사용자 n명 — 그래야 순위 1~n이 픽스처로 채워지고 47등을 지목할 수 있다.
     * 포지션이 없어 평가에 현재가가 필요 없다.
     */
    private void givenRicherUsers(int n) {
        for (int i = 1; i <= n; i++) {
            String sub = "fixture-sub-" + i;
            long cash = 100_000_000L + (long) (n - i) * 1_000L;
            jdbc.update("insert into users (google_sub, nickname) values (?, ?)", sub, String.format("u%03d", i));
            Long id = jdbc.queryForObject("select id from users where google_sub = ?", Long.class, sub);
            jdbc.update("insert into wallet (user_id, kind, run_id, cash_krw) values (?, 'live', null, ?)",
                    id, cash);
            fixtureUserIds.add(id);
        }
        rankingRefresher.refreshAll();
    }

    // ── 기본 조회 (FR-001~004) ─────────────────────────────────────

    @Test
    @DisplayName("seed 3명 — 한 페이지로 끝나고 다음 커서가 없다 (사용자 수 < 한 페이지)")
    void seed_users_all_fit_in_one_page() throws Exception {
        JsonNode board = board(get("/api/ranking").with(oidcLogin().oidcUser(as("mock-sub-1"))));

        assertThat(board.get("tab").asText()).isEqualTo("all");
        assertThat(board.get("total").asInt()).isEqualTo(3);
        assertThat(board.get("items")).hasSize(3);
        assertThat(board.get("nextCursor").isNull()).isTrue();
        assertThat(board.get("me").get("isMe").asBoolean()).isTrue();
        assertThat(board.get("me").get("nickname").asText()).isEqualTo("penguin1");
        assertThat(board.get("updatedAt").isNull()).isFalse();
    }

    @Test
    @DisplayName("순위는 자산 내림차순이고 1부터 빈틈없이 붙는다")
    void ranks_are_dense_and_descending() throws Exception {
        JsonNode board = board(get("/api/ranking").with(oidcLogin().oidcUser(as("mock-sub-1"))));

        List<Long> assets = new ArrayList<>();
        int expectedRank = 1;
        for (JsonNode row : board.get("items")) {
            assertThat(row.get("rank").asInt()).isEqualTo(expectedRank++);
            assets.add(row.get("totalAssetKrw").asLong());
        }
        assertThat(assets).isSortedAccordingTo((a, b) -> Long.compare(b, a));
    }

    @Test
    @DisplayName("확인율은 saw 4컬럼 집계다 — penguin1 주문 3건 합 8 → 66.67%, 주문 0건은 null")
    void check_rate_comes_from_saw_columns() throws Exception {
        JsonNode board = board(get("/api/ranking").with(oidcLogin().oidcUser(as("mock-sub-1"))));

        assertThat(board.get("me").get("checkRatePct").decimalValue())
                .isEqualByComparingTo("66.67");
        assertThat(rowOf(board, "penguin2").get("checkRatePct").isNull())
                .as("주문 0건은 0%가 아니라 값이 없다 — 화면 `—`")
                .isTrue();
    }

    @Test
    @DisplayName("수익률은 (총자산 − 시드) ÷ 시드 — 거래 없는 penguin2는 0%")
    void return_pct_is_relative_to_seed() throws Exception {
        JsonNode board = board(get("/api/ranking").with(oidcLogin().oidcUser(as("mock-sub-2"))));

        assertThat(rowOf(board, "penguin2").get("returnPct").decimalValue())
                .isEqualByComparingTo("0.00");
    }

    @Test
    @DisplayName("자산은 원화 하나다 — 달러·종목 통화 필드가 응답에 없다 (FR-003)")
    void rows_carry_krw_only() throws Exception {
        String body = mvc.perform(get("/api/ranking").with(oidcLogin().oidcUser(as("mock-sub-1"))))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();

        assertThat(body).contains("\"totalAssetKrw\"");
        assertThat(body)
                .doesNotContain("\"priceLocal\"")
                .doesNotContain("\"currency\"")
                .doesNotContain("\"qty\"");
    }

    // ── 페이지 (FR-002 개정 2026-09-21, SC-001·SC-012) ─────────────

    @Test
    @DisplayName("100명 중 47등 — 첫 페이지는 1~30위이고 내 행이 그와 함께 온다 (quickstart 시나리오 1)")
    void rank_47_sees_own_row() throws Exception {
        givenRicherUsers(100);

        JsonNode board = board(get("/api/ranking").with(oidcLogin().oidcUser(as("fixture-sub-47"))));

        assertThat(board.get("total").asInt()).isEqualTo(103);   // 픽스처 100 + seed 3
        assertThat(board.get("me").get("rank").asInt()).isEqualTo(47);
        assertThat(board.get("me").get("nickname").asText()).isEqualTo("u047");
        assertThat(board.get("items")).hasSize(30);
        assertThat(board.get("items").get(0).get("rank").asInt()).isEqualTo(1);
        assertThat(board.get("items").get(29).get("rank").asInt()).isEqualTo(30);
        assertThat(board.get("nextCursor").isNull())
                .as("103명이 한 페이지에 들어가지 않는다 — 이어 읽을 커서가 있어야 한다")
                .isFalse();
    }

    @Test
    @DisplayName("커서로 끝까지 이어 읽으면 전원이 정확히 한 번씩 나온다 (SC-012)")
    void walking_the_cursor_covers_everyone_once() throws Exception {
        givenRicherUsers(100);

        List<String> seen = new ArrayList<>();
        int expectedRank = 1;
        String cursor = null;
        int pages = 0;
        do {
            var request = get("/api/ranking").param("limit", "40");
            if (cursor != null) {
                request = request.param("cursor", cursor);
            }
            JsonNode page = board(request);
            for (JsonNode row : page.get("items")) {
                assertThat(row.get("rank").asInt())
                        .as("순위는 전체 기준이고 페이지 안에서 다시 매기지 않는다")
                        .isEqualTo(expectedRank++);
                seen.add(row.get("nickname").asText());
            }
            cursor = page.get("nextCursor").isNull() ? null : page.get("nextCursor").asText();
            pages++;
        } while (cursor != null && pages < 10);

        assertThat(pages).isEqualTo(3);            // 40 + 40 + 23
        assertThat(seen).hasSize(103).doesNotHaveDuplicates();
    }

    @Test
    @DisplayName("범위 밖 limit과 망가진 커서는 400 VALIDATION — 조용히 깎아 주지 않는다")
    void bad_paging_parameters_are_rejected() throws Exception {
        mvc.perform(get("/api/ranking").param("limit", "0")).andExpect(status().isBadRequest());
        mvc.perform(get("/api/ranking").param("limit", "51")).andExpect(status().isBadRequest());
        mvc.perform(get("/api/ranking").param("limit", "abc")).andExpect(status().isBadRequest());
        mvc.perform(get("/api/ranking").param("cursor", "not-a-cursor"))
                .andExpect(status().isBadRequest());
    }

    // ── 자가 복구·유령 정리 (R-01·R-02) ────────────────────────────

    @Test
    @DisplayName("내 엔트리가 사라져도 조회 한 번으로 되살아난다 — SC-001 자기 행 100%")
    void self_heals_when_my_entry_is_gone() throws Exception {
        long me = userId("mock-sub-1");
        rankingBoard.remove(me);
        assertThat(rankingBoard.score(me)).isEmpty();

        JsonNode board = board(get("/api/ranking").with(oidcLogin().oidcUser(as("mock-sub-1"))));

        assertThat(board.get("me").isNull()).isFalse();
        assertThat(board.get("me").get("isMe").asBoolean()).isTrue();
        assertThat(rankingBoard.score(me)).as("복구는 응답만이 아니라 순위표에도 남는다").isPresent();
    }

    @Test
    @DisplayName("계정이 없는 멤버는 응답에서 빠지고 순위표에서도 지워진다 (탈퇴 직후 경합)")
    void drops_and_cleans_ghost_members() throws Exception {
        long ghost = 9_999_998L;
        rankingBoard.put(ghost, 999_999_999L);

        JsonNode board = board(get("/api/ranking").with(oidcLogin().oidcUser(as("mock-sub-1"))));

        assertThat(board.get("total").asInt()).isEqualTo(3);
        assertThat(rankingBoard.score(ghost)).isEmpty();
    }

    // ── 헤더 (FR-004, spec Edge Cases) ─────────────────────────────

    @Test
    @DisplayName("갱신 시각 키가 없으면 최신 스냅샷 시각으로 대신한다 — 응답 시각을 쓰지 않는다")
    void updated_at_falls_back_to_snapshot() throws Exception {
        long me = userId("mock-sub-1");
        // 확실한 최댓값이 되도록 미래로 넣는다. seed도 스냅샷 3행을 갖고 있다.
        jdbc.update("""
                insert into ranking_snapshot (user_id, rank, total_asset_krw, check_rate, captured_at)
                values (?, 1, 10250000, 0.7500, timestamptz '2099-01-02 03:04:05+00')
                """, me);
        redis.delete(RankingBoard.KEY_UPDATED_AT);

        JsonNode board = board(get("/api/ranking").with(oidcLogin().oidcUser(as("mock-sub-1"))));

        assertThat(board.get("updatedAt").asText())
                .as("Redis 키가 없을 때만 스냅샷 시각으로 떨어진다")
                .startsWith("2099-01-02");
    }

    @Test
    @DisplayName("갱신 시각은 점수가 움직인 시각이다 — 재계산하면 따라 움직인다")
    void updated_at_tracks_the_write() throws Exception {
        redis.delete(RankingBoard.KEY_UPDATED_AT);
        rankingRefresher.refreshAll();

        assertThat(rankingBoard.updatedAt()).isPresent();
    }

    // ── 라이벌 탭 (FR-012) ─────────────────────────────────────────

    @Test
    @DisplayName("라이벌 탭은 나 + 등록한 라이벌만으로 다시 매긴다 — seed penguin2 → penguin3")
    void rivals_tab_scopes_to_me_and_my_rivals() throws Exception {
        JsonNode board = board(get("/api/ranking").param("tab", "rivals")
                .with(oidcLogin().oidcUser(as("mock-sub-2"))));

        assertThat(board.get("tab").asText()).isEqualTo("rivals");
        assertThat(board.get("total").asInt()).isEqualTo(2);
        assertThat(board.get("rivalCount").asInt()).isEqualTo(1);
        assertThat(board.get("items")).hasSize(2);
        assertThat(board.get("items").get(0).get("rank").asInt())
                .as("전체 순위가 아니라 1위부터 다시 매긴다")
                .isEqualTo(1);
        assertThat(board.get("nextCursor").isNull())
                .as("상한이 나 + 20명이라 라이벌 탭은 늘 한 페이지다")
                .isTrue();
        assertThat(board.get("me").get("isMe").asBoolean()).isTrue();
    }

    @Test
    @DisplayName("라이벌 0명이면 나 혼자 — 화면이 빈 상태 문구를 그린다")
    void rivals_tab_with_no_rivals_is_just_me() throws Exception {
        JsonNode board = board(get("/api/ranking").param("tab", "rivals")
                .with(oidcLogin().oidcUser(as("mock-sub-1"))));

        assertThat(board.get("total").asInt()).isEqualTo(1);
        assertThat(board.get("rivalCount").asInt()).isZero();
    }

    @Test
    @DisplayName("전체 탭에서도 isRival이 viewer 기준으로 붙는다 — 내 행은 false")
    void is_rival_is_relative_to_viewer() throws Exception {
        JsonNode board = board(get("/api/ranking").with(oidcLogin().oidcUser(as("mock-sub-2"))));

        assertThat(board.get("rivalCount").asInt()).isEqualTo(1);
        assertThat(board.get("me").get("isRival").asBoolean()).isFalse();
        assertThat(rowOf(board, "penguin3").get("isRival").asBoolean()).isTrue();
        assertThat(rowOf(board, "penguin1").get("isRival").asBoolean()).isFalse();
    }

    @Test
    @DisplayName("알 수 없는 tab은 400 — 계약 enum 밖의 값을 조용히 all로 읽지 않는다")
    void unknown_tab_is_rejected() throws Exception {
        mvc.perform(get("/api/ranking").param("tab", "friends")
                        .with(oidcLogin().oidcUser(as("mock-sub-1"))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION"));
    }

    // ── 유저 검색 (FR-010·011) ─────────────────────────────────────

    @Test
    @DisplayName("닉네임 부분 일치 — 접두사만 보지 않는다. seed 셋이 모두 걸린다")
    void search_matches_anywhere_in_nickname() throws Exception {
        JsonNode result = search("enguin", "mock-sub-1");

        assertThat(result.get("q").asText()).isEqualTo("enguin");
        assertThat(result.get("total").asInt()).isEqualTo(3);
        assertThat(result.get("items")).hasSize(3);
    }

    @Test
    @DisplayName("대소문자를 무시한다 — 닉네임 유니크 인덱스가 ci라 사용자에겐 같은 이름이다")
    void search_ignores_case() throws Exception {
        JsonNode result = search("PENGUIN2", "mock-sub-1");

        assertThat(result.get("total").asInt()).isEqualTo(1);
        assertThat(result.get("items").get(0).get("nickname").asText()).isEqualTo("penguin2");
    }

    @Test
    @DisplayName("순위는 전체 랭킹의 값 그대로다 — 검색 결과 안에서 다시 매기지 않는다")
    void search_keeps_global_rank() throws Exception {
        JsonNode board = board(get("/api/ranking").with(oidcLogin().oidcUser(as("mock-sub-1"))));
        int rankInBoard = rowOf(board, "penguin1").get("rank").asInt();

        JsonNode found = search("penguin1", "mock-sub-1").get("items").get(0);

        assertThat(found.get("rank").asInt())
                .as("표에서 본 순위와 검색에서 본 순위가 다르면 사용자는 어느 쪽도 믿지 못한다(NF-01)")
                .isEqualTo(rankInBoard);
        assertThat(found.get("totalAssetKrw").asLong())
                .isEqualTo(rowOf(board, "penguin1").get("totalAssetKrw").asLong());
    }

    @Test
    @DisplayName("isRival·isMe는 viewer 기준 — 검색 결과에서 바로 라이벌로 등록할 수 있어야 한다")
    void search_rows_carry_viewer_relation() throws Exception {
        JsonNode items = search("penguin", "mock-sub-2").get("items");

        JsonNode me = rowByNickname(items, "penguin2");
        assertThat(me.get("isMe").asBoolean()).isTrue();
        assertThat(me.get("isRival").asBoolean()).as("내 행에는 버튼이 없다").isFalse();
        assertThat(rowByNickname(items, "penguin3").get("isRival").asBoolean()).isTrue();
        assertThat(rowByNickname(items, "penguin1").get("isRival").asBoolean()).isFalse();
    }

    @Test
    @DisplayName("일치가 없으면 200에 빈 목록 — 0건은 오류가 아니다")
    void search_with_no_match_is_empty_not_error() throws Exception {
        JsonNode result = search("고래", "mock-sub-1");

        assertThat(result.get("total").asInt()).isZero();
        assertThat(result.get("items")).isEmpty();
    }

    @Test
    @DisplayName("2자 미만은 400 — 한 글자로 전원을 긁어 가지 않는다")
    void search_rejects_short_query() throws Exception {
        mvc.perform(get("/api/ranking/search").param("q", "p")
                        .with(oidcLogin().oidcUser(as("mock-sub-1"))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION"));
    }

    @Test
    @DisplayName("공백만도 400 — 다듬으면 빈 문자열이고 그대로 통과하면 전원이 일치한다")
    void search_rejects_blank_query() throws Exception {
        mvc.perform(get("/api/ranking/search").param("q", "   ")
                        .with(oidcLogin().oidcUser(as("mock-sub-1"))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION"));
    }

    @Test
    @DisplayName("q가 없으면 400 — 파라미터 누락도 같은 VALIDATION이다")
    void search_requires_query_param() throws Exception {
        mvc.perform(get("/api/ranking/search").with(oidcLogin().oidcUser(as("mock-sub-1"))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION"));
    }

    @Test
    @DisplayName("검색도 로그인 전용이다 — 비로그인은 401")
    void search_is_login_only() throws Exception {
        mvc.perform(get("/api/ranking/search").param("q", "penguin"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
    }

    // ── 닉네임 자동완성 (FR-010·011) ───────────────────────────────

    @Test
    @DisplayName("이름만 준다 — 순위·자산이 응답에 없다. 입력 중에 나가는 요청이라 계산하지 않는다")
    void suggest_returns_names_only() throws Exception {
        String body = mvc.perform(get("/api/ranking/suggest").param("q", "penguin")
                        .with(oidcLogin().oidcUser(as("mock-sub-1"))))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();

        assertThat(body).contains("\"nickname\"").contains("\"id\"");
        assertThat(body)
                .doesNotContain("\"rank\"")
                .doesNotContain("\"totalAssetKrw\"")
                .doesNotContain("\"checkRatePct\"")
                .doesNotContain("\"isRival\"");
    }

    @Test
    @DisplayName("닉네임 오름차순 최대 5명 — 고르라고 내미는 후보지 결과 목록이 아니다")
    void suggest_is_capped_and_sorted() throws Exception {
        givenRicherUsers(8);   // u001~u008

        JsonNode items = suggest("u0", "mock-sub-1").get("items");

        assertThat(items).hasSize(5);
        List<String> names = new ArrayList<>();
        items.forEach(item -> names.add(item.get("nickname").asText()));
        assertThat(names).isSorted().startsWith("u001");
    }

    @Test
    @DisplayName("부분 일치·대소문자 무시 — 검색과 같은 규칙이다")
    void suggest_matches_like_search() throws Exception {
        JsonNode items = suggest("ENGUIN2", "mock-sub-1").get("items");

        assertThat(items).hasSize(1);
        assertThat(items.get(0).get("nickname").asText()).isEqualTo("penguin2");
    }

    @Test
    @DisplayName("일치가 없으면 빈 배열 — 화면은 목록을 열지 않는다")
    void suggest_with_no_match_is_empty() throws Exception {
        assertThat(suggest("고래", "mock-sub-1").get("items")).isEmpty();
    }

    @Test
    @DisplayName("2자 미만은 400 — 검색과 같은 하한이다")
    void suggest_rejects_short_query() throws Exception {
        mvc.perform(get("/api/ranking/suggest").param("q", "p")
                        .with(oidcLogin().oidcUser(as("mock-sub-1"))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION"));
    }

    @Test
    @DisplayName("자동완성도 로그인 전용 — 남의 닉네임을 내미는 경로다")
    void suggest_is_login_only() throws Exception {
        mvc.perform(get("/api/ranking/suggest").param("q", "penguin"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
    }

    // ── 인증 (FR-005) ──────────────────────────────────────────────

    @Test
    @DisplayName("비로그인도 순위표를 본다 — 정렬과 페이지는 로그인 사용자가 보는 것과 같다")
    void anonymous_reads_the_same_board() throws Exception {
        JsonNode mine = board(get("/api/ranking").with(oidcLogin().oidcUser(as("mock-sub-1"))));
        JsonNode theirs = board(get("/api/ranking"));

        assertThat(theirs.get("total").asInt()).isEqualTo(mine.get("total").asInt());
        assertThat(nicknamesOf(theirs.get("items")))
                .as("순위는 누가 보든 같다 — viewer가 가르는 것은 관계뿐이다")
                .isEqualTo(nicknamesOf(mine.get("items")));
    }

    @Test
    @DisplayName("비로그인 응답에는 내 행이 없다 — me가 비고 모든 행의 isMe·isRival이 거짓")
    void anonymous_has_no_row_of_their_own() throws Exception {
        givenRicherUsers(20);   // 목록이 실제로 채워지는 규모로 만든다

        JsonNode board = board(get("/api/ranking"));

        assertThat(board.get("me").isNull()).isTrue();
        assertThat(board.get("rivalCount").asInt()).isZero();
        for (JsonNode row : board.get("items")) {
            assertThat(row.get("isMe").asBoolean()).isFalse();
            assertThat(row.get("isRival").asBoolean()).isFalse();
        }
    }

    @Test
    @DisplayName("비로그인 라이벌 탭은 빈 표다 — 담을 관계가 없는 것을 400으로 만들지 않는다")
    void anonymous_rivals_tab_is_empty_not_an_error() throws Exception {
        JsonNode board = board(get("/api/ranking").param("tab", "rivals"));

        assertThat(board.get("tab").asText()).isEqualTo("rivals");
        assertThat(board.get("total").asInt()).isZero();
        assertThat(board.get("items")).isEmpty();
        assertThat(board.get("nextCursor").isNull()).isTrue();
        assertThat(board.get("me").isNull()).isTrue();
    }

    /**
     * 닉네임 미확정(ROLE_PENDING)도 비로그인과 같게 본다 — 어느 쪽도 표에 자기 행이 없다.
     *
     * <p>이 경로가 permitAll이라 403 NICKNAME_REQUIRED가 나지 않는 것이 요점이다. 여기가
     * 빨개지면 {@code SecurityConfig}가 {@code /api/ranking}을 다시 잠갔다는 뜻이다.
     */
    @Test
    @DisplayName("닉네임 미확정도 200 — 비로그인과 같은 응답이다")
    void pending_user_reads_the_board_too() throws Exception {
        OidcIdToken token = new OidcIdToken("provider-token", Instant.now(), Instant.now().plusSeconds(3600),
                Map.of("sub", "mock-sub-pending"));
        var providerUser = new DefaultOidcUser(List.of(new SimpleGrantedAuthority("OIDC_USER")), token);
        PenguinPrincipal pending = PenguinPrincipal.of(providerUser, null, null);

        JsonNode board = board(get("/api/ranking").with(oidcLogin().oidcUser(pending)));

        assertThat(board.get("me").isNull()).isTrue();
        assertThat(board.get("items")).isNotEmpty();
    }

    private static List<String> nicknamesOf(JsonNode rows) {
        List<String> names = new ArrayList<>();
        rows.forEach(row -> names.add(row.get("nickname").asText()));
        return names;
    }
}
