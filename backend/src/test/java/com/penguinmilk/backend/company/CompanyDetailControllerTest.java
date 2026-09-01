package com.penguinmilk.backend.company;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

/**
 * {@code GET /api/companies/{companyId}} 통합 — 002 T016.
 *
 * <p>SC-007이 "미국 화면 100%에 달러+원 병기·기준환율·15분 지연, 국내 100%가 원화만"을 요구한다.
 * 여기서 그 갈림을 실제 seed로 확인한다.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("seed")   // SeedRunner가 Redis price:* 를 채운다 — 없으면 QUOTE_UNAVAILABLE(503)
class CompanyDetailControllerTest extends PostgresRedisContainers {

    @Autowired
    private MockMvc mvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private CompanyRepository companyRepository;

    /** findAll에 순서 보장이 없다 — id로 세워 어느 행이 뽑히는지 고정한다. */
    private long idOf(String market) {
        return companyRepository.findAll().stream()
                .filter(c -> market.equals(c.getMarket()))
                .map(Company::getId)
                .sorted()
                .findFirst()
                .orElseThrow(() -> new IllegalStateException(market + " 종목이 seed에 없다"));
    }

    private JsonNode detail(long id) throws Exception {
        String body = mvc.perform(get("/api/companies/" + id))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(body);
    }

    @Test
    @DisplayName("★ 미국 종목은 기준환율과 15분 지연이 있다 — SC-007")
    void usCompanyHasFxAndDelay() throws Exception {
        JsonNode d = detail(idOf("US"));

        assertThat(d.get("company").get("currency").asText()).isEqualTo("USD");
        assertThat(d.get("fx").isNull()).as("미국은 기준환율이 있어야 한다").isFalse();
        assertThat(d.get("fx").has("rate")).isTrue();
        assertThat(d.get("fx").has("asOf")).isTrue();
        assertThat(d.get("fx").has("stale")).isTrue();
        assertThat(d.get("quote").get("delayedMinutes").asInt())
                .as("미국은 15분 지연(001 FR-016 · GL-07)")
                .isEqualTo(15);
    }

    @Test
    @DisplayName("★ 국내 종목은 기준환율도 지연도 없다 — SC-007")
    void krCompanyHasNoFx() throws Exception {
        JsonNode d = detail(idOf("KR"));

        assertThat(d.get("company").get("currency").asText()).isEqualTo("KRW");
        assertThat(d.get("fx").isNull()).as("국내는 기준환율 줄이 없다").isTrue();
        assertThat(d.get("quote").get("delayedMinutes").asInt()).isZero();
    }

    @Test
    @DisplayName("원화 환산 값이 있다 — 국내는 현재가 그대로, 미국은 환율 곱")
    void priceKrwIsPresent() throws Exception {
        JsonNode kr = detail(idOf("KR"));
        assertThat(kr.get("priceKrw").isNull()).isFalse();
        // 원 단위 사사오입이다. longValue()로 비교하면 소수 .5 이상인 종목에서 1원 차이로 깨진다 —
        // seed KR 24행 중 절반이 그렇다.
        assertThat(kr.get("priceKrw").asLong())
                .isEqualTo(kr.get("quote").get("price").decimalValue()
                        .setScale(0, java.math.RoundingMode.HALF_UP).longValue());

        JsonNode us = detail(idOf("US"));
        assertThat(us.get("priceKrw").isNull()).isFalse();
        assertThat(us.get("priceKrw").asLong())
                .as("달러 현재가보다 커야 한다 — 환율이 곱해졌다면")
                .isGreaterThan(us.get("quote").get("price").decimalValue().longValue());
    }

    @Test
    @DisplayName("52주 위치가 있고 최고 ≥ 최저다")
    void week52IsConsistent() throws Exception {
        JsonNode w = detail(idOf("KR")).get("week52");

        assertThat(w.isNull()).as("seed에 90거래일이 있으므로 52주 위치가 나온다").isFalse();
        assertThat(w.get("high").decimalValue())
                .isGreaterThanOrEqualTo(w.get("low").decimalValue());
        assertThat(w.has("fromHighPct")).isTrue();
    }

    @Test
    @DisplayName("계약 CompanyDetail 5개 필드가 다 있다")
    void hasAllContractFields() throws Exception {
        JsonNode d = detail(idOf("US"));

        assertThat(d.has("company")).isTrue();
        assertThat(d.has("quote")).isTrue();
        assertThat(d.has("priceKrw")).isTrue();
        assertThat(d.has("week52")).isTrue();
        assertThat(d.has("fx")).isTrue();
    }

    @Test
    @DisplayName("없는 종목은 404 — 500이 아니다")
    void unknownCompanyIsNotFound() throws Exception {
        mvc.perform(get("/api/companies/999999"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("NOT_FOUND"));
    }

    @Test
    @DisplayName("비로그인도 조회한다 — FR-027 (AU-06)")
    void publicAccess() throws Exception {
        mvc.perform(get("/api/companies/" + idOf("KR")))
                .andExpect(status().isOk());
    }
}
