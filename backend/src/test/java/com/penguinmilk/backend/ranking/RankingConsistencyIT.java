package com.penguinmilk.backend.ranking;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.oidcLogin;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.penguinmilk.backend.auth.PenguinPrincipal;
import com.penguinmilk.backend.company.CompanyRepository;
import com.penguinmilk.backend.fx.FxCacheWarmer;
import com.penguinmilk.backend.support.FixedTradingClockConfig;
import com.penguinmilk.backend.support.MutableClock;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import com.penguinmilk.backend.user.User;
import com.penguinmilk.backend.user.UserRepository;
import com.penguinmilk.backend.wallet.Wallet;
import com.penguinmilk.backend.wallet.WalletRepository;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.core.oidc.OidcIdToken;
import org.springframework.security.oauth2.core.oidc.user.DefaultOidcUser;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.transaction.AfterTransaction;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

/**
 * <b>NF-01 — 이 테스트가 빨간불이면 머지하지 않는다</b> (004 FR-008, SC-002, 헌법 IX, 008 FR-016).
 *
 * <p>랭킹의 내 총 평가자산과 지갑의 총 평가자산이 <b>원 단위까지</b> 같아야 한다. 몇 원이라도
 * 다르면 "내 자산은 1,000만인데 랭킹에는 999만"이 되고, 그건 이 서비스에서 신뢰를 가장 크게
 * 깎는 종류의 버그다. 001 {@code Nf01FxConsistencyIT}가 지갑↔ZSET을 굳혔고, 여기서는
 * <b>HTTP 응답까지</b> 같은 값인지 본다 — 계산이 맞아도 응답 조립에서 어긋날 수 있다.
 *
 * <p>포트폴리오 응답은 US4에서 이 단언에 더한다.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("seed")
@Import(FixedTradingClockConfig.class)   // 실제 체결에는 장중 시각이 필요하다(003 관례)
class RankingConsistencyIT extends PostgresRedisContainers {

    private static final ObjectMapper JSON = new ObjectMapper();
    private static final String PENGUIN1 = "mock-sub-1";

    @Autowired
    private MockMvc mvc;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private WalletRepository walletRepository;

    @Autowired
    private RankingBoard rankingBoard;

    @Autowired
    private RankingRefresher rankingRefresher;

    @Autowired
    private StringRedisTemplate redis;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private CompanyRepository companyRepository;

    @Autowired
    private MutableClock clock;

    private List<Map<String, Object>> originalRates;
    private Map<String, String> originalPrices;

    @BeforeEach
    void captureRates() {
        originalRates = jdbc.queryForList("select as_of, rate, source from fx_rate");
        originalPrices = capturePrices(redis);
    }

    @AfterEach
    void restoreRates() {
        restorePrices(redis, originalPrices);
        jdbc.update("delete from fx_rate");
        for (Map<String, Object> row : originalRates) {
            jdbc.update("insert into fx_rate (as_of, rate, source) values (?, ?, ?)",
                    row.get("as_of"), row.get("rate"), row.get("source"));
        }
        redis.delete(List.of(FxCacheWarmer.KEY_CURRENT, FxCacheWarmer.KEY_LAST));
        rankingRefresher.refreshAll();
    }

    // ── 도우미 ─────────────────────────────────────────────────────

    /** 환율을 못 박고 캐시를 비운 뒤 전체를 다시 계산한다. 캐시를 남기면 새 값이 게이트를 못 지난다. */
    private void fixRateAndRefresh(String rate) {
        jdbc.update("delete from fx_rate");
        jdbc.update("insert into fx_rate (as_of, rate, source) values (?, ?, 'test')",
                java.sql.Timestamp.from(OffsetDateTime.now().toInstant()), new BigDecimal(rate));
        redis.delete(List.of(FxCacheWarmer.KEY_CURRENT, FxCacheWarmer.KEY_LAST));
        rankingRefresher.refreshAll();
    }

    private PenguinPrincipal as(String googleSub) {
        User user = userRepository.findByGoogleSub(googleSub).orElseThrow();
        OidcIdToken token = new OidcIdToken("provider-token", Instant.now(), Instant.now().plusSeconds(3600),
                Map.of("sub", googleSub));
        var providerUser = new DefaultOidcUser(List.of(new SimpleGrantedAuthority("OIDC_USER")), token);
        return PenguinPrincipal.of(providerUser, user.getId(), user.getNickname());
    }

    private JsonNode getJson(String path, String googleSub) throws Exception {
        String body = mvc.perform(get(path).with(oidcLogin().oidcUser(as(googleSub))))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return JSON.readTree(body);
    }

    private long walletTotal(String googleSub) throws Exception {
        return getJson("/api/wallet", googleSub).get("totalAssetKrw").asLong();
    }

    private long rankingTotal(String googleSub) throws Exception {
        return getJson("/api/ranking", googleSub).get("me").get("totalAssetKrw").asLong();
    }

    private long zsetScore(String googleSub) {
        long userId = userRepository.findByGoogleSub(googleSub).map(User::getId).orElseThrow();
        return rankingBoard.score(userId).orElseThrow(() -> new AssertionError("ZSET에 점수가 없다"));
    }

    // ── 일치 (FR-008, SC-002) ──────────────────────────────────────

    @Test
    @DisplayName("지갑 · 랭킹 응답 · ZSET 점수가 원 단위까지 같다 — penguin1은 미국·국내가 섞인 지갑")
    void wallet_ranking_and_zset_agree_to_the_won() throws Exception {
        fixRateAndRefresh("1400.0000");

        long wallet = walletTotal(PENGUIN1);
        long ranking = rankingTotal(PENGUIN1);
        long zset = zsetScore(PENGUIN1);

        assertThat(ranking).as("랭킹 응답이 지갑과 원 단위까지 같다").isEqualTo(wallet);
        assertThat(zset).as("ZSET 점수도 같은 값이다 — 응답 조립에서 어긋나지 않았다").isEqualTo(wallet);
    }

    @Test
    @DisplayName("환율이 바뀌면 지갑과 랭킹이 함께 움직인다 — 한쪽만 갱신되는 것이 NF-01이 막는 사고다")
    void both_move_together_when_rate_changes() throws Exception {
        fixRateAndRefresh("1300.0000");
        long walletLow = walletTotal(PENGUIN1);
        assertThat(rankingTotal(PENGUIN1)).isEqualTo(walletLow);

        fixRateAndRefresh("1500.0000");
        long walletHigh = walletTotal(PENGUIN1);

        assertThat(rankingTotal(PENGUIN1)).isEqualTo(walletHigh);
        assertThat(walletHigh).as("환율이 오르면 미국 종목 평가액도 오른다").isGreaterThan(walletLow);
    }

    @Test
    @DisplayName("국내 종목만 보유하면 환율과 무관하다 — penguin3(현대차)·penguin2(현금만)")
    void domestic_only_is_unaffected_by_rate() throws Exception {
        fixRateAndRefresh("1300.0000");
        long domesticLow = walletTotal("mock-sub-3");
        long cashOnlyLow = walletTotal("mock-sub-2");

        fixRateAndRefresh("1500.0000");

        assertThat(walletTotal("mock-sub-3")).isEqualTo(domesticLow);
        assertThat(walletTotal("mock-sub-2")).isEqualTo(cashOnlyLow);
        assertThat(rankingTotal("mock-sub-3")).isEqualTo(domesticLow);
    }

    @Test
    @DisplayName("현재가가 움직이면 그 종목 보유자만 바뀐다 (FR-006)")
    void price_change_moves_holders_only() throws Exception {
        fixRateAndRefresh("1400.0000");
        long holderBefore = walletTotal(PENGUIN1);          // NVDA 보유
        long nonHolderBefore = walletTotal("mock-sub-2");    // 현금만

        // SeedRunner가 넣은 형식: "price|prevClose|asOfEpochSeconds"
        redis.opsForValue().set("price:US:NVDA", "300.0000|180.5000|"
                + Instant.now().getEpochSecond());
        rankingRefresher.refreshAll();

        assertThat(walletTotal(PENGUIN1)).as("보유자는 움직인다").isNotEqualTo(holderBefore);
        assertThat(walletTotal("mock-sub-2")).as("비보유자는 그대로다").isEqualTo(nonHolderBefore);
        assertThat(rankingTotal(PENGUIN1)).isEqualTo(walletTotal(PENGUIN1));
    }

    // ── 체결 직후 (R-01) ───────────────────────────────────────────

    @Test
    @DisplayName("점수를 손으로 흔들어도 조회가 지갑과 맞춰 준다 — 체결 직후 갱신이 닫는 창")
    void ranking_catches_up_with_the_wallet() throws Exception {
        fixRateAndRefresh("1400.0000");
        long userId = userRepository.findByGoogleSub(PENGUIN1).map(User::getId).orElseThrow();
        long wallet = walletTotal(PENGUIN1);

        // 007 스트림이 내 종목을 아직 재계산하지 않은 상태를 흉내 낸다(점수만 낡음)
        rankingBoard.put(userId, wallet - 999_999L);
        assertThat(zsetScore(PENGUIN1)).isNotEqualTo(wallet);

        rankingRefresher.refresh(userId);

        assertThat(zsetScore(PENGUIN1)).isEqualTo(wallet);
        assertThat(rankingTotal(PENGUIN1)).isEqualTo(wallet);
    }

    // ── 체결 직후 (R-01, T033) ─────────────────────────────────────

    /**
     * <b>T033이 만드는 값을 여기서 본다.</b> {@code OrderService.place()}에 더한 한 줄이 없으면
     * 체결 직후 랭킹은 매수 전 점수를 들고 있고, 다음 정각까지 "내 자산과 랭킹이 다른" 창이 열린다.
     *
     * <p>{@code @Transactional}로 주문을 되돌린다 — 컨테이너가 싱글턴이라 커밋해 버리면 seed 지갑
     * 절대값을 단언하는 003 {@code NfConsistencyIT}가 실행 순서에 따라 깨진다. ZSET은 트랜잭션
     * 밖이므로 {@link #repairBoardAfterRollback()}이 롤백 뒤에 다시 맞춘다.
     */
    @Test
    @Transactional
    @DisplayName("실제 매수가 체결되면 랭킹 점수가 즉시 지갑을 따라온다 — 003 place()의 한 줄")
    void a_real_buy_keeps_ranking_in_step() throws Exception {
        clock.set(FixedTradingClockConfig.KR_TRADING_11AM);
        long samsungId = companyRepository.findByIndustryAndMarketOrderByCode("semiconductor", "KR").stream()
                .filter(c -> c.getCode().equals("005930")).findFirst().orElseThrow().getId();
        long before = walletTotal(PENGUIN1);

        String clientOrderId = JSON.readTree(mvc.perform(post("/api/orders/preview")
                        .with(oidcLogin().oidcUser(as(PENGUIN1))).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"companyId\":" + samsungId + ",\"side\":\"buy\",\"qty\":3}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString())
                .get("clientOrderId").asText();

        mvc.perform(post("/api/orders")
                        .with(oidcLogin().oidcUser(as(PENGUIN1))).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"companyId\":" + samsungId + ",\"side\":\"buy\",\"qty\":3,"
                                + "\"clientOrderId\":\"" + clientOrderId + "\","
                                + "\"saw\":{\"news\":false,\"chart\":false,\"volume\":false,\"fin\":false}}"))
                .andExpect(status().isCreated());

        long after = walletTotal(PENGUIN1);

        assertThat(after).as("총자산은 위탁수수료만큼 줄어든다").isLessThan(before);
        assertThat(zsetScore(PENGUIN1))
                .as("체결 직후 갱신이 없으면 여기서 before가 나온다 — 그것이 NF-01 위반이다")
                .isEqualTo(after);
        assertThat(rankingTotal(PENGUIN1)).isEqualTo(after);
    }

    /** 롤백은 DB만 되돌린다. ZSET은 트랜잭션 밖이라 되돌아온 DB 기준으로 다시 계산해 준다. */
    @AfterTransaction
    void repairBoardAfterRollback() {
        rankingRefresher.refreshAll();
    }

    @Test
    @DisplayName("총 평가자산은 현금 + Σ(수량 × 현재가 × 환율) 하나의 정의다 — 랭킹이 따로 계산하지 않는다")
    void ranking_does_not_recompute_the_definition() throws Exception {
        fixRateAndRefresh("1400.0000");
        Wallet wallet = walletRepository
                .findByUserIdAndKind(userRepository.findByGoogleSub(PENGUIN1).orElseThrow().getId(),
                        Wallet.KIND_LIVE)
                .orElseThrow();

        // 현금만 직접 바꾸고 재계산하면, 랭킹 점수도 정확히 그만큼 움직여야 한다
        long before = zsetScore(PENGUIN1);
        jdbc.update("update wallet set cash_krw = cash_krw + 1234 where id = ?", wallet.getId());
        rankingRefresher.refresh(wallet.getUserId());

        assertThat(zsetScore(PENGUIN1)).isEqualTo(before + 1234);
        assertThat(rankingTotal(PENGUIN1)).isEqualTo(walletTotal(PENGUIN1));

        jdbc.update("update wallet set cash_krw = cash_krw - 1234 where id = ?", wallet.getId());
        rankingRefresher.refresh(wallet.getUserId());
    }
}
