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
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.core.oidc.OidcIdToken;
import org.springframework.security.oauth2.core.oidc.user.DefaultOidcUser;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

/**
 * 포트폴리오 열람 (FR-014·015, R-08).
 *
 * <p><b>총 평가자산이 지갑·랭킹과 같은 값</b>이라는 것이 여기서 가장 중요한 단언이다 — 세 화면이
 * 같은 사용자에게 다른 자산을 보여 주면 어느 것도 믿을 수 없다(NF-01). 001
 * {@code Nf01FxConsistencyIT}와 004 {@code RankingConsistencyIT}가 지갑↔ZSET↔랭킹 응답을
 * 굳혔고, 여기서 <b>네 번째 값</b>인 포트폴리오 응답을 그 줄에 세운다.
 *
 * <p>비노출은 {@code PortfolioPiiTest}가 따로 본다. 여기는 <b>있어야 할 것이 맞는지</b>다.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("seed")
class PortfolioControllerIT extends PostgresRedisContainers {

    private static final ObjectMapper JSON = new ObjectMapper();

    @Autowired
    private MockMvc mvc;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private RankingRefresher rankingRefresher;

    @Autowired
    private RankingService rankingService;

    @BeforeEach
    void refreshBoard() {
        // 순위는 ZSET에서 나온다. 다른 클래스가 점수를 흔들어 놓았을 수 있어 매번 맞춰 둔다.
        rankingRefresher.refreshAll();
    }

    private PenguinPrincipal as(String googleSub) {
        User user = userRepository.findByGoogleSub(googleSub).orElseThrow();
        OidcIdToken token = new OidcIdToken("t", Instant.now(), Instant.now().plusSeconds(3600),
                Map.of("sub", googleSub));
        var provider = new DefaultOidcUser(List.of(new SimpleGrantedAuthority("OIDC_USER")), token);
        return PenguinPrincipal.of(provider, user.getId(), user.getNickname());
    }

    private long userId(String googleSub) {
        return userRepository.findByGoogleSub(googleSub).map(User::getId).orElseThrow();
    }

    private JsonNode getJson(String path, String viewerSub) throws Exception {
        return JSON.readTree(mvc.perform(get(path).with(oidcLogin().oidcUser(as(viewerSub))))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
    }

    // ── 타인 열람 (FR-014) ─────────────────────────────────────────

    @Test
    @DisplayName("타인 포트폴리오에 닉네임·순위·확인율·보유 종목이 담긴다")
    void other_users_portfolio_carries_the_public_fields() throws Exception {
        long target = userId("mock-sub-1");

        JsonNode body = getJson("/api/users/" + target + "/portfolio", "mock-sub-2");

        assertThat(body.get("userId").asLong()).isEqualTo(target);
        assertThat(body.get("nickname").asText()).isEqualTo("penguin1");
        assertThat(body.get("rank").asInt())
                .as("순위는 랭킹과 같은 목록에서 나온다 — 포트폴리오가 따로 세지 않는다")
                .isEqualTo(rankingService.rankOf(target));
        assertThat(new BigDecimal(body.get("checkRatePct").asText()))
                .as("seed penguin1은 주문 3건 · saw 합 8 → 8/12")
                .isEqualByComparingTo("66.67");
        assertThat(body.get("holdings")).hasSize(2);       // NVDA · 삼성전자
        assertThat(body.get("isMe").asBoolean()).isFalse();
    }

    @Test
    @DisplayName("총 평가자산이 지갑 응답과 원 단위까지 같다 — NF-01의 네 번째 값")
    void total_asset_matches_the_wallet() throws Exception {
        long walletTotal = getJson("/api/wallet", "mock-sub-1").get("totalAssetKrw").asLong();

        JsonNode portfolio = getJson("/api/users/" + userId("mock-sub-1") + "/portfolio", "mock-sub-2");

        assertThat(portfolio.get("totalAssetKrw").asLong()).isEqualTo(walletTotal);
    }

    @Test
    @DisplayName("보유 비중 합과 현금 비중을 더하면 100%다 — 같은 총자산을 나눈 값이다")
    void weights_and_cash_ratio_add_up() throws Exception {
        JsonNode body = getJson("/api/users/" + userId("mock-sub-1") + "/portfolio", "mock-sub-2");

        BigDecimal sum = new BigDecimal(body.get("cashRatioPct").asText());
        for (JsonNode holding : body.get("holdings")) {
            sum = sum.add(new BigDecimal(holding.get("weightPct").asText()));
            assertThat(holding.get("company").get("industry").asText()).isNotBlank();
        }

        // 각 비중이 소수 2자리로 내려오므로 반올림 잔차가 몇 백분의 일 남을 수 있다
        assertThat(sum).isCloseTo(new BigDecimal("100"), org.assertj.core.data.Offset.offset(new BigDecimal("0.05")));
    }

    @Test
    @DisplayName("보유 종목이 없으면 현금 비중이 100%다 — 갓 가입한 사람의 화면")
    void cash_only_portfolio_is_all_cash() throws Exception {
        JsonNode body = getJson("/api/users/" + userId("mock-sub-2") + "/portfolio", "mock-sub-1");

        assertThat(body.get("holdings")).isEmpty();
        assertThat(new BigDecimal(body.get("cashRatioPct").asText())).isEqualByComparingTo("100.00");
        assertThat(body.get("checkRatePct").isNull())
                .as("주문 0건은 0%가 아니라 값이 없다")
                .isTrue();
    }

    // ── 라이벌 표시 (FR-013) ───────────────────────────────────────

    @Test
    @DisplayName("isRival은 보는 사람 기준이다 — seed penguin2 → penguin3만 참이다")
    void is_rival_is_relative_to_the_viewer() throws Exception {
        long penguin3 = userId("mock-sub-3");

        assertThat(getJson("/api/users/" + penguin3 + "/portfolio", "mock-sub-2").get("isRival").asBoolean())
                .as("seed가 penguin2 → penguin3을 등록해 뒀다")
                .isTrue();
        assertThat(getJson("/api/users/" + penguin3 + "/portfolio", "mock-sub-1").get("isRival").asBoolean())
                .as("penguin1은 등록하지 않았다 — 라이벌은 단방향이고 보는 사람 기준이다")
                .isFalse();
    }

    // ── me 별칭 (계약 UserIdOrMe) ──────────────────────────────────

    @Test
    @DisplayName("me와 내 id는 같은 응답을 준다 — 별칭이지 다른 자원이 아니다")
    void me_alias_matches_my_own_id() throws Exception {
        long me = userId("mock-sub-1");

        JsonNode byAlias = getJson("/api/users/me/portfolio", "mock-sub-1");
        JsonNode byId = getJson("/api/users/" + me + "/portfolio", "mock-sub-1");

        assertThat(byAlias.get("userId").asLong()).isEqualTo(me);
        assertThat(byAlias.get("isMe").asBoolean()).isTrue();
        assertThat(byId.get("isMe").asBoolean())
                .as("내 id를 타인 경로로 넣어도 나는 나다")
                .isTrue();
        assertThat(byAlias.get("totalAssetKrw")).isEqualTo(byId.get("totalAssetKrw"));
    }

    @Test
    @DisplayName("내 포트폴리오에서는 isRival이 참이 될 수 없다 — 자신은 라이벌이 아니다")
    void i_am_never_my_own_rival() throws Exception {
        assertThat(getJson("/api/users/me/portfolio", "mock-sub-2").get("isRival").asBoolean()).isFalse();
    }

    // ── 실패 (계약 401·404) ────────────────────────────────────────

    @Test
    @DisplayName("없는 사용자는 404 오류 계약이다")
    void missing_user_is_404() throws Exception {
        mvc.perform(get("/api/users/9999999/portfolio").with(oidcLogin().oidcUser(as("mock-sub-1"))))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("NOT_FOUND"))
                .andExpect(jsonPath("$.requestId").isNotEmpty());
    }

    @Test
    @DisplayName("숫자도 me도 아닌 경로 변수는 400 VALIDATION이다")
    void non_numeric_user_id_is_400() throws Exception {
        mvc.perform(get("/api/users/anybody/portfolio").with(oidcLogin().oidcUser(as("mock-sub-1"))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION"));
    }

    @Test
    @DisplayName("비로그인은 401이다 — 포트폴리오도 로그인 전용이다(FR-005)")
    void anonymous_is_401() throws Exception {
        mvc.perform(get("/api/users/1/portfolio"))
                .andExpect(status().isUnauthorized());
    }
}
