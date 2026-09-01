package com.penguinmilk.backend.order;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.oidcLogin;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.penguinmilk.backend.auth.PenguinPrincipal;
import com.penguinmilk.backend.company.Company;
import com.penguinmilk.backend.company.CompanyRepository;
import com.penguinmilk.backend.support.FixedTradingClockConfig;
import com.penguinmilk.backend.support.MutableClock;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import com.penguinmilk.backend.user.UserRepository;
import com.penguinmilk.backend.wallet.Wallet;
import com.penguinmilk.backend.wallet.WalletRepository;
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
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.transaction.annotation.Transactional;

/**
 * spec Edge Cases 모음(T068, Phase 9). 각 스토리 테스트가 다루지 않는 <b>경계·비정상 입력</b>만 여기 둔다.
 *
 * <p>확인 다이얼로그 중 장 마감·현금 소진(둘 다 {@code 409})은 이미 {@code OrderServiceIT}가
 * 확정 경로로 덮는다 — 여기서는 그 밖의 것:
 * 현재가 실패({@code 503}) · 소수점/0 수량({@code 400}) · 매도 총 입금액 ≤ 0 · 원 단위 미만 비용.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("seed")
@Import(FixedTradingClockConfig.class)
@Transactional
class OrderEdgeCaseIT extends PostgresRedisContainers {

    private static final String SAMSUNG_KEY = "price:KR:005930";

    @Autowired private MockMvc mvc;
    @Autowired private MutableClock clock;
    @Autowired private StringRedisTemplate redis;
    @Autowired private CompanyRepository companyRepository;
    @Autowired private WalletRepository walletRepository;
    @Autowired private UserRepository userRepository;

    private long samsungId;
    private long penguin1Id;
    private long penguin2Id;
    private long penguin2WalletId;
    private long epoch;

    @BeforeEach
    void setUp() {
        clock.set(FixedTradingClockConfig.KR_TRADING_11AM);
        epoch = OffsetDateTime.parse(FixedTradingClockConfig.KR_TRADING_11AM).toInstant().getEpochSecond();

        Company samsung = companyRepository.findByIndustryAndMarketOrderByCode("semiconductor", "KR").stream()
                .filter(c -> c.getCode().equals("005930")).findFirst().orElseThrow();
        samsungId = samsung.getId();
        setPrice("71200.0000");

        penguin1Id = userRepository.findByGoogleSub("mock-sub-1").orElseThrow().getId();
        penguin2Id = userRepository.findByGoogleSub("mock-sub-2").orElseThrow().getId();
        penguin2WalletId = walletRepository.findByUserIdAndKind(penguin2Id, Wallet.KIND_LIVE).orElseThrow().getId();
    }

    // ── 현재가 조회 실패 → 503 (retryable) ─────────────────────────

    @Test
    void missing_quote_returns_503_quote_unavailable() throws Exception {
        redis.delete(SAMSUNG_KEY);

        mvc.perform(preview(penguin2(), "buy", "3"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.code").value("QUOTE_UNAVAILABLE"))
                .andExpect(jsonPath("$.retryable").value(true));
    }

    // ── 수량 검증 → 400 VALIDATION ─────────────────────────────────

    @Test
    void fractional_qty_is_rejected_not_truncated() throws Exception {
        // Jackson 기본값(ACCEPT_FLOAT_AS_INT)이면 1.5가 1로 잘려 조용히 체결된다.
        // application.yml에서 꺼 두었으므로 바인딩 단계에서 거부되어야 한다.
        mvc.perform(preview(penguin2(), "buy", "1.5"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION"));

        // 잘려서 체결되지 않았다 — 현금 그대로
        assertThat(walletRepository.findById(penguin2WalletId).orElseThrow().getCashKrw())
                .isEqualTo(10_000_000L);
    }

    @Test
    void qty_below_one_is_rejected() throws Exception {
        // 스테퍼 하한 1 — 서버도 같은 하한을 지킨다(@Min(1))
        mvc.perform(preview(penguin2(), "buy", "0"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION"));
        mvc.perform(preview(penguin2(), "buy", "-3"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION"));
    }

    // ── 매도 총 입금액 ≤ 0 → 거부 ──────────────────────────────────

    @Test
    void sell_is_rejected_when_proceeds_would_not_be_positive() throws Exception {
        setPrice("0.0000"); // 현재가 결측/0 — 비용을 빼면 총 입금액이 0 이하

        mvc.perform(preview(penguin1(), "sell", "5")) // penguin1은 삼성 20주 보유
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION"));
    }

    // ── 비용이 원 단위 미만 → ₩0, 차감 0 ──────────────────────────

    @Test
    void sub_won_fee_is_reported_as_zero_and_not_deducted() throws Exception {
        setPrice("1000.0000"); // 1,000 × 0.015% = 0.15 → ₩0

        mvc.perform(preview(penguin2(), "buy", "1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.amountKrw").value(1_000))
                .andExpect(jsonPath("$.feeKrw").value(0))
                .andExpect(jsonPath("$.settleKrw").value(1_000))     // 수수료가 붙지 않았다
                .andExpect(jsonPath("$.cashAfterKrw").value(9_999_000));
    }

    // ── helpers ───────────────────────────────────────────────────

    private void setPrice(String close) {
        redis.opsForValue().set(SAMSUNG_KEY, close + "|70000.0000|" + epoch);
    }

    /** {@code qty}를 문자열로 받아 소수·음수 같은 <b>비정상 JSON</b>도 그대로 보낼 수 있게 한다. */
    private MockHttpServletRequestBuilder preview(RequestPostProcessor who, String side, String qty) {
        return post("/api/orders/preview").with(who).with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"companyId\":" + samsungId + ",\"side\":\"" + side + "\",\"qty\":" + qty + "}");
    }

    private RequestPostProcessor penguin1() {
        return login("mock-sub-1", penguin1Id, "penguin1");
    }

    private RequestPostProcessor penguin2() {
        return login("mock-sub-2", penguin2Id, "penguin2");
    }

    private static RequestPostProcessor login(String sub, long userId, String nickname) {
        OidcIdToken token = new OidcIdToken("t", Instant.now(), Instant.now().plusSeconds(3600),
                Map.of("sub", sub));
        var provider = new DefaultOidcUser(List.of(new SimpleGrantedAuthority("OIDC_USER")), token);
        return oidcLogin().oidcUser(PenguinPrincipal.of(provider, userId, nickname));
    }
}
