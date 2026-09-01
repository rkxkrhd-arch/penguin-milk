package com.penguinmilk.backend.order;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.oidcLogin;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.penguinmilk.backend.auth.PenguinPrincipal;
import com.penguinmilk.backend.company.Company;
import com.penguinmilk.backend.company.CompanyRepository;
import com.penguinmilk.backend.support.FixedTradingClockConfig;
import com.penguinmilk.backend.support.MutableClock;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import com.penguinmilk.backend.user.UserRepository;
import com.penguinmilk.backend.wallet.OrderRepository;
import com.penguinmilk.backend.wallet.Position;
import com.penguinmilk.backend.wallet.PositionRepository;
import com.penguinmilk.backend.wallet.Wallet;
import com.penguinmilk.backend.wallet.WalletRepository;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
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
 * 돈 경로 선행 통합 테스트(헌법 IX, R-14, T022) — Testcontainers PostgreSQL·Redis + seed 픽스처.
 * FR-002·006·008, quickstart 시나리오 1. 국내 즉시 전량 체결의 원자성·확정 시점 재검사·멱등.
 *
 * <p>미국 환율({@code orders.fx_rate}·stale·{@code FX_UNAVAILABLE})은 US2(T038), 매도·{@code @Lock}
 * 동시 경합은 US4(T051) — 그 스토리 테스트가 더한다.
 *
 * <p>{@code @Transactional} — 각 테스트가 롤백된다(seed 픽스처를 원상 복구). Redis·{@link MutableClock}은
 * 트랜잭션 밖이라 {@code @BeforeEach}에서 되돌린다.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("seed")
@Import(FixedTradingClockConfig.class)
@Transactional
class OrderServiceIT extends PostgresRedisContainers {

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private MutableClock clock;
    @Autowired private StringRedisTemplate redis;
    @Autowired private CompanyRepository companyRepository;
    @Autowired private WalletRepository walletRepository;
    @Autowired private PositionRepository positionRepository;
    @Autowired private OrderRepository orderRepository;
    @Autowired private UserRepository userRepository;

    private long samsungId;
    private long penguin2Id;
    private long penguin2WalletId;

    @BeforeEach
    void setUp() {
        clock.set(FixedTradingClockConfig.KR_TRADING_11AM);
        Instant asOf = OffsetDateTime.parse(FixedTradingClockConfig.KR_TRADING_11AM).toInstant();

        Company samsung = companyRepository.findByIndustryAndMarketOrderByCode("semiconductor", "KR").stream()
                .filter(c -> c.getCode().equals("005930")).findFirst().orElseThrow();
        samsungId = samsung.getId();
        // 현재가를 고정해 검산을 결정적으로: 71,200 (전일 70,000)
        redis.opsForValue().set("price:KR:005930", "71200.0000|70000.0000|" + asOf.getEpochSecond());

        penguin2Id = userRepository.findByGoogleSub("mock-sub-2").orElseThrow().getId();
        penguin2WalletId = walletRepository.findByUserIdAndKind(penguin2Id, Wallet.KIND_LIVE).orElseThrow().getId();
    }

    // ── quickstart 시나리오 1: 국내 3주 매수 ────────────────────────

