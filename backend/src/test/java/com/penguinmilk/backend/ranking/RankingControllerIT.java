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
        for (JsonNode row : board.get("top")) {
            if (nickname.equals(row.get("nickname").asText())) {
                return row;
            }
        }
        throw new AssertionError("top에 " + nickname + " 행이 없다: " + board.get("top"));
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
    @DisplayName("seed 3명 — 전부 top에 들어가고 around는 비어 있다 (사용자 수 < N)")
    void seed_users_all_fit_in_top() throws Exception {
        JsonNode board = board(get("/api/ranking").with(oidcLogin().oidcUser(as("mock-sub-1"))));

        assertThat(board.get("tab").asText()).isEqualTo("all");
        assertThat(board.get("total").asInt()).isEqualTo(3);
        assertThat(board.get("top")).hasSize(3);
        assertThat(board.get("around")).isEmpty();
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
        for (JsonNode row : board.get("top")) {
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

    // ── 창 (FR-002, SC-001) ────────────────────────────────────────

    @Test
    @DisplayName("100명 중 47등 — top 1~10 + around 44~50이 한 화면에 온다 (quickstart 시나리오 1)")
    void rank_47_sees_own_row() throws Exception {
        givenRicherUsers(100);

        JsonNode board = board(get("/api/ranking").with(oidcLogin().oidcUser(as("fixture-sub-47"))));

        assertThat(board.get("total").asInt()).isEqualTo(103);   // 픽스처 100 + seed 3
        assertThat(board.get("me").get("rank").asInt()).isEqualTo(47);
        assertThat(board.get("me").get("nickname").asText()).isEqualTo("u047");
        assertThat(board.get("top")).hasSize(10);
        assertThat(board.get("top").get(0).get("rank").asInt()).isEqualTo(1);
        assertThat(board.get("around")).hasSize(7);
        assertThat(board.get("around").get(0).get("rank").asInt()).isEqualTo(44);
        assertThat(board.get("around").get(6).get("rank").asInt()).isEqualTo(50);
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
        assertThat(board.get("top")).hasSize(2);
        assertThat(board.get("top").get(0).get("rank").asInt())
                .as("전체 순위가 아니라 1위부터 다시 매긴다")
                .isEqualTo(1);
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

    // ── 인증 (FR-005) ──────────────────────────────────────────────

    @Test
    @DisplayName("비로그인은 401 UNAUTHENTICATED — 랭킹은 로그인 전용이다")
    void anonymous_is_unauthenticated() throws Exception {
        mvc.perform(get("/api/ranking"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
    }
}
