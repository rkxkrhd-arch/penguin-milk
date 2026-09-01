package com.penguinmilk.backend.order;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.oidcLogin;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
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
import com.penguinmilk.backend.wallet.Order;
import com.penguinmilk.backend.wallet.OrderRepository;
import com.penguinmilk.backend.wallet.Position;
import com.penguinmilk.backend.wallet.PositionRepository;
import com.penguinmilk.backend.wallet.Wallet;
import com.penguinmilk.backend.wallet.WalletRepository;
import jakarta.persistence.EntityManager;
import java.math.BigDecimal;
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
 * <p>미국 환율({@code orders.fx_rate} 저장·{@code FX_UNAVAILABLE})은 T038(US2)이 아래에 더한다.
 * {@code fx.stale} 플래그는 {@code DbOnlyFxGate}가 항상 {@code false}라 여기서 못 태운다 — RedisFxGate(001-18)
 * 이후. 매도·{@code @Lock} 동시 경합은 US4(T051).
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
    @Autowired private EntityManager em;

    /** 2026-08-31(월) 12:00 ET — 미국 장중(09:30~16:00 ET), 국내는 휴장. {@code seed/R__002}. */
    private static final String US_TRADING_NOON = "2026-08-31T12:00:00-04:00";

    private long samsungId;
    private long nvdaId;
    private long penguin2Id;
    private long penguin2WalletId;
    private long penguin1Id;
    private long penguin1WalletId;

    @BeforeEach
    void setUp() {
        clock.set(FixedTradingClockConfig.KR_TRADING_11AM);
        clearFxCache();   // 001 US2가 환율에 1시간 캐시를 붙였다 — 테스트 간 값이 새지 않게 비운다(FR-018)
        Instant asOf = OffsetDateTime.parse(FixedTradingClockConfig.KR_TRADING_11AM).toInstant();

        Company samsung = companyRepository.findByIndustryAndMarketOrderByCode("semiconductor", "KR").stream()
                .filter(c -> c.getCode().equals("005930")).findFirst().orElseThrow();
        samsungId = samsung.getId();
        Company nvda = companyRepository.findByIndustryAndMarketOrderByCode("semiconductor", "US").stream()
                .filter(c -> c.getCode().equals("NVDA")).findFirst().orElseThrow();
        nvdaId = nvda.getId();
        // 현재가를 고정해 검산을 결정적으로
        redis.opsForValue().set("price:KR:005930", "71200.0000|70000.0000|" + asOf.getEpochSecond());
        redis.opsForValue().set("price:US:NVDA", "200.0000|190.0000|" + asOf.getEpochSecond());

        penguin2Id = userRepository.findByGoogleSub("mock-sub-2").orElseThrow().getId();
        penguin2WalletId = walletRepository.findByUserIdAndKind(penguin2Id, Wallet.KIND_LIVE).orElseThrow().getId();
        penguin1Id = userRepository.findByGoogleSub("mock-sub-1").orElseThrow().getId();
        penguin1WalletId = walletRepository.findByUserIdAndKind(penguin1Id, Wallet.KIND_LIVE).orElseThrow().getId();
    }

    // ── quickstart 시나리오 1: 국내 3주 매수 ────────────────────────

    /** 환율 게이트는 fx:usdkrw(1h)·fx:usdkrw:last를 본다. fx_rate만 바꾸면 캐시가 옛 값을 계속 낸다. */
    private void clearFxCache() {
        redis.delete(java.util.List.of("fx:usdkrw", "fx:usdkrw:last"));
    }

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
                // penguin2의 계정 첫 주문 → 컷인 ①(우선순위 1위라 ②⑧이 겹쳐도 이게 이긴다, US6 T065)
                .andExpect(jsonPath("$.cutIn.key").value(CutInRule.FIRST_BUY.imageKey()));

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

    // ── 미국 종목 환율 (T038, US2) — FR-005·021, R-17 ────────────────

    @Test
    void us_buy_stores_execution_fx_rate_and_won_amount() throws Exception {
        clock.set(US_TRADING_NOON);
        // NVDA $200 × 2주, 환율은 seed fx_rate 1행(1,384.2) — amountKrw = 200 × 2 × 1384.2 = 553,680
        String clientOrderId = objectMapper.readTree(mvc.perform(post("/api/orders/preview")
                        .with(penguin1()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"companyId\":" + nvdaId + ",\"side\":\"buy\",\"qty\":2}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.amountKrw").value(553_680))
                .andExpect(jsonPath("$.fx.rate").exists())
                .andReturn().getResponse().getContentAsString())
                .get("clientOrderId").asText();

        mvc.perform(post("/api/orders")
                        .with(penguin1()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"companyId\":" + nvdaId + ",\"side\":\"buy\",\"qty\":2,\"clientOrderId\":\""
                                + clientOrderId
                                + "\",\"saw\":{\"news\":false,\"chart\":false,\"volume\":false,\"fin\":false}}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.amountKrw").value(553_680))
                .andExpect(jsonPath("$.fx.rate").exists());

        Order stored = orderRepository.findByClientOrderId(UUID.fromString(clientOrderId)).orElseThrow();
        assertThat(stored.getFxRate()).isEqualByComparingTo(new BigDecimal("1384.2")); // 체결 시점 환율
        assertThat(stored.getAmountKrw()).isEqualTo(553_680L);

        // 주문 패널도 같은 게이트 값 + maxBuyQty가 환율 반영(T042)
        mvc.perform(get("/api/companies/{id}/order-panel", nvdaId).with(penguin1()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.fx.rate").exists())
                .andExpect(jsonPath("$.maxBuyQty").isNumber());
    }

    @Test
    void domestic_buy_stores_fx_rate_one() throws Exception {
        // 같은 정산기·저장 경로 — 국내는 orders.fx_rate = 1, 응답 fx = null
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
                .andExpect(jsonPath("$.fx", nullValue()));

        assertThat(orderRepository.findByClientOrderId(UUID.fromString(clientOrderId)).orElseThrow()
                .getFxRate()).isEqualByComparingTo(BigDecimal.ONE);
    }

    @Test
    void us_order_returns_503_when_no_fx_rate_ever_domestic_unaffected() throws Exception {
        em.createNativeQuery("DELETE FROM fx_rate").executeUpdate();
        clearFxCache();   // 캐시에 남은 값이 있으면 게이트가 그걸 내서 503이 안 난다

        // 미국 — 성공한 환율값이 전무 → 503 FX_UNAVAILABLE (retryable, R-17)
        clock.set(US_TRADING_NOON);
        mvc.perform(post("/api/orders/preview").with(penguin1()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"companyId\":" + nvdaId + ",\"side\":\"buy\",\"qty\":1}"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.code").value("FX_UNAVAILABLE"));

        // 국내 — 환율을 보지 않으므로 정상
        clock.set(FixedTradingClockConfig.KR_TRADING_11AM);
        clearFxCache();   // 001 US2가 환율에 1시간 캐시를 붙였다 — 테스트 간 값이 새지 않게 비운다(FR-018)
        mvc.perform(post("/api/orders/preview").with(penguin2()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(previewBody(3)))
                .andExpect(status().isOk());
    }

    // ── 매도 (T051, US4) — FR-014, R-08 ────────────────────────────

    @Test
    void sell_reduces_position_credits_cash_and_leaves_avg_unchanged() throws Exception {
        // penguin1 삼성 20주 보유(평단 71,000 / 평균환율 1). 5주 @ 71,200 매도
        String coid = objectMapper.readTree(mvc.perform(post("/api/orders/preview")
                        .with(penguin1()).with(csrf()).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"companyId\":" + samsungId + ",\"side\":\"sell\",\"qty\":5}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.amountKrw").value(356_000))
                .andExpect(jsonPath("$.feeKrw").value(53))       // 356,000 × 0.015% = 53.4 → 53
                .andExpect(jsonPath("$.taxKrw").value(534))      // 356,000 × 0.15% = 534
                .andExpect(jsonPath("$.settleKrw").value(355_413))
                .andReturn().getResponse().getContentAsString())
                .get("clientOrderId").asText();

        long cashBefore = walletRepository.findById(penguin1WalletId).orElseThrow().getCashKrw();

        mvc.perform(post("/api/orders").with(penguin1()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"companyId\":" + samsungId + ",\"side\":\"sell\",\"qty\":5,\"clientOrderId\":\""
                                + coid + "\",\"saw\":{\"news\":false,\"chart\":false,\"volume\":false,\"fin\":false}}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.qtyBefore").value(20))
                .andExpect(jsonPath("$.qtyAfter").value(15))
                .andExpect(jsonPath("$.taxKrw").value(534));

        var pos = positionRepository.findByWalletIdAndCompanyId(penguin1WalletId, samsungId).orElseThrow();
        assertThat(pos.getQty()).isEqualTo(15);
        assertThat(pos.getAvgPriceLocal()).isEqualByComparingTo("71000"); // 평단 불변
        assertThat(pos.getAvgFxRate()).isEqualByComparingTo("1");
        assertThat(walletRepository.findById(penguin1WalletId).orElseThrow().getCashKrw())
                .isEqualTo(cashBefore + 355_413L);
    }

    @Test
    void full_sell_deletes_the_position_row() throws Exception {
        String coid = objectMapper.readTree(mvc.perform(post("/api/orders/preview")
                        .with(penguin1()).with(csrf()).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"companyId\":" + samsungId + ",\"side\":\"sell\",\"qty\":20}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString())
                .get("clientOrderId").asText();

        mvc.perform(post("/api/orders").with(penguin1()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"companyId\":" + samsungId + ",\"side\":\"sell\",\"qty\":20,\"clientOrderId\":\""
                                + coid + "\",\"saw\":{\"news\":false,\"chart\":false,\"volume\":false,\"fin\":false}}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.qtyAfter").value(0));

        assertThat(positionRepository.findByWalletIdAndCompanyId(penguin1WalletId, samsungId)).isEmpty();
    }

    @Test
    void sell_more_than_held_returns_409_insufficient_qty() throws Exception {
        mvc.perform(post("/api/orders/preview").with(penguin1()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"companyId\":" + samsungId + ",\"side\":\"sell\",\"qty\":21}")) // 20주 보유
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("INSUFFICIENT_QTY"));
    }

    @Test
    void sell_a_stock_not_held_returns_409_insufficient_qty() throws Exception {
        // penguin2는 아무 포지션도 없다
        mvc.perform(post("/api/orders/preview").with(penguin2()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"companyId\":" + samsungId + ",\"side\":\"sell\",\"qty\":1}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("INSUFFICIENT_QTY"));
    }

    // ── 컷인 (T065, US6) — FR-016·017 ──────────────────────────────

    @Test
    void take_profit_cut_in_fires_on_a_ten_percent_gain_sell() throws Exception {
        // penguin1 삼성 평단 71,000 → 현재가 78,100(+10.0%) 로 올려 ④ 조건을 만든다
        long epoch = OffsetDateTime.parse(FixedTradingClockConfig.KR_TRADING_11AM).toInstant().getEpochSecond();
        redis.opsForValue().set("price:KR:005930", "78100.0000|70000.0000|" + epoch);

        String coid = objectMapper.readTree(mvc.perform(post("/api/orders/preview")
                        .with(penguin1()).with(csrf()).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"companyId\":" + samsungId + ",\"side\":\"sell\",\"qty\":5}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString())
                .get("clientOrderId").asText();

        mvc.perform(post("/api/orders").with(penguin1()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"companyId\":" + samsungId + ",\"side\":\"sell\",\"qty\":5,\"clientOrderId\":\""
                                + coid + "\",\"saw\":{\"news\":false,\"chart\":false,\"volume\":false,\"fin\":false}}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.cutIn.key").value(CutInRule.TAKE_PROFIT.imageKey()));
    }

    @Test
    void ordinary_sell_has_no_cut_in() throws Exception {
        // 현재가 71,200 vs 평단 71,000 = +0.28% → ④ 미달, 매도라 ①② 해당 없음, 비중도 80% 미만
        String coid = objectMapper.readTree(mvc.perform(post("/api/orders/preview")
                        .with(penguin1()).with(csrf()).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"companyId\":" + samsungId + ",\"side\":\"sell\",\"qty\":5}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString())
                .get("clientOrderId").asText();

        mvc.perform(post("/api/orders").with(penguin1()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"companyId\":" + samsungId + ",\"side\":\"sell\",\"qty\":5,\"clientOrderId\":\""
                                + coid + "\",\"saw\":{\"news\":false,\"chart\":false,\"volume\":false,\"fin\":false}}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.cutIn", nullValue()));
    }

    // ── 장 마감 (T047, US3) — FR-004, spec Edge Case ────────────────

    @Test
    void order_panel_when_market_closed_carries_next_open_at() throws Exception {
        clock.set("2026-08-31T20:00:00+09:00"); // KR 15:30 마감 이후

        JsonNode market = objectMapper.readTree(mvc.perform(
                        get("/api/companies/{id}/order-panel", samsungId).with(penguin2()))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString())
                .get("market");

        assertThat(market.get("open").asBoolean()).isFalse();
        assertThat(market.get("nextOpenAt").isNull()).isFalse(); // 닫혀 있으면 다음 개장 안내
        assertThat(market.get("closesAt").isNull()).isTrue();    // 닫혀 있으면 마감 시각 없음
    }

    @Test
    void preview_rejects_with_market_closed_when_market_shut() throws Exception {
        clock.set("2026-08-31T20:00:00+09:00");
        mvc.perform(post("/api/orders/preview").with(penguin2()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(previewBody(3)))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("MARKET_CLOSED"));
    }

    // ── helpers ───────────────────────────────────────────────────

    private RequestPostProcessor penguin1() {
        OidcIdToken token = new OidcIdToken("t", Instant.now(), Instant.now().plusSeconds(3600),
                Map.of("sub", "mock-sub-1"));
        var provider = new DefaultOidcUser(List.of(new SimpleGrantedAuthority("OIDC_USER")), token);
        return oidcLogin().oidcUser(PenguinPrincipal.of(provider, penguin1Id, "penguin1"));
    }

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
