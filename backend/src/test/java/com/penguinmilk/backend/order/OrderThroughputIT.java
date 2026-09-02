package com.penguinmilk.backend.order;

import static org.assertj.core.api.Assertions.assertThat;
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
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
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
 * T071 — 주문 경로가 조회 경로를 붙잡지 않는다(FR-009 · SC-009 · R-10).
 *
 * <p><b>여기서 시간을 재지 않는다.</b> "N초 안에"를 단언하면 CI 머신 사정에 따라 초록·빨강이
 * 흔들리고, 정작 회귀(발행이 응답 안으로 들어오거나 체결이 비동기로 바뀌는 것)는 못 잡는다.
 * 대신 <b>구조</b>를 고정한다:
 *
 * <ol>
 *   <li>체결 결과는 <b>같은 응답</b>에 담겨 온다 — 202 + 폴링이 아니다(FR-009 "즉시 보여 준다")</li>
 *   <li>이벤트 발행은 주문 행이 <b>이미 만들어진 뒤</b>에 일어난다(커밋 후 발행, T032)</li>
 *   <li>발행이 무엇을 하든 체결·조회 값은 그대로다 — core 기본이 no-op인 것도 그래서다</li>
 *   <li>연속 체결 뒤에도 조회(패널·주문 목록)가 체결 결과와 어긋나지 않는다(SC-009)</li>
 * </ol>
 *
 * <p>발행 실패가 체결을 되돌리지 않는다는 계약은 프로듀서 쪽 단위 테스트가 지킨다
 * ({@link OrderPlacedProducerTest}) — 여기서는 발행이 <b>일어난 시점</b>만 본다.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("seed")
@Import({FixedTradingClockConfig.class, OrderThroughputIT.RecordingProducerConfig.class})
@Transactional
class OrderThroughputIT extends PostgresRedisContainers {

    /** 발행된 이벤트를 그대로 받아 적는다 — no-op을 대신해 "언제 무엇이 나갔나"를 볼 수 있게. */
    private static final List<OrderPlacedEvent> PUBLISHED = new CopyOnWriteArrayList<>();

    @TestConfiguration
    static class RecordingProducerConfig {

        @Bean
        @Primary
        OrderPlacedProducer recordingOrderPlacedProducer() {
            return PUBLISHED::add;
        }
    }

    private static final String SAMSUNG_PRICE = "71200.0000";

    /** 1주 체결 = 71,200 + 위탁수수료 11(71,200 × 0.015% = 10.68 → HALF_UP). */
    private static final long SETTLE_PER_SHARE = 71_211L;

    /** "폭주"의 대역이 아니라 **반복해도 값이 어긋나지 않는지**를 보는 횟수다. */
    private static final int ORDERS = 20;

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
        PUBLISHED.clear();
        clock.set(FixedTradingClockConfig.KR_TRADING_11AM);
        Instant asOf = OffsetDateTime.parse(FixedTradingClockConfig.KR_TRADING_11AM).toInstant();

        Company samsung = companyRepository.findByIndustryAndMarketOrderByCode("semiconductor", "KR").stream()
                .filter(c -> c.getCode().equals("005930")).findFirst().orElseThrow();
        samsungId = samsung.getId();
        redis.opsForValue().set("price:KR:005930", SAMSUNG_PRICE + "|70000.0000|" + asOf.getEpochSecond());

