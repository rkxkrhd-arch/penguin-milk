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
 * <p>미국 환율({@code orders.fx_rate} 저장·{@code FX_UNAVAILABLE}·{@code fx.stale})은 T038(US2),
 * 매도는 US4(T051). {@code @Lock} 동시 경합 스레드 테스트는 여전히 미포함 —
 * sequential MockMvc로는 경합 catch 경로가 안 타진다.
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

    /**
     * 다이얼로그가 떠 있는 동안 장이 마감되면 <b>거부하지 않고 종가로 체결한다</b>
     * (003 spec Edge Case, 2026-09-17 개정).
     *
     * <p>종전에는 이 자리가 {@code 409 MARKET_CLOSED}였다. 단언을 지우지 않고 뒤집어 두는 것은
     * 이 경계가 <b>의도해서 바뀐 자리</b>임을 남기기 위해서다 — 나중에 누가 "마감 중 체결이 왜
     * 되지?"라고 물으면 이 테스트가 답한다.
     */
    @Test
    void confirm_fills_at_close_when_market_shuts_during_confirm_dialog() throws Exception {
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
                .andExpect(status().isCreated());

        Order order = orderRepository.findByClientOrderId(UUID.fromString(clientOrderId)).orElseThrow();
        assertThat(order.isAfterHours()).isTrue();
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
        assertThat(orderRepository.findLiveByUserIdOrderByExecutedAtDesc(penguin2Id,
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

    // ── 003 FR-007: 체결 시점 지표 (V5) ─────────────────────────────

    /**
     * 체결 시점의 PER·PBR이 주문에 남는다.
     *
     * <p><b>스냅샷이라는 것까지 증명한다.</b> 값이 그때 것과 같은지만 보면 조회 때마다 현재값을
     * 읽어 오는 구현도 통과한다 — 그 구현은 다음 새벽에 `financial_normalize`가 덮어쓰는 순간
     * 틀린 수를 보여 준다. 그래서 체결 뒤에 원천을 바꿔 보고 주문 행이 따라 움직이지 않는지 본다.
     */
    @Test
    void buy_stores_the_metrics_as_of_execution_and_they_do_not_follow_the_source() throws Exception {
        BigDecimal perAtOrder = metric("per", samsungId);
        BigDecimal pbrAtOrder = metric("pbr", samsungId);
        assertThat(perAtOrder).isNotNull(); // 삼성전자는 seed에서 결손이 아니다 — 아래 테스트가 결손을 본다

        String clientOrderId = confirmDomesticBuy(3);

        Order stored = orderRepository.findByClientOrderId(UUID.fromString(clientOrderId)).orElseThrow();
        assertThat(stored.isMetricRecorded()).isTrue();
        assertThat(stored.getMetricPer()).isEqualByComparingTo(perAtOrder);
        assertThat(stored.getMetricPbr()).isEqualByComparingTo(pbrAtOrder);

        // 새벽 정규화가 원천을 갈아도 주문에 박힌 수는 그대로다.
        em.createNativeQuery("UPDATE financial_snapshot SET per = 999.0, pbr = 888.0 WHERE company_id = :id")
                .setParameter("id", samsungId).executeUpdate();
        em.flush();
        em.clear();

        Order reread = orderRepository.findByClientOrderId(UUID.fromString(clientOrderId)).orElseThrow();
        assertThat(reread.getMetricPer()).isEqualByComparingTo(perAtOrder);
        assertThat(reread.getMetricPbr()).isEqualByComparingTo(pbrAtOrder);
    }

    /**
     * 지표 자료가 없는 종목도 <b>기록은 한다</b>.
     *
     * <p>값의 {@code null}만으로는 "그때 자료가 없었다"와 "V5 이전 주문이라 기록할 방법이 없었다"를
     * 가를 수 없다. {@code metric_recorded}가 그 둘을 가르고, 화면이 다른 문구를 적는다.
     * 0으로 채우지 않는 것은 헌법 II다.
     */
    @Test
    void metrics_are_recorded_even_when_the_company_has_no_snapshot() throws Exception {
        em.createNativeQuery("DELETE FROM financial_snapshot WHERE company_id = :id")
                .setParameter("id", samsungId).executeUpdate();
        em.flush();

        String clientOrderId = confirmDomesticBuy(3);

        Order stored = orderRepository.findByClientOrderId(UUID.fromString(clientOrderId)).orElseThrow();
        assertThat(stored.isMetricRecorded()).isTrue();
        assertThat(stored.getMetricPer()).isNull();
        assertThat(stored.getMetricPbr()).isNull();
    }

    /** {@code financial_snapshot}의 한 지표를 읽는다 — 값을 테스트에 적어 두면 seed가 바뀔 때 어긋난다. */
    private BigDecimal metric(String column, long companyId) {
        return (BigDecimal) em.createNativeQuery(
                        "SELECT " + column + " FROM financial_snapshot WHERE company_id = :id")
                .setParameter("id", companyId).getSingleResult();
    }

    /** 국내 매수 한 건을 끝까지 돌리고 {@code clientOrderId}를 준다. */
    private String confirmDomesticBuy(int qty) throws Exception {
        String clientOrderId = objectMapper.readTree(mvc.perform(post("/api/orders/preview")
                        .with(penguin2()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(previewBody(qty)))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString())
                .get("clientOrderId").asText();

        mvc.perform(post("/api/orders").with(penguin2()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content(confirmBody(clientOrderId, qty)))
                .andExpect(status().isCreated());
        return clientOrderId;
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

    /**
     * 고시가 지연돼도 미국 매매는 <b>막지 않는다</b>(FR-021, US2 §4) — 표시만 ⚠로 바꾼다.
     * 막는 것은 성공값이 전무한 {@code FX_UNAVAILABLE}뿐이다(바로 위 테스트).
     *
     * <p>지연 상황 만들기: 시각은 KST 2026-09-01 01:00(= US 장중 12:00 ET)이고 오늘 11시 전이라
     * 기대 고시는 직전 거래일 8/31 11:00이다. 고시를 그보다 이른 8/28 것 하나만 남기면
     * {@code FxStaleRule}이 지연으로 판정한다. 나이가 아니라 "직전 영업일 고시인가"가 기준이다(R-04).
     */
    @Test
    void stale_fx_is_flagged_but_the_us_order_still_executes() throws Exception {
        clock.set(US_TRADING_NOON);
        em.createNativeQuery("DELETE FROM fx_rate").executeUpdate();
        em.createNativeQuery("INSERT INTO fx_rate (as_of, rate, source) VALUES (:asOf, :rate, 'test')")
                .setParameter("asOf", OffsetDateTime.parse("2026-08-28T11:00:00+09:00"))
                .setParameter("rate", new BigDecimal("1384.2000"))
                .executeUpdate();
        em.clear();
        clearFxCache();   // 캐시에 남은 값이 있으면 게이트가 그걸 내서 지연 판정을 안 탄다

        String clientOrderId = objectMapper.readTree(mvc.perform(post("/api/orders/preview")
                        .with(penguin1()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"companyId\":" + nvdaId + ",\"side\":\"buy\",\"qty\":2}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.fx.stale").value(true))
                .andExpect(jsonPath("$.amountKrw").value(553_680))   // 지연 값이어도 그 환율로 계산한다
                .andReturn().getResponse().getContentAsString())
                .get("clientOrderId").asText();

        mvc.perform(post("/api/orders").with(penguin1()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"companyId\":" + nvdaId + ",\"side\":\"buy\",\"qty\":2,\"clientOrderId\":\""
                                + clientOrderId
                                + "\",\"saw\":{\"news\":false,\"chart\":false,\"volume\":false,\"fin\":false}}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.fx.stale").value(true));

        assertThat(orderRepository.findByClientOrderId(UUID.fromString(clientOrderId)).orElseThrow()
                .getFxRate()).isEqualByComparingTo(new BigDecimal("1384.2"));

        // 패널도 같은 플래그 — 예상·확인·결과가 한 게이트 값을 본다(T042)
        mvc.perform(get("/api/companies/{id}/order-panel", nvdaId).with(penguin1()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.fx.stale").value(true));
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

    /**
     * 전량 매도로 사라진 자리에 다시 사면 <b>새 기준</b>으로 다시 쌓인다(FR-014, R-08).
     *
     * <p>{@link com.penguinmilk.backend.wallet.PositionMathTest}가 엔티티 산술로 이미 못박은 규칙이지만,
     * 여기서만 드러나는 것이 하나 있다: 같은 PK({@code wallet_id, company_id})를 지운 뒤 다시 넣는
     * 저장 경로다. 삭제가 다음 INSERT보다 늦게 플러시되면 PK 충돌로 터진다.
     */
    @Test
    void rebuying_after_a_full_sell_restarts_the_average_from_the_new_price() throws Exception {
        placeSamsung(penguin1(), "sell", 20);   // 평단 71,000짜리 20주 전량 매도
        assertThat(positionRepository.findByWalletIdAndCompanyId(penguin1WalletId, samsungId)).isEmpty();

        // 운영에서 두 주문은 각각 다른 트랜잭션·영속성 컨텍스트다. 테스트는 @Transactional로 한 컨텍스트를
        // 공유하므로 여기서 끊어 준다 — 안 끊으면 "지워진 엔티티가 같은 컨텍스트에 남아 있는" 테스트 고유의
        // 상황을 검증하게 되고, 그건 운영에서 일어나지 않는다. PK 충돌은 DB가 그대로 잡는다.
        em.flush();
        em.clear();

        placeSamsung(penguin1(), "buy", 3);     // 같은 종목 재매수 @ 71,200

        var pos = positionRepository.findByWalletIdAndCompanyId(penguin1WalletId, samsungId).orElseThrow();
        assertThat(pos.getQty()).isEqualTo(3);
        assertThat(pos.getAvgPriceLocal()).as("옛 평단 71,000이 남아 있으면 안 된다")
                .isEqualByComparingTo("71200");
        assertThat(pos.getAvgFxRate()).isEqualByComparingTo("1");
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

    // ── 장 마감 (T047, US3) — FR-004·FR-031, spec Edge Case ─────────

    @Test
    void order_panel_when_market_closed_carries_next_open_at() throws Exception {
        clock.set("2026-08-31T20:00:00+09:00"); // KR 15:30 마감 이후

        JsonNode panel = objectMapper.readTree(mvc.perform(
                        get("/api/companies/{id}/order-panel", samsungId).with(penguin2()))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
        JsonNode market = panel.get("market");

        assertThat(market.get("open").asBoolean()).isFalse();
        assertThat(market.get("nextOpenAt").isNull()).isFalse(); // 닫혀 있으면 다음 개장 안내
        assertThat(market.get("closesAt").isNull()).isTrue();    // 닫혀 있으면 마감 시각 없음

        // 개폐가 닫혀 있어도 매매는 한다(FR-004) — 화면이 `MAX`와 종가 문구를 그리는 데 필요한
        // 값이 전부 있어야 한다. 종전에는 여기서 버튼을 내렸으므로 검사할 이유가 없던 자리다.
        assertThat(panel.get("priceBasis").asText()).isEqualTo("close");
        assertThat(panel.get("quote").isNull()).isFalse();
        assertThat(panel.get("maxBuyQty").isNull()).isFalse();
    }

    /**
     * 마감 중 견적은 거부가 아니라 <b>종가</b>다 (FR-004·FR-031, 2026-09-17 개정).
     * 종전 {@code 409 MARKET_CLOSED} 단언을 뒤집어 남긴다.
     */
    @Test
    void preview_quotes_at_close_when_market_shut() throws Exception {
        clock.set("2026-08-31T20:00:00+09:00");
        String body = mvc.perform(post("/api/orders/preview").with(penguin2()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(previewBody(3)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.priceBasis").value("close"))
                .andReturn().getResponse().getContentAsString();

        // 체결 기준값은 현재가 계약이 주는 그 값이다 — 종가 전용 조회 경로를 두지 않았다(FR-031).
        JsonNode preview = objectMapper.readTree(body);
        JsonNode quote = objectMapper.readTree(mvc.perform(
                        get("/api/companies/{id}/order-panel", samsungId).with(penguin2()))
                .andReturn().getResponse().getContentAsString())
                .get("quote");
        assertThat(preview.get("priceLocal").decimalValue())
                .isEqualByComparingTo(quote.get("price").decimalValue());
    }

    /** 장중 견적은 그대로 `live`다 — 경계가 반대편에서도 서는지 본다. */
    @Test
    void preview_quotes_live_while_market_open() throws Exception {
        clock.set("2026-08-31T11:00:00+09:00"); // KR 장중
        mvc.perform(post("/api/orders/preview").with(penguin2()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(previewBody(3)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.priceBasis").value("live"));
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

    /** preview → confirm 한 사이클(삼성). 검산은 각 테스트가 하고 여기서는 흐름만 태운다. */
    private void placeSamsung(RequestPostProcessor user, String side, int qty) throws Exception {
        String body = "{\"companyId\":" + samsungId + ",\"side\":\"" + side + "\",\"qty\":" + qty;
        String coid = objectMapper.readTree(mvc.perform(post("/api/orders/preview")
                        .with(user).with(csrf()).contentType(MediaType.APPLICATION_JSON)
                        .content(body + "}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString())
                .get("clientOrderId").asText();

        mvc.perform(post("/api/orders").with(user).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body + ",\"clientOrderId\":\"" + coid + "\""
                                + ",\"saw\":{\"news\":false,\"chart\":false,\"volume\":false,\"fin\":false}}"))
                .andExpect(status().isCreated());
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
