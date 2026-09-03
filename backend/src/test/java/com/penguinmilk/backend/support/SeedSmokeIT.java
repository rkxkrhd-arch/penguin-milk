package com.penguinmilk.backend.support;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.penguinmilk.backend.company.CompanyRepository;
import com.penguinmilk.backend.ranking.RankingBoard;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

/**
 * -9 완료 조건의 백엔드 검증(T037) — 빈 DB에서 V1 + seed가 적용되고, SeedRunner가 Redis를 채우고,
 * 목 종목 48개가 API로 내려온다. 프론트 /stocks 확인은 프론트 담당(T035) 완료 후 quickstart §0으로.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("seed")
class SeedSmokeIT extends PostgresRedisContainers {

    @Autowired
    private MockMvc mvc;

    @Autowired
    private CompanyRepository companyRepository;

    @Autowired
    private RankingBoard rankingBoard;

    @Autowired
    private StringRedisTemplate redis;

    @Test
    void seedLoads48Companies() {
        assertThat(companyRepository.count()).isEqualTo(48);
    }

    @Test
    void seedRunnerFillsRedis() {
        assertThat(redis.opsForValue().get("price:KR:005930")).isNotNull();
        assertThat(redis.opsForValue().get("fx:usdkrw")).isNotNull();
        assertThat(rankingBoard.size()).isEqualTo(3);
    }

    @Test
    void companiesEndpointServesSeedData() throws Exception {
        mvc.perform(get("/api/companies").param("industry", "semiconductor").param("market", "KR"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.count").value(4))
                .andExpect(jsonPath("$.items[0].priceKrw").isNumber())
                .andExpect(jsonPath("$.items[0].company.name").isNotEmpty());
    }

    @Test
    void companiesWithoutFilter_returnsAll48() throws Exception {
        // -9 완료 조건 — /stocks 목 목록(T035)이 한 호출로 전체 48종목을 받는다
        mvc.perform(get("/api/companies"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.count").value(48))
                .andExpect(jsonPath("$.industry").value((Object) null))
                .andExpect(jsonPath("$.market").value((Object) null));
    }

    @Test
    void companiesInvalidEnum_returns400Validation() throws Exception {
        mvc.perform(get("/api/companies").param("market", "JP"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION"))
                .andExpect(jsonPath("$.details.market").isNotEmpty());
        mvc.perform(get("/api/companies").param("sort", "alphabetical"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION"));
    }

    @Test
    void companiesSortChange_ordersByChangePctDesc() throws Exception {
        var body = mvc.perform(get("/api/companies").param("industry", "semiconductor").param("market", "KR")
                        .param("sort", "change"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        var items = new com.fasterxml.jackson.databind.ObjectMapper().readTree(body).get("items");
        for (int i = 1; i < items.size(); i++) {
            assertThat(items.get(i - 1).get("changePct").decimalValue())
                    .isGreaterThanOrEqualTo(items.get(i).get("changePct").decimalValue());
        }
    }

    @Test
    void authMeAnonymousReturns200() throws Exception {
        mvc.perform(get("/api/auth/me"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.authenticated").value(false))
                .andExpect(jsonPath("$.nicknameConfirmed").value(false));
    }

    @Test
    void quoteEndpointServesSeedPrice() throws Exception {
        long samsungId = companyRepository.findByIndustryAndMarketOrderByCode("semiconductor", "KR")
                .stream().filter(c -> c.getCode().equals("005930")).findFirst().orElseThrow().getId();
        mvc.perform(get("/api/quotes/" + samsungId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.price").isNumber())
                .andExpect(jsonPath("$.delayedMinutes").value(0))
                .andExpect(jsonPath("$.currency").value("KRW"));
    }

    @Test
    void unknownQuoteReturns404ErrorContract() throws Exception {
        mvc.perform(get("/api/quotes/999999"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("NOT_FOUND"))
                .andExpect(jsonPath("$.requestId").isNotEmpty());
    }
}