        penguin2Id = userRepository.findByGoogleSub("mock-sub-2").orElseThrow().getId();
        penguin2WalletId = walletRepository.findByUserIdAndKind(penguin2Id, Wallet.KIND_LIVE).orElseThrow().getId();
    }

    /**
     * 결과 다이얼로그가 바로 뜰 수 있는 이유 — 체결 응답 하나에 필요한 값이 다 들어 있다.
     * 202를 주고 나중에 조회하게 만들면 FR-009("즉시 보여 준다")가 깨지고, 이 단언이 그걸 잡는다.
     */
    @Test
    void the_execution_result_comes_back_in_the_same_response() throws Exception {
        mvc.perform(order(1))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.orderId").isNumber())
                .andExpect(jsonPath("$.executedAt").exists())
                .andExpect(jsonPath("$.qtyBefore").value(0))
                .andExpect(jsonPath("$.qtyAfter").value(1))
                .andExpect(jsonPath("$.cashAfterKrw").value(10_000_000L - SETTLE_PER_SHARE))
                .andExpect(jsonPath("$.settleKrw").value(SETTLE_PER_SHARE));
    }

    /**
     * 발행은 <b>주문 행이 생긴 뒤</b>다(T032). 이벤트가 저장된 주문의 id와 금액을 그대로 들고 있으면
     * 그 시점에 INSERT가 이미 끝났다는 뜻이다 — 발행을 체결 트랜잭션 안으로 당기면 깨진다.
     */
    @Test
    void the_event_carries_the_order_that_was_already_written() throws Exception {
        JsonNode result = objectMapper.readTree(mvc.perform(order(2))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString());

        assertThat(PUBLISHED).hasSize(1);
        OrderPlacedEvent event = PUBLISHED.get(0);

        Order stored = orderRepository.findById(event.orderId()).orElseThrow();
        assertThat(event.orderId()).isEqualTo(result.get("orderId").asLong());
        assertThat(event.userId()).isEqualTo(penguin2Id);
        assertThat(event.walletId()).isEqualTo(penguin2WalletId);
        assertThat(event.qty()).isEqualTo(2);
        assertThat(event.amountKrw()).isEqualTo(stored.getAmountKrw());
        assertThat(event.feeKrw()).isEqualTo(stored.getFeeKrw());
        assertThat(event.executedAt()).isEqualTo(stored.getExecutedAt());
    }

    /** 재도착(멱등 200)은 다시 발행하지 않는다 — 004 컨슈머가 같은 체결을 두 번 세면 랭킹이 틀어진다. */
    @Test
    void a_replayed_order_does_not_publish_again() throws Exception {
        UUID clientOrderId = UUID.randomUUID();

        mvc.perform(order(1, clientOrderId)).andExpect(status().isCreated());
        mvc.perform(order(1, clientOrderId)).andExpect(status().isOk());   // 재도착 — 재체결 없음

        assertThat(PUBLISHED).hasSize(1);
        assertThat(orderRepository.findByClientOrderId(clientOrderId)).isPresent();
    }

    /**
     * 연속 체결 뒤에도 조회가 체결 결과와 어긋나지 않는다(SC-009 — 지갑·헤더가 결과 다이얼로그 값과 일치).
     *
     * <p>마지막 응답이 말한 잔여현금이 곧 지갑의 현금이고 패널이 그 값을 낸다. 세 곳이 갈라지면
     * "내 돈이 화면마다 다르게 보이는" 상태다.
     */
    @Test
    void reads_still_agree_with_the_last_execution_after_repeated_orders() throws Exception {
        long lastCashAfter = 0;
        for (int i = 0; i < ORDERS; i++) {
            String response = mvc.perform(order(1))
                    .andExpect(status().isCreated())
                    .andReturn().getResponse().getContentAsString();
            lastCashAfter = objectMapper.readTree(response).get("cashAfterKrw").asLong();
        }

        long expectedCash = 10_000_000L - ORDERS * SETTLE_PER_SHARE;
        assertThat(lastCashAfter).isEqualTo(expectedCash);
        assertThat(PUBLISHED).hasSize(ORDERS);

        // 지갑 — 체결이 누적된 그대로
        assertThat(walletRepository.findById(penguin2WalletId).orElseThrow().getCashKrw())
                .isEqualTo(expectedCash);
        assertThat(positionRepository.findByWalletIdAndCompanyId(penguin2WalletId, samsungId)
                .map(Position::getQty).orElseThrow()).isEqualTo(ORDERS);

        // 조회 경로 — 주문이 20건 쌓인 뒤에도 같은 수를 낸다
        mvc.perform(get("/api/companies/{id}/order-panel", samsungId).with(penguin2()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.cashKrw").value(expectedCash))
                .andExpect(jsonPath("$.holdingQty").value(ORDERS));
    }

    private MockHttpServletRequestBuilder order(int qty) {
        return order(qty, UUID.randomUUID());
    }

    private MockHttpServletRequestBuilder order(int qty, UUID clientOrderId) {
        return post("/api/orders").with(penguin2()).with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"companyId\":" + samsungId + ",\"side\":\"buy\",\"qty\":" + qty
                        + ",\"clientOrderId\":\"" + clientOrderId + "\""
                        + ",\"saw\":{\"news\":false,\"chart\":false,\"volume\":false,\"fin\":false}}");
    }

    private RequestPostProcessor penguin2() {
        OidcIdToken token = new OidcIdToken("t", Instant.now(), Instant.now().plusSeconds(3600),
                Map.of("sub", "mock-sub-2"));
        var provider = new DefaultOidcUser(List.of(new SimpleGrantedAuthority("OIDC_USER")), token);
        return oidcLogin().oidcUser(PenguinPrincipal.of(provider, penguin2Id, "penguin2"));
    }
}
