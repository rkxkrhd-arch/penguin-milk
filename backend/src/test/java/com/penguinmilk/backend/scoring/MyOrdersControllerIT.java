package com.penguinmilk.backend.scoring;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.oidcLogin;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.penguinmilk.backend.auth.PenguinPrincipal;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import com.penguinmilk.backend.user.User;
import com.penguinmilk.backend.user.UserRepository;
import com.penguinmilk.backend.wallet.Wallet;
import com.penguinmilk.backend.wallet.WalletRepository;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.core.oidc.OidcIdToken;
import org.springframework.security.oauth2.core.oidc.user.DefaultOidcUser;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

/**
 * 내 주문 목록 — 확인 체크리스트 + T+1 성과 (FR-019·020, R-11).
 *
 * <p><b>본인만 본다는 것을 경로가 보장한다</b> — {@code /api/users/me/orders}에는 남을 가리킬
 * 파라미터가 없다. 그래서 이 테스트에 "남의 주문을 요청했을 때 403" 케이스가 없는 것이
 * 누락이 아니다: 그런 요청을 만들 방법 자체가 없다.
 *
 * <p>채점 열을 건드리는 테스트는 {@code @AfterEach}에서 되돌린다 — seed 주문의 `채점 대기`가
 * 다른 클래스의 픽스처다.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("seed")
class MyOrdersControllerIT extends PostgresRedisContainers {

    private static final ObjectMapper JSON = new ObjectMapper();

    /** 계약 {@code MyOrder}의 최상위 키 — 초과 필드가 있으면 비노출 규칙이 새기 시작한다. */
    private static final List<String> CONTRACT_KEYS = List.of(
            "orderId", "executedAt", "company", "side", "qty", "priceLocal", "saw",
            "sawNewsTopics", "metrics", "t1");

    @Autowired
    private MockMvc mvc;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private WalletRepository walletRepository;

    @Autowired
    private ScoringEngine scoringEngine;

    @Autowired
    private JdbcTemplate jdbc;

    private final List<UUID> createdOrders = new ArrayList<>();

    @AfterEach
    void restoreOrderFixtures() {
        createdOrders.forEach(coid -> jdbc.update("delete from orders where client_order_id = ?", coid));
        createdOrders.clear();
        jdbc.update("update orders set scored_at = null, score_close_local = null, score_return = null");
    }

    private PenguinPrincipal as(String googleSub) {
        User user = userRepository.findByGoogleSub(googleSub).orElseThrow();
        OidcIdToken token = new OidcIdToken("t", Instant.now(), Instant.now().plusSeconds(3600),
                Map.of("sub", googleSub));
        var provider = new DefaultOidcUser(List.of(new SimpleGrantedAuthority("OIDC_USER")), token);
        return PenguinPrincipal.of(provider, user.getId(), user.getNickname());
    }

    private JsonNode myOrders(String googleSub, String query) throws Exception {
        return JSON.readTree(mvc.perform(get("/api/users/me/orders" + query)
                        .with(oidcLogin().oidcUser(as(googleSub))))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
    }

    /** penguin2에게 주문 n건을 만든다 — seed 주문 0건이라 페이지 경계를 깔끔하게 볼 수 있다. */
    private void givenOrders(int count) {
        User penguin2 = userRepository.findByGoogleSub("mock-sub-2").orElseThrow();
        Wallet wallet = walletRepository.findByUserIdAndKind(penguin2.getId(), Wallet.KIND_LIVE).orElseThrow();
        Long companyId = jdbc.queryForObject(
                "select id from company where market = 'KR' and code = '005930'", Long.class);

        for (int i = 0; i < count; i++) {
            UUID coid = UUID.randomUUID();
            jdbc.update("""
                    insert into orders (client_order_id, user_id, wallet_id, company_id, side, qty,
                                        price_local, fx_rate, amount_krw, fee_krw, tax_krw, executed_at,
                                        saw_news, saw_chart, saw_volume, saw_fin)
                    values (?, ?, ?, ?, 'buy', 1, 71000, 1, 71000, 100, 0, now() - (? || ' minute')::interval,
                            true, true, true, true)
                    """, coid, penguin2.getId(), wallet.getId(), companyId, i);
            createdOrders.add(coid);
        }
    }

    // ── 목록 (FR-020) ─────────────────────────────────────────────

    @Test
    @DisplayName("seed penguin1의 주문 3건이 최신순으로 온다")
    void lists_my_orders_newest_first() throws Exception {
        JsonNode body = myOrders("mock-sub-1", "");

        assertThat(body.get("items")).hasSize(3);
        assertThat(body.get("page").asInt()).isZero();
        assertThat(body.get("hasMore").asBoolean()).isFalse();

        List<String> executedAt = new ArrayList<>();
        body.get("items").forEach(item -> executedAt.add(item.get("executedAt").asText()));
        assertThat(executedAt).isSortedAccordingTo((a, b) -> b.compareTo(a));
    }

    @Test
    @DisplayName("확인 정보 4항목이 저장된 그대로 온다 — 성적표의 근거다")
    void carries_the_saw_checklist() throws Exception {
        JsonNode items = myOrders("mock-sub-1", "").get("items");

        // seed 3건의 saw 합은 8 (3 + 2 + 3) — 확인율 66.67%의 분자다
        int sawTotal = 0;
        for (JsonNode item : items) {
            JsonNode saw = item.get("saw");
            for (String key : List.of("news", "chart", "volume", "fin")) {
                assertThat(saw.has(key)).as("saw.%s가 있어야 한다", key).isTrue();
                sawTotal += saw.get(key).asBoolean() ? 1 : 0;
            }
        }
        assertThat(sawTotal).isEqualTo(8);
    }

    @Test
    @DisplayName("응답 항목의 키가 계약과 정확히 같다 — 초과 필드가 없다")
    void item_keys_match_the_contract() throws Exception {
        JsonNode item = myOrders("mock-sub-1", "").get("items").get(0);

        List<String> keys = new ArrayList<>();
        item.fieldNames().forEachRemaining(keys::add);
        assertThat(keys).containsExactlyInAnyOrderElementsOf(CONTRACT_KEYS);
    }

    /**
     * seed 주문은 003 FR-007(V3) 이전에 만들어진 것이라 {@code saw_news_topic_ids}가 NULL이다.
     *
     * <p><b>빈 배열로 내리면 안 된다.</b> 빈 배열은 "목록을 훑기만 하고 기사는 열지 않았다"는
     * 뜻이고, NULL은 "기록할 방법이 없었다"는 뜻이다. 화면이 두 문구를 가르므로(004 FR-024)
     * 서버가 여기서 뭉개면 모르는 것이 "안 봤다"로 단언된다.
     */
    @Test
    @DisplayName("기록 이전 주문의 연 토픽은 null이다 — 빈 배열(열지 않았다)과 다르다")
    void topics_are_null_for_orders_from_before_the_column() throws Exception {
        JsonNode items = myOrders("mock-sub-1", "").get("items");

        for (JsonNode item : items) {
            assertThat(item.has("sawNewsTopics")).isTrue();
            assertThat(item.get("sawNewsTopics").isNull())
                    .as("seed 주문은 기록 이전이라 null이어야 한다")
                    .isTrue();
        }
    }

    // ── 체결 시점 지표 (003 FR-007 · FR-024, V5) ──────────────────

    /**
     * {@code sawNewsTopics}와 같은 갈래다. {@code metrics}가 {@code null}이면 V5 이전 주문이라
     * 기록할 방법이 없었다는 뜻이고, 객체는 있는데 값이 {@code null}이면 그때 자료가 없었다는
     * 뜻이다. 서버가 빈 객체로 뭉개면 모르는 것이 "자료가 없었다"로 단언된다.
     */
    @Test
    @DisplayName("기록 이전 주문의 체결 시점 지표는 null이다 — 값이 빈 객체와 다르다")
    void metrics_are_null_for_orders_from_before_the_column() throws Exception {
        givenOrders(1); // 픽스처는 metric_recorded를 넣지 않는다 → 기본값 false

        JsonNode items = myOrders("mock-sub-2", "").get("items");

        assertThat(items).isNotEmpty();
        for (JsonNode item : items) {
            assertThat(item.has("metrics")).isTrue();
            assertThat(item.get("metrics").isNull())
                    .as("기록 이전 주문은 null이어야 한다")
                    .isTrue();
        }
    }

    @Test
    @DisplayName("기록한 주문은 체결 시점 PER·PBR을 그대로 돌려준다 — 업종 평균은 없다")
    void recorded_orders_carry_the_metrics_as_of_execution() throws Exception {
        givenOrderWithMetrics(new BigDecimal("18.2000"), new BigDecimal("1.4000"));

        JsonNode metrics = myOrders("mock-sub-2", "").get("items").get(0).get("metrics");

        assertThat(metrics.isNull()).isFalse();
        assertThat(metrics.get("per").decimalValue()).isEqualByComparingTo("18.2");
        assertThat(metrics.get("pbr").decimalValue()).isEqualByComparingTo("1.4");
        // 값만 준다 — 업종 평균은 계약에 없다(헌법 II의 병기 규칙은 참고 지표 스트립의 것이다)
        assertThat(metrics.fieldNames()).toIterable().containsExactlyInAnyOrder("per", "pbr");
    }

    @Test
    @DisplayName("자료가 없던 종목은 값이 null이지만 기록은 남는다 — 0으로 채우지 않는다")
    void recorded_orders_keep_null_when_the_company_had_no_metrics() throws Exception {
        givenOrderWithMetrics(null, null);

        JsonNode metrics = myOrders("mock-sub-2", "").get("items").get(0).get("metrics");

        assertThat(metrics.isNull()).as("기록은 했으므로 객체가 와야 한다").isFalse();
        assertThat(metrics.get("per").isNull()).isTrue();
        assertThat(metrics.get("pbr").isNull()).isTrue();
    }

    /** {@code metric_recorded = true}인 주문 1건 — 값은 인자 그대로(널 허용). */
    private void givenOrderWithMetrics(BigDecimal per, BigDecimal pbr) {
        User penguin2 = userRepository.findByGoogleSub("mock-sub-2").orElseThrow();
        Wallet wallet = walletRepository.findByUserIdAndKind(penguin2.getId(), Wallet.KIND_LIVE).orElseThrow();
        Long companyId = jdbc.queryForObject(
                "select id from company where market = 'KR' and code = '005930'", Long.class);

        UUID coid = UUID.randomUUID();
        jdbc.update("""
                insert into orders (client_order_id, user_id, wallet_id, company_id, side, qty,
                                    price_local, fx_rate, amount_krw, fee_krw, tax_krw, executed_at,
                                    saw_news, saw_chart, saw_volume, saw_fin,
                                    metric_per, metric_pbr, metric_recorded)
                values (?, ?, ?, ?, 'buy', 1, 71000, 1, 71000, 100, 0, now(),
                        true, true, true, true, ?, ?, true)
                """, coid, penguin2.getId(), wallet.getId(), companyId, per, pbr);
        createdOrders.add(coid);
    }

    @Test
    @DisplayName("주문이 없으면 빈 목록이다 — 오류가 아니다")
    void no_orders_is_an_empty_list() throws Exception {
        JsonNode body = myOrders("mock-sub-2", "");

        assertThat(body.get("items")).isEmpty();
        assertThat(body.get("hasMore").asBoolean()).isFalse();
    }

    // ── T+1 성과 (FR-019) ─────────────────────────────────────────

    @Test
    @DisplayName("채점 전에는 채점 대기다 — 종가·성과율이 모두 null이다")
    void unscored_orders_are_pending() throws Exception {
        JsonNode t1 = myOrders("mock-sub-1", "").get("items").get(0).get("t1");

        assertThat(t1.get("status").asText()).isEqualTo("pending");
        assertThat(t1.get("closeLocal").isNull()).isTrue();
        assertThat(t1.get("returnPct").isNull()).isTrue();
    }

    @Test
    @DisplayName("채점 후에는 성과율이 % 단위로 온다 — 저장은 소수이고 계약은 %다")
    void scored_orders_report_percent() throws Exception {
        scoringEngine.scoreT1();

        JsonNode items = myOrders("mock-sub-1", "").get("items");

        for (JsonNode item : items) {
            JsonNode t1 = item.get("t1");
            assertThat(t1.get("status").asText()).isEqualTo("scored");
            assertThat(t1.get("closeLocal").isNumber()).isTrue();
            // 소수(0.02)를 그대로 내리면 화면이 2%를 0.02%로 쓴다 — ×100이 서버 몫이다
            assertThat(t1.get("returnPct").decimalValue().abs())
                    .as("성과율이 소수가 아니라 %% 단위여야 한다")
                    .isGreaterThan(new java.math.BigDecimal("0.05"));
        }
    }

    // ── 페이지 (계약 Page) ────────────────────────────────────────

    @Test
    @DisplayName("20건 넘으면 hasMore가 참이고 다음 페이지에 나머지가 온다")
    void pages_at_twenty() throws Exception {
        givenOrders(25);

        JsonNode first = myOrders("mock-sub-2", "?page=0");
        JsonNode second = myOrders("mock-sub-2", "?page=1");

        assertThat(first.get("items")).hasSize(20);
        assertThat(first.get("hasMore").asBoolean()).isTrue();
        assertThat(second.get("items")).hasSize(5);
        assertThat(second.get("page").asInt()).isEqualTo(1);
        assertThat(second.get("hasMore").asBoolean()).isFalse();
    }

    @Test
    @DisplayName("정확히 20건이면 hasMore는 거짓이다 — 빈 다음 페이지를 권하지 않는다")
    void exactly_twenty_has_no_more() throws Exception {
        givenOrders(20);

        JsonNode body = myOrders("mock-sub-2", "?page=0");

        assertThat(body.get("items")).hasSize(20);
        assertThat(body.get("hasMore").asBoolean()).isFalse();
    }

    @Test
    @DisplayName("음수 페이지는 400이다")
    void negative_page_is_400() throws Exception {
        mvc.perform(get("/api/users/me/orders?page=-1").with(oidcLogin().oidcUser(as("mock-sub-1"))))
                .andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("비로그인은 401이다 — 체결 이력은 본인 전용이다")
    void anonymous_is_401() throws Exception {
        mvc.perform(get("/api/users/me/orders")).andExpect(status().isUnauthorized());
    }
}