    @Test
    void preview_then_confirm_executes_atomically() throws Exception {
        var preview = objectMapper.readTree(mvc.perform(post("/api/orders/preview")
                        .with(penguin2()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(previewBody(3)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.amountKrw").value(213_600))
                .andExpect(jsonPath("$.feeKrw").value(32))
                .andExpect(jsonPath("$.taxKrw").value(0))
                .andExpect(jsonPath("$.settleKrw").value(213_632))
                .andExpect(jsonPath("$.cashAfterKrw").value(9_786_368))
                .andExpect(jsonPath("$.fx", nullValue()))
                .andExpect(jsonPath("$.marketInfo.length()").value(3))
                .andReturn().getResponse().getContentAsString());
        String clientOrderId = preview.get("clientOrderId").asText();

        mvc.perform(post("/api/orders")
                        .with(penguin2()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(confirmBody(clientOrderId, 3)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.cashAfterKrw").value(9_786_368))
                .andExpect(jsonPath("$.qtyBefore").value(0))
                .andExpect(jsonPath("$.qtyAfter").value(3))
                .andExpect(jsonPath("$.saw.news").value(true))
                .andExpect(jsonPath("$.saw.fin").value(false))
                .andExpect(jsonPath("$.fx", nullValue()))
                .andExpect(jsonPath("$.cutIn", nullValue()));

        // wallet·position·orders가 원자적으로 갱신됐다
        assertThat(walletRepository.findById(penguin2WalletId).orElseThrow().getCashKrw())
                .isEqualTo(9_786_368L);
        assertThat(positionRepository.findByWalletIdAndCompanyId(penguin2WalletId, samsungId)
                .map(Position::getQty).orElseThrow()).isEqualTo(3);
        assertThat(orderRepository.findByClientOrderId(UUID.fromString(clientOrderId))).isPresent();
    }

    @Test
    void preview_rejects_when_total_withdrawal_exceeds_available_cash() throws Exception {
        // 141주 × 71,200 = 10,039,200 > 10,000,000
        mvc.perform(post("/api/orders/preview")
                        .with(penguin2()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(previewBody(141)))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("INSUFFICIENT_CASH"));

        assertThat(walletRepository.findById(penguin2WalletId).orElseThrow().getCashKrw())
                .isEqualTo(10_000_000L);
    }

    @Test
    void confirm_time_recheck_rejects_and_rolls_back_when_cash_drained_meanwhile() throws Exception {
        String clientOrderId = objectMapper.readTree(mvc.perform(post("/api/orders/preview")
                        .with(penguin2()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(previewBody(3)))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString())
                .get("clientOrderId").asText();

        // 확인 다이얼로그가 떠 있는 동안 다른 창에서 현금을 거의 다 쓴 상황 — 잔액 1,000원
        Wallet wallet = walletRepository.findById(penguin2WalletId).orElseThrow();
        wallet.applyBuy(9_999_000L);
        walletRepository.save(wallet);

        mvc.perform(post("/api/orders")
                        .with(penguin2()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(confirmBody(clientOrderId, 3)))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("INSUFFICIENT_CASH"));

        // 부분 갱신 없이 롤백 — 현금 그대로, 주문·포지션 없음
        assertThat(walletRepository.findById(penguin2WalletId).orElseThrow().getCashKrw()).isEqualTo(1_000L);
        assertThat(orderRepository.findByClientOrderId(UUID.fromString(clientOrderId))).isEmpty();
        assertThat(positionRepository.findByWalletIdAndCompanyId(penguin2WalletId, samsungId)).isEmpty();
    }

    @Test
    void confirm_rejects_when_market_closed_during_confirm_dialog() throws Exception {
        String clientOrderId = objectMapper.readTree(mvc.perform(post("/api/orders/preview")
                        .with(penguin2()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(previewBody(3)))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString())
                .get("clientOrderId").asText();

        clock.set("2026-08-31T20:00:00+09:00"); // 15:30 마감 이후

        mvc.perform(post("/api/orders")
                        .with(penguin2()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(confirmBody(clientOrderId, 3)))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("MARKET_CLOSED"));

        assertThat(orderRepository.findByClientOrderId(UUID.fromString(clientOrderId))).isEmpty();
    }

    // ── 멱등: 같은 clientOrderId 재도착 시 이중 체결 없음 ─────────────

    @Test
    void repeated_confirm_with_same_client_order_id_does_not_execute_twice() throws Exception {
        String clientOrderId = objectMapper.readTree(mvc.perform(post("/api/orders/preview")
                        .with(penguin2()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(previewBody(3)))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString())
                .get("clientOrderId").asText();

        mvc.perform(post("/api/orders").with(penguin2()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content(confirmBody(clientOrderId, 3)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.cashAfterKrw").value(9_786_368));

        // 재도착 — 체결 없이 원래 결과를 200으로
        mvc.perform(post("/api/orders").with(penguin2()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content(confirmBody(clientOrderId, 3)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.cashAfterKrw").value(9_786_368))
                .andExpect(jsonPath("$.qtyAfter").value(3));

        assertThat(walletRepository.findById(penguin2WalletId).orElseThrow().getCashKrw())
                .isEqualTo(9_786_368L); // 두 번 빠지지 않았다
        assertThat(positionRepository.findByWalletIdAndCompanyId(penguin2WalletId, samsungId)
                .map(Position::getQty).orElseThrow()).isEqualTo(3);
        assertThat(orderRepository.findByUserIdOrderByExecutedAtDesc(penguin2Id,
                org.springframework.data.domain.Pageable.ofSize(10))).hasSize(1);
    }

    // ── helpers ───────────────────────────────────────────────────

    private RequestPostProcessor penguin2() {
        OidcIdToken token = new OidcIdToken("t", Instant.now(), Instant.now().plusSeconds(3600),
                Map.of("sub", "mock-sub-2"));
        var provider = new DefaultOidcUser(List.of(new SimpleGrantedAuthority("OIDC_USER")), token);
        return oidcLogin().oidcUser(PenguinPrincipal.of(provider, penguin2Id, "penguin2"));
    }

    private String previewBody(int qty) {
        return "{\"companyId\":" + samsungId + ",\"side\":\"buy\",\"qty\":" + qty + "}";
    }

    private String confirmBody(String clientOrderId, int qty) {
        return "{\"companyId\":" + samsungId + ",\"side\":\"buy\",\"qty\":" + qty
                + ",\"clientOrderId\":\"" + clientOrderId + "\""
                + ",\"saw\":{\"news\":true,\"chart\":true,\"volume\":true,\"fin\":false}}";
    }
}
