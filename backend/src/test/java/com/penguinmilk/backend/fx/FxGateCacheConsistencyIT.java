package com.penguinmilk.backend.fx;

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
import com.penguinmilk.backend.wallet.AssetValuationService;
import com.penguinmilk.backend.wallet.Wallet;
import com.penguinmilk.backend.wallet.WalletRepository;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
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

/**
 * T057 (FR-018, US2-5) — 환율 게이트의 결과는 최대 1시간 재사용되고, <b>그 안에서는 모든 지점이
 * 같은 값을 본다</b>. 화면마다 다른 환율을 보이면 "지갑에선 1,400원인데 종목 화면에선 1,380원"이
 * 되고, 그 순간 헌법 III(환율 단일 통과)은 말뿐이 된다.
 *
 * <p>지점 세 곳을 실제로 태운다 — 화면용 조회(GET /api/fx/usdkrw) · 지갑 응답(GET /api/wallet) ·
 * 랭킹·채점이 부르는 계산 함수(AssetValuationService). seed 프로파일로 현재가·환율 캐시를 채운다.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("seed")
class FxGateCacheConsistencyIT extends PostgresRedisContainers {

    @Autowired
    private MockMvc mvc;

    @Autowired
    private FxGate fxGate;

    @Autowired
    private AssetValuationService assetValuationService;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private WalletRepository walletRepository;

    @Autowired
    private StringRedisTemplate redis;

    @Autowired
    private JdbcTemplate jdbc;

    private final ObjectMapper json = new ObjectMapper();

    private List<Map<String, Object>> originalRates;

    @BeforeEach
    void captureRates() {
        originalRates = jdbc.queryForList("select as_of, rate, source from fx_rate");
    }

    @AfterEach
    void restoreRates() {
        jdbc.update("delete from fx_rate");
        for (Map<String, Object> row : originalRates) {
            jdbc.update("insert into fx_rate (as_of, rate, source) values (?, ?, ?)",
                    row.get("as_of"), row.get("rate"), row.get("source"));
        }
        redis.delete(List.of(FxCacheWarmer.KEY_CURRENT, FxCacheWarmer.KEY_LAST));
    }

    private void publishRate(String rate) {
        jdbc.update("delete from fx_rate");
        jdbc.update("insert into fx_rate (as_of, rate, source) values (?, ?, 'test')",
                java.sql.Timestamp.from(Instant.now()), new BigDecimal(rate));
    }

    /** penguin1 — NVDA(USD) 보유라 지갑 응답에 환율 스냅샷이 실린다. */
    private PenguinPrincipal penguin1() {
        User user = userRepository.findByGoogleSub("mock-sub-1").orElseThrow();
        OidcIdToken token = new OidcIdToken("provider-token", Instant.now(),
                Instant.now().plusSeconds(3600), Map.of("sub", "mock-sub-1"));
        var providerUser = new DefaultOidcUser(List.of(new SimpleGrantedAuthority("OIDC_USER")), token);
        return PenguinPrincipal.of(providerUser, user.getId(), user.getNickname());
    }

    private long penguin1WalletId() {
        User user = userRepository.findByGoogleSub("mock-sub-1").orElseThrow();
        return walletRepository.findByUserIdAndKind(user.getId(), Wallet.KIND_LIVE).orElseThrow().getId();
    }

    private JsonNode fxFrom(String path) throws Exception {
        String body = mvc.perform(get(path).with(oidcLogin().oidcUser(penguin1())))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        JsonNode root = json.readTree(body);
        return "/api/wallet".equals(path) ? root.get("fx") : root;
    }

    @Test
    void everyReadPointSeesTheSameRateAndAsOf() throws Exception {
        redis.delete(List.of(FxCacheWarmer.KEY_CURRENT, FxCacheWarmer.KEY_LAST));
        publishRate("1411.1100");

        JsonNode fromFxEndpoint = fxFrom("/api/fx/usdkrw");
        JsonNode fromWallet = fxFrom("/api/wallet");
        FxQuote fromValuation = assetValuationService.valuate(penguin1WalletId()).fx();

        assertThat(fromWallet).as("미국 종목을 보유한 지갑 응답에는 환율 스냅샷이 있어야 한다").isNotNull();
        assertThat(new BigDecimal(fromWallet.get("rate").asText()))
                .isEqualByComparingTo(new BigDecimal(fromFxEndpoint.get("rate").asText()));
        assertThat(fromWallet.get("asOf").asText()).isEqualTo(fromFxEndpoint.get("asOf").asText());

        assertThat(fromValuation.rate())
                .isEqualByComparingTo(new BigDecimal(fromFxEndpoint.get("rate").asText()));
        assertThat(fromValuation.asOf().toInstant())
                .isEqualTo(OffsetDateTime.parse(fromFxEndpoint.get("asOf").asText()).toInstant());
    }

    /** 원천이 갱신돼도 캐시 창 안에서는 값이 흔들리지 않는다 — 세 지점이 함께 예전 값을 본다. */
    @Test
    void newerRateInDbDoesNotLeakBeforeCacheExpires() throws Exception {
        redis.delete(List.of(FxCacheWarmer.KEY_CURRENT, FxCacheWarmer.KEY_LAST));
        publishRate("1300.0000");
        BigDecimal cached = fxGate.getUsdKrwRate().rate();

        publishRate("1500.0000");   // 007 수집기가 새 고시를 적재한 상황

        JsonNode fromFxEndpoint = fxFrom("/api/fx/usdkrw");
        JsonNode fromWallet = fxFrom("/api/wallet");
        FxQuote fromValuation = assetValuationService.valuate(penguin1WalletId()).fx();

        assertThat(cached).isEqualByComparingTo("1300.0000");
        assertThat(new BigDecimal(fromFxEndpoint.get("rate").asText())).isEqualByComparingTo(cached);
        assertThat(new BigDecimal(fromWallet.get("rate").asText())).isEqualByComparingTo(cached);
        assertThat(fromValuation.rate()).isEqualByComparingTo(cached);
    }

    /**
     * 성공값이 한 번도 없으면 503 FX_UNAVAILABLE — 계약 ②의 유일한 실패 응답이다(T053, FR-028 ②).
     * 게이트가 예외를 던지는 것과 엔드포인트가 계약대로 응답하는 것은 다른 이야기라 여기서 따로 본다:
     * 상태 코드·code·retryable·requestId가 공통 Error 형식으로 나가야 화면이 `다시 시도`를 그린다.
     */
    @Test
    void fxEndpointReturns503WhenNoRateEverExisted() throws Exception {
        jdbc.update("delete from fx_rate");
        redis.delete(List.of(FxCacheWarmer.KEY_CURRENT, FxCacheWarmer.KEY_LAST));

        mvc.perform(get("/api/fx/usdkrw"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.code").value("FX_UNAVAILABLE"))
                .andExpect(jsonPath("$.retryable").value(true))
                .andExpect(jsonPath("$.requestId").isNotEmpty());
    }
}
