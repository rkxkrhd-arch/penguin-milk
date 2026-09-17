package com.penguinmilk.backend.replay;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.penguinmilk.backend.company.CompanyRepository;
import com.penguinmilk.backend.replay.calc.WeekTime;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import com.penguinmilk.backend.user.UserRepository;
import com.penguinmilk.backend.wallet.Order;
import com.penguinmilk.backend.wallet.OrderRepository;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.transaction.annotation.Transactional;

/**
 * 009 S57 — 세션 주문은 <b>그 주차 종가 · 그 주차 환율 · 주차 종료일</b>로 체결된다(FR-030·FR-039 · SC-010).
 *
 * <p>환율 as-of를 증명하기 위해 고시를 셋 넣는다: 구간 전(A) · 3주차 안(B) · 3주차 종료 뒤(C). 3주차
 * 커서에서 체결하면 B여야 한다 — A면 as-of가 안 되는 것이고, C면 미래가 새는 것이다.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("seed")
@Transactional
class ReplayOrderIT extends PostgresRedisContainers {

    private static final String FX_BEFORE = "1200.0000";
    private static final String FX_WEEK3 = "1250.0000";
    private static final String FX_AFTER = "1400.0000";

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper json;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private UserRepository users;
    @Autowired private CompanyRepository companies;
    @Autowired private OrderRepository orders;

    private long penguin2;
    private long nvda;
    private long samsung;
    private long presetId;
    private LocalDate startOn;
    private long sessionId;

    @BeforeEach
    void fixtures() throws Exception {
        penguin2 = ReplayFixtures.userId(users, "mock-sub-2");
        nvda = ReplayFixtures.companyId(companies, "US", "NVDA");
        samsung = ReplayFixtures.companyId(companies, "KR", "005930");
        startOn = ReplayFixtures.mondayWeeksAgo(8);
        presetId = ReplayFixtures.playablePreset(jdbc, startOn, 6);

        LocalDate week3End = startOn.plusDays(20);
        ReplayFixtures.fxOn(jdbc, startOn.minusDays(1), FX_BEFORE);
        ReplayFixtures.fxOn(jdbc, week3End.minusDays(2), FX_WEEK3);       // 3주차 수요일 고시
        ReplayFixtures.fxOn(jdbc, week3End.plusDays(1), FX_AFTER);        // 4주차 첫날 고시 — 3주차에 보이면 누출
        ReplayFixtures.weekMetric(jdbc, presetId, 3, nvda, week3End, "45.5", "12.1", 1);

        sessionId = json.readTree(mvc.perform(post("/api/replay/sessions").with(me()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"presetId\":" + presetId + "}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8))
                .get("id").asLong();
    }

    private RequestPostProcessor me() {
        return ReplayFixtures.login(penguin2, "mock-sub-2", "penguin2");
    }

    private void advanceTo(int week) throws Exception {
        for (int k = 1; k < week; k++) {
            mvc.perform(post("/api/replay/sessions/" + sessionId + "/advance").with(me()).with(csrf())
                            .contentType(MediaType.APPLICATION_JSON).content("{\"currentWeek\":" + k + "}"))
                    .andExpect(status().isOk());
        }
    }

    private String previewBody(long companyId, String side, int qty) {
        return "{\"companyId\":" + companyId + ",\"side\":\"" + side + "\",\"qty\":" + qty + "}";
    }

    private String confirmBody(long companyId, String side, int qty, String clientOrderId) {
        return "{\"companyId\":" + companyId + ",\"side\":\"" + side + "\",\"qty\":" + qty
                + ",\"clientOrderId\":\"" + clientOrderId + "\","
                + "\"saw\":{\"news\":true,\"chart\":false,\"volume\":true,\"fin\":false},\"sawNewsTopicIds\":[]}";
    }

    private JsonNode perform(org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder req, int status)
            throws Exception {
        return json.readTree(mvc.perform(req).andExpect(status().is(status))
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8));
    }

    @Test
    @DisplayName("★ 3주차 체결 — 가격 = 3주차 종료일 이하 마지막 종가 · 환율 = 3주차 고시(뒤 고시 아님) · 체결일 = 종료일")
    void placesAtWeekCloseWeekFxAndWeekEnd() throws Exception {
        advanceTo(3);
        LocalDate week3End = startOn.plusDays(20);
        Map<String, Object> expected = ReplayFixtures.lastClose(jdbc, nvda, week3End);
        BigDecimal expectedClose = (BigDecimal) expected.get("close_local");

        // 패널 — 주차 종가·주차 환율·시드 현금
        JsonNode panel = perform(get("/api/replay/sessions/" + sessionId + "/order-panel")
                .param("companyId", String.valueOf(nvda)).with(me()), 200);
        assertThat(panel.get("closeLocal").decimalValue()).isEqualByComparingTo(expectedClose);
        assertThat(panel.get("fx").get("rate").decimalValue()).isEqualByComparingTo(FX_WEEK3);
        assertThat(panel.get("asOf").get("weekNo").asInt()).isEqualTo(3);
        assertThat(panel.get("cashKrw").asLong()).isEqualTo(10_000_000L);
        assertThat(panel.get("tradable").asBoolean()).isTrue();
        assertThat(panel.get("maxBuyQty").asInt()).isGreaterThan(0);

        // 확인
        JsonNode preview = perform(post("/api/replay/sessions/" + sessionId + "/orders/preview").with(me()).with(csrf())
                .contentType(MediaType.APPLICATION_JSON).content(previewBody(nvda, "buy", 3)), 200);
        assertThat(preview.get("priceLocal").decimalValue()).isEqualByComparingTo(expectedClose);
        assertThat(preview.get("fx").get("rate").decimalValue()).isEqualByComparingTo(FX_WEEK3);
        long expectedAmount = expectedClose.multiply(BigDecimal.valueOf(3)).multiply(new BigDecimal(FX_WEEK3))
                .setScale(0, java.math.RoundingMode.HALF_UP).longValueExact();
        assertThat(preview.get("amountKrw").asLong()).isEqualTo(expectedAmount);
        String clientOrderId = preview.get("clientOrderId").asText();

        // 확정
        JsonNode result = perform(post("/api/replay/sessions/" + sessionId + "/orders").with(me()).with(csrf())
                .contentType(MediaType.APPLICATION_JSON).content(confirmBody(nvda, "buy", 3, clientOrderId)), 201);
        assertThat(result.get("priceLocal").decimalValue()).isEqualByComparingTo(expectedClose);
        assertThat(result.get("fx").get("rate").decimalValue()).isEqualByComparingTo(FX_WEEK3);
        assertThat(result.get("qtyAfter").asInt()).isEqualTo(3);
        assertThat(result.get("cutIn").isNull()).as("세션 체결에는 컷인이 없다").isTrue();

        Order saved = orders.findByClientOrderId(UUID.fromString(clientOrderId)).orElseThrow();
        assertThat(WeekTime.weekEndOf(saved.getExecutedAt())).as("체결 시각은 주차 종료일이다").isEqualTo(week3End);
        assertThat(saved.getExecutedAt()).isEqualTo(WeekTime.executedAt(week3End));
        assertThat(saved.getFxRate()).isEqualByComparingTo(FX_WEEK3);
        assertThat(saved.getReplayWeek()).isEqualTo(3);
        assertThat(saved.getMetricPer()).as("체결 시점 지표는 주차 재무에서").isEqualByComparingTo("45.5");
        assertThat(saved.getMetricPbr()).isEqualByComparingTo("12.1");
        assertThat(saved.getScoredAt()).as("T+1 채점 대상이 아니다").isNull();

        // 재도착은 200, 같은 결과 — 두 번 체결되지 않는다
        JsonNode again = perform(post("/api/replay/sessions/" + sessionId + "/orders").with(me()).with(csrf())
                .contentType(MediaType.APPLICATION_JSON).content(confirmBody(nvda, "buy", 3, clientOrderId)), 200);
        assertThat(again.get("orderId").asLong()).isEqualTo(result.get("orderId").asLong());
        assertThat(again.get("qtyAfter").asInt()).isEqualTo(3);
        assertThat(again.get("fx").get("rate").decimalValue()).isEqualByComparingTo(FX_WEEK3);

        // 주차 화면의 포트폴리오도 같은 종가·환율이다
        JsonNode week = perform(get("/api/replay/sessions/" + sessionId + "/week").with(me()), 200);
        assertThat(week.get("portfolio").get("positions")).hasSize(1);
        assertThat(week.get("portfolio").get("positions").get(0).get("priceLocal").decimalValue())
                .isEqualByComparingTo(expectedClose);
        assertThat(week.get("portfolio").get("fx").get("rate").decimalValue()).isEqualByComparingTo(FX_WEEK3);
        assertThat(week.get("prices")).anySatisfy(p -> {
            assertThat(p.get("company").get("id").asLong()).isEqualTo(nvda);
            assertThat(p.get("held").asBoolean()).isTrue();
            assertThat(p.get("tradeDate").asText()).isEqualTo(expected.get("trade_date").toString());
        });
        assertThat(week.get("metrics")).anySatisfy(m -> {
            assertThat(m.get("company").get("id").asLong()).isEqualTo(nvda);
            assertThat(m.get("values").get("per").decimalValue()).isEqualByComparingTo("45.5");
            assertThat(m.get("industry").get("per").get("count").asInt()).isEqualTo(1);
        });

        // 매도 — 보유보다 많이는 409, 맞게는 201
        mvc.perform(post("/api/replay/sessions/" + sessionId + "/orders/preview").with(me()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content(previewBody(nvda, "sell", 5)))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("INSUFFICIENT_QTY"));
        JsonNode sell = perform(post("/api/replay/sessions/" + sessionId + "/orders/preview").with(me()).with(csrf())
                .contentType(MediaType.APPLICATION_JSON).content(previewBody(nvda, "sell", 3)), 200);
        assertThat(sell.get("capitalGains").isNull()).as("미국 매도는 양도차익 표시").isFalse();
        perform(post("/api/replay/sessions/" + sessionId + "/orders").with(me()).with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content(confirmBody(nvda, "sell", 3, sell.get("clientOrderId").asText())), 201);
    }

    @Test
    @DisplayName("1주차 환율은 구간 전 고시(A) — 3주차 고시가 앞 주차에 새지 않는다")
    void weekOneSeesOnlyEarlierFx() throws Exception {
        JsonNode panel = perform(get("/api/replay/sessions/" + sessionId + "/order-panel")
                .param("companyId", String.valueOf(nvda)).with(me()), 200);

        assertThat(panel.get("fx").get("rate").decimalValue()).isEqualByComparingTo(FX_BEFORE);
    }

    @Test
    @DisplayName("★ 국내 종목도 거래된다 — 환율을 곱하지 않고 국내 수수료율을 쓴다(FR-022 개정, 2026-09-17)")
    void domesticCompanyTradesWithoutFx() throws Exception {
        advanceTo(3);
        LocalDate week3End = startOn.plusDays(20);
        Map<String, Object> expected = ReplayFixtures.lastClose(jdbc, samsung, week3End);
        BigDecimal expectedClose = (BigDecimal) expected.get("close_local");

        JsonNode panel = perform(get("/api/replay/sessions/" + sessionId + "/order-panel")
                .param("companyId", String.valueOf(samsung)).with(me()), 200);
        assertThat(panel.get("closeLocal").decimalValue()).isEqualByComparingTo(expectedClose);
        assertThat(panel.get("tradable").asBoolean()).isTrue();
        assertThat(panel.get("maxBuyQty").asInt()).as("환율을 곱하지 않으므로 미국 종목보다 더 많이 사진다")
                .isGreaterThan(0);

        JsonNode preview = perform(post("/api/replay/sessions/" + sessionId + "/orders/preview").with(me()).with(csrf())
                .contentType(MediaType.APPLICATION_JSON).content(previewBody(samsung, "buy", 3)), 200);
        long expectedAmount = expectedClose.multiply(BigDecimal.valueOf(3))
                .setScale(0, java.math.RoundingMode.HALF_UP).longValueExact();
        assertThat(preview.get("amountKrw").asLong()).as("이미 원화다 — 환율을 곱하지 않는다").isEqualTo(expectedAmount);
        long expectedFee = BigDecimal.valueOf(expectedAmount).multiply(new BigDecimal("0.00015"))
                .setScale(0, java.math.RoundingMode.HALF_UP).longValueExact();
        assertThat(preview.get("feeKrw").asLong()).as("국내 위탁수수료율(0.015%) — 미국 요율이 아니다")
                .isEqualTo(expectedFee);

        JsonNode result = perform(post("/api/replay/sessions/" + sessionId + "/orders").with(me()).with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content(confirmBody(samsung, "buy", 3, UUID.randomUUID().toString())), 201);
        assertThat(result.get("qtyAfter").asInt()).isEqualTo(3);

        JsonNode sell = perform(post("/api/replay/sessions/" + sessionId + "/orders/preview").with(me()).with(csrf())
                .contentType(MediaType.APPLICATION_JSON).content(previewBody(samsung, "sell", 3)), 200);
        assertThat(sell.get("capitalGains").isNull()).as("국내 매도는 양도소득세 표시가 없다(FR-026 — 미국 매도만)")
                .isTrue();
    }

    @Test
    @DisplayName("★ 한쪽 시장만 쉬는 주는 여전히 거래 가능 — 다른 시장 종목은 살 수 있다(FR-030 개정, 2026-09-17)")
    void weekWithOnlyOneMarketClosedStaysTradable() throws Exception {
        advanceTo(2);
        ReplayFixtures.closeMarket(jdbc, "US", startOn.plusDays(7), startOn.plusDays(13));

        JsonNode week = perform(get("/api/replay/sessions/" + sessionId + "/week").with(me()), 200);
        assertThat(week.get("tradable").asBoolean()).as("한국은 그 주에 열려 있다").isTrue();

        perform(post("/api/replay/sessions/" + sessionId + "/orders/preview").with(me()).with(csrf())
                .contentType(MediaType.APPLICATION_JSON).content(previewBody(samsung, "buy", 1)), 200);
    }

    @Test
    @DisplayName("★ 한국·미국 둘 다 쉬는 주는 409 MARKET_CLOSED — 평가만 하고 매매는 막는다(FR-030)")
    void weekWithoutAnyTradingDaysIsMarketClosed() throws Exception {
        advanceTo(2);
        ReplayFixtures.closeMarket(jdbc, "US", startOn.plusDays(7), startOn.plusDays(13));
        ReplayFixtures.closeMarket(jdbc, "KR", startOn.plusDays(7), startOn.plusDays(13));

        JsonNode week = perform(get("/api/replay/sessions/" + sessionId + "/week").with(me()), 200);
        assertThat(week.get("tradable").asBoolean()).isFalse();

        JsonNode panel = perform(get("/api/replay/sessions/" + sessionId + "/order-panel")
                .param("companyId", String.valueOf(nvda)).with(me()), 200);
        assertThat(panel.get("tradable").asBoolean()).isFalse();

        mvc.perform(post("/api/replay/sessions/" + sessionId + "/orders/preview").with(me()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content(previewBody(nvda, "buy", 1)))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("MARKET_CLOSED"));
        mvc.perform(post("/api/replay/sessions/" + sessionId + "/orders").with(me()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(confirmBody(nvda, "buy", 1, UUID.randomUUID().toString())))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("MARKET_CLOSED"));
    }

    @Test
    @DisplayName("끝난 세션에서는 주문이 409 — 그 뒤 매매 경로가 없다(FR-032)")
    void endedSessionRejectsOrders() throws Exception {
        mvc.perform(post("/api/replay/sessions/" + sessionId + "/finish").with(me()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"reason\":\"skip\"}"))
                .andExpect(status().isOk());

        mvc.perform(post("/api/replay/sessions/" + sessionId + "/orders/preview").with(me()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content(previewBody(nvda, "buy", 1)))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("MARKET_CLOSED"));
    }
}
