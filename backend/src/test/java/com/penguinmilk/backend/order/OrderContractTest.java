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
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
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
 * 계약 검사(T023) — {@code POST /api/orders/preview}·{@code POST /api/orders}·
 * {@code GET /api/companies/{id}/order-panel}의 응답 최상위 필드가
 * {@code specs/001-foundation/contracts/openapi.yaml}의 {@code OrderPreview}(allOf {@code Costs})·
 * {@code OrderResult}·{@code OrderPanel} 필수 필드를 모두 담는지.
 *
 * <p>{@code /v3/api-docs} ↔ 계약의 스키마 딥 비교(및 {@code CompanyRef}/{@code CompanyRef_1} 정리,
 * {@code 422}→{@code 409} 정합)는 T070·T074 — 여기서는 실제 응답 JSON의 필드 존재만 본다.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("seed")
@Import(FixedTradingClockConfig.class)
@Transactional
class OrderContractTest extends PostgresRedisContainers {

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private MutableClock clock;
    @Autowired private StringRedisTemplate redis;
    @Autowired private CompanyRepository companyRepository;
    @Autowired private UserRepository userRepository;

    private long samsungId;
    private long penguin2Id;

    @BeforeEach
    void setUp() {
        clock.set(FixedTradingClockConfig.KR_TRADING_11AM);
        Instant asOf = OffsetDateTime.parse(FixedTradingClockConfig.KR_TRADING_11AM).toInstant();
        Company samsung = companyRepository.findByIndustryAndMarketOrderByCode("semiconductor", "KR").stream()
                .filter(c -> c.getCode().equals("005930")).findFirst().orElseThrow();
        samsungId = samsung.getId();
        redis.opsForValue().set("price:KR:005930", "71200.0000|70000.0000|" + asOf.getEpochSecond());
        penguin2Id = userRepository.findByGoogleSub("mock-sub-2").orElseThrow().getId();
    }

    @Test
    void orderPanel_anonymous_hasContractTopLevelFields_withNullPrivateFields() throws Exception {
        JsonNode body = objectMapper.readTree(mvc.perform(get("/api/companies/{id}/order-panel", samsungId))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());

        assertThat(fieldNames(body))
                .containsAll(List.of("market", "quote", "fx", "cashKrw", "holdingQty", "maxBuyQty"));
        assertThat(fieldNames(body.get("market")))
                .containsAll(List.of("open", "nextOpenAt", "closesAt"));
        assertThat(body.get("cashKrw").isNull()).isTrue();
        assertThat(body.get("maxBuyQty").isNull()).isTrue();
    }

    @Test
    void orderPanel_loggedIn_fillsPrivateFields() throws Exception {
        JsonNode body = objectMapper.readTree(mvc.perform(get("/api/companies/{id}/order-panel", samsungId)
                        .with(penguin2()))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());

        assertThat(body.get("cashKrw").asLong()).isEqualTo(10_000_000L);
        assertThat(body.get("holdingQty").asInt()).isZero();
        assertThat(body.get("maxBuyQty").isInt()).isTrue();
        assertThat(body.get("market").get("open").asBoolean()).isTrue();
    }

    @Test
    void preview_and_result_haveContractTopLevelFields() throws Exception {
        JsonNode preview = objectMapper.readTree(mvc.perform(post("/api/orders/preview")
                        .with(penguin2()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"companyId\":" + samsungId + ",\"side\":\"buy\",\"qty\":3}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());

        // Costs + OrderPreview 필수
        assertThat(fieldNames(preview)).containsAll(List.of(
                "amountKrw", "feeKrw", "taxKrw", "settleKrw", "cashAfterKrw",
                "clientOrderId", "company", "side", "qty", "priceLocal", "fx", "marketInfo", "capitalGains"));
        assertThat(fieldNames(preview.get("company")))
                .containsAll(List.of("id", "market", "code", "name", "industry", "currency"));

        JsonNode result = objectMapper.readTree(mvc.perform(post("/api/orders")
                        .with(penguin2()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"companyId\":" + samsungId + ",\"side\":\"buy\",\"qty\":3,\"clientOrderId\":\""
                                + preview.get("clientOrderId").asText()
                                + "\",\"saw\":{\"news\":true,\"chart\":false,\"volume\":true,\"fin\":false}}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString());

        // Costs + OrderResult 필수
        assertThat(fieldNames(result)).containsAll(List.of(
                "amountKrw", "feeKrw", "taxKrw", "settleKrw", "cashAfterKrw",
                "orderId", "executedAt", "company", "side", "qty", "priceLocal", "fx",
                "qtyBefore", "qtyAfter", "saw", "cutIn"));
        assertThat(fieldNames(result.get("saw")))
                .containsAll(List.of("news", "chart", "volume", "fin"));
    }

    private static List<String> fieldNames(JsonNode node) {
        List<String> names = new ArrayList<>();
        node.fieldNames().forEachRemaining(names::add);
        return names;
    }

    private RequestPostProcessor penguin2() {
        OidcIdToken token = new OidcIdToken("t", Instant.now(), Instant.now().plusSeconds(3600),
                Map.of("sub", "mock-sub-2"));
        var provider = new DefaultOidcUser(List.of(new SimpleGrantedAuthority("OIDC_USER")), token);
        return oidcLogin().oidcUser(PenguinPrincipal.of(provider, penguin2Id, "penguin2"));
    }
}
