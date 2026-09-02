package com.penguinmilk.backend.order;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.oidcLogin;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.penguinmilk.backend.auth.PenguinPrincipal;
import com.penguinmilk.backend.company.Company;
import com.penguinmilk.backend.company.CompanyRepository;
import com.penguinmilk.backend.support.FixedTradingClockConfig;
import com.penguinmilk.backend.support.MutableClock;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import com.penguinmilk.backend.user.UserRepository;
import com.penguinmilk.backend.wallet.AssetValuationService;
import com.penguinmilk.backend.wallet.Wallet;
import com.penguinmilk.backend.wallet.WalletRepository;
import jakarta.persistence.EntityManager;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.MediaType;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.core.oidc.OidcIdToken;
import org.springframework.security.oauth2.core.oidc.user.DefaultOidcUser;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.transaction.annotation.Transactional;

/**
 * NF-01 총 평가자산 항등식 — <b>머지 게이트</b>(헌법 IX, T039, FR-028, SC-012, F6).
 *
 * <p>{@code AssetValuationService.valuate(walletId).totalAssetKrw()}(= 004 랭킹 점수 재계산·007 FR-023이
 * 부를 같은 함수, 001 R-05)가 {@code 현금 + Σ(수량 × 현재가 × 환율)}을 원 단위로 만족하고,
 * 체결(수수료 차감) 전후로 유지되며, 환율이 바뀌면 미국 포지션 평가액이 함께 움직인다.
 * 매매 비용은 {@code cash_krw}에서만 빠져 이 항등식에 제3항이 없다(data-model.md §3·§4).
 *
 * <p>{@code seed/R__006_users.sql} {@code penguin1}(NVDA 3주 · 삼성전자 20주) 픽스처 —
 * 001 NF-01 테스트와 같은 값. Redis 현재가·{@code fx_rate}는 테스트에서 고정한다.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("seed")
@Import(FixedTradingClockConfig.class)
@Transactional
class NfConsistencyIT extends PostgresRedisContainers {

    private static final String NVDA_PRICE = "200.0000";
    private static final String SAMSUNG_PRICE = "71200.0000";
    private static final BigDecimal SEED_FX = new BigDecimal("1384.2"); // seed/R__002_calendar_fx.sql

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private MutableClock clock;
    @Autowired private StringRedisTemplate redis;
    @Autowired private EntityManager em;
    @Autowired private AssetValuationService assetValuationService;
    @Autowired private CompanyRepository companyRepository;
    @Autowired private WalletRepository walletRepository;
    @Autowired private UserRepository userRepository;

    private long samsungId;
    private long penguin1Id;
    private long penguin1WalletId;

    @BeforeEach
    void setUp() {
        clock.set(FixedTradingClockConfig.KR_TRADING_11AM);
        clearFxCache();   // 001 US2가 환율에 1시간 캐시를 붙였다 — 테스트 간 값이 새지 않게 비운다(FR-018)
        long epoch = OffsetDateTime.parse(FixedTradingClockConfig.KR_TRADING_11AM).toInstant().getEpochSecond();

        samsungId = companyRepository.findByIndustryAndMarketOrderByCode("semiconductor", "KR").stream()
                .filter(c -> c.getCode().equals("005930")).findFirst().orElseThrow().getId();

        redis.opsForValue().set("price:US:NVDA", NVDA_PRICE + "|190.0000|" + epoch);
        redis.opsForValue().set("price:KR:005930", SAMSUNG_PRICE + "|70000.0000|" + epoch);

        penguin1Id = userRepository.findByGoogleSub("mock-sub-1").orElseThrow().getId();
        penguin1WalletId = walletRepository.findByUserIdAndKind(penguin1Id, Wallet.KIND_LIVE).orElseThrow().getId();
    }

    /** 환율 게이트는 fx:usdkrw(1h)·fx:usdkrw:last를 본다. fx_rate만 바꾸면 캐시가 옛 값을 계속 낸다. */
    private void clearFxCache() {
        redis.delete(java.util.List.of("fx:usdkrw", "fx:usdkrw:last"));
    }

    @Test
    void total_asset_equals_cash_plus_valued_positions() {
        // seed: 현금 4,500,000 · NVDA 3주 · 삼성전자 20주 · fx_rate 1행 1,384.2
        var v = assetValuationService.valuate(penguin1WalletId);

        long stock = new BigDecimal(NVDA_PRICE).multiply(BigDecimal.valueOf(3)).multiply(SEED_FX)
                .add(new BigDecimal(SAMSUNG_PRICE).multiply(BigDecimal.valueOf(20)))
                .setScale(0, RoundingMode.HALF_UP).longValueExact();

        assertThat(v.cashKrw()).isEqualTo(4_500_000L);
        assertThat(v.stockKrw()).isEqualTo(stock);                       // 2,254,520
        assertThat(v.totalAssetKrw()).isEqualTo(4_500_000L + stock);     // 6,754,520
    }

    @Test
    void identity_holds_after_a_buy_total_drops_by_exactly_the_commission() throws Exception {
        long before = assetValuationService.valuate(penguin1WalletId).totalAssetKrw();

        // penguin1 국내 3주 추가 매수 @ 71,200 (수수료만 현금에서 순유출)
        String clientOrderId = objectMapper.readTree(mvc.perform(post("/api/orders/preview")
                        .with(penguin1()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"companyId\":" + samsungId + ",\"side\":\"buy\",\"qty\":3}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString())
                .get("clientOrderId").asText();
        mvc.perform(post("/api/orders").with(penguin1()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"companyId\":" + samsungId + ",\"side\":\"buy\",\"qty\":3,\"clientOrderId\":\""
                                + clientOrderId
                                + "\",\"saw\":{\"news\":false,\"chart\":false,\"volume\":false,\"fin\":false}}"))
                .andExpect(status().isCreated());

        long after = assetValuationService.valuate(penguin1WalletId).totalAssetKrw();
        long feeKrw = TradingCost.of("buy", "KRW", new BigDecimal(SAMSUNG_PRICE), 3, BigDecimal.ONE).feeKrw();

        assertThat(before - after).isEqualTo(feeKrw); // 총자산은 위탁수수료만큼만 감소
    }

    @Test
    void total_asset_moves_with_fx_rate_for_the_us_position() {
        long before = assetValuationService.valuate(penguin1WalletId).totalAssetKrw();

        // 더 최신 고시 1행 — RedisFxGate가 캐시 미스 후 fx_rate 최신 행으로 이 값을 본다
        em.createNativeQuery("INSERT INTO fx_rate (as_of, rate, source) VALUES (:asOf, :rate, 'test')")
                .setParameter("asOf", OffsetDateTime.now().plusDays(1))
                .setParameter("rate", new BigDecimal("1400.0000"))
                .executeUpdate();
        em.clear();
        clearFxCache();   // 새 고시를 게이트가 보게 한다 — 안 비우면 1시간 캐시가 옛 값을 계속 낸다

        long after = assetValuationService.valuate(penguin1WalletId).totalAssetKrw();

        // NVDA 3주만 환율에 노출 — Δ = 200 × 3 × (1400 − 1384.2) = 9,480
        long expectedDelta = new BigDecimal(NVDA_PRICE).multiply(BigDecimal.valueOf(3))
                .multiply(new BigDecimal("1400.0").subtract(SEED_FX))
                .setScale(0, RoundingMode.HALF_UP).longValueExact();

        assertThat(after - before).isEqualTo(expectedDelta);
    }

    /**
     * 엔드포인트와 함수가 같은 수를 낸다(T055, F6) — 헤더·지갑 화면이 부르는 {@code GET /api/wallet}과
     * 004 랭킹이 부르는 {@code valuate()}가 갈라지면 "내 자산"이 보는 곳마다 달라진다.
     * 004가 랭킹을 다시 계산할 때 대조할 기준도 이 항등식이다(FR-028).
     */
    @Test
    void wallet_endpoint_reports_the_same_numbers_as_the_valuation_function() throws Exception {
        var v = assetValuationService.valuate(penguin1WalletId);

        JsonNode body = objectMapper.readTree(mvc.perform(get("/api/wallet").with(penguin1()))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());

        assertThat(body.get("totalAssetKrw").asLong()).isEqualTo(v.totalAssetKrw());
        assertThat(body.get("cashKrw").asLong()).isEqualTo(v.cashKrw());
        assertThat(body.get("stockKrw").asLong()).isEqualTo(v.stockKrw());
        assertThat(body.get("pnlKrw").asLong()).isEqualTo(v.pnlKrw());
        // 화면 덧셈도 응답 안에서 성립한다 — 손익 분해는 표시용이 아니라 같은 수의 쪼갬이다(FR-013)
        assertThat(body.get("priceEffectKrw").asLong() + body.get("fxEffectKrw").asLong())
                .isEqualTo(body.get("pnlKrw").asLong());
    }

    private RequestPostProcessor penguin1() {
        OidcIdToken token = new OidcIdToken("t", Instant.now(), Instant.now().plusSeconds(3600),
                Map.of("sub", "mock-sub-1"));
        var provider = new DefaultOidcUser(List.of(new SimpleGrantedAuthority("OIDC_USER")), token);
        return oidcLogin().oidcUser(PenguinPrincipal.of(provider, penguin1Id, "penguin1"));
    }
}
