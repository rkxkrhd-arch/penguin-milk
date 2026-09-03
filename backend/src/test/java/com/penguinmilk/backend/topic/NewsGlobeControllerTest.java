package com.penguinmilk.backend.topic;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

/**
 * {@code GET /api/news/globe} 통합 — 005 T021 (FR-003·004·005·011·018).
 *
 * <p>지구본이 도는 것만으로는 이 응답이 맞는지 알 수 없다 — 건수가 틀려도 툴팁은 뜬다.
 * 계약이 못 박은 <b>항상 5행</b>과 <b>열람 전용 3개</b>를 실제 seed로 본다.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("seed")
class NewsGlobeControllerTest extends PostgresRedisContainers {

    @Autowired
    private MockMvc mvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private NewsDateResolver dateResolver;

    private JsonNode globe() throws Exception {
        String body = mvc.perform(get("/api/news/globe"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(body);
    }

    @Test
    @DisplayName("항상 5행이다 — 토픽 0건 국가도 topicCount: 0으로 온다")
    void alwaysFiveCountries() throws Exception {
        JsonNode countries = globe().get("countries");

        assertThat(countries.size()).isEqualTo(5);
        List<String> codes = new ArrayList<>();
        countries.forEach(c -> codes.add(c.get("code").asText()));
        assertThat(codes).containsExactlyInAnyOrder("kr", "us", "cn", "jp", "de");

        // 빠진 국가를 0으로 채우지 않으면 계약의 minItems/maxItems: 5가 깨진다.
        countries.forEach(c -> assertThat(c.get("topicCount").isNull())
                .as("조회가 성공했으면 topicCount는 숫자다 — null은 '모른다'는 뜻이라 다르다")
                .isFalse());
    }

    @Test
    @DisplayName("열람 전용은 cn·jp·de 셋이다 — kr·us는 거래 가능")
    void viewOnlyIsExactlyThree() throws Exception {
        JsonNode countries = globe();

        List<String> viewOnly = new ArrayList<>();
        countries.get("countries").forEach(c -> {
            if (c.get("viewOnly").asBoolean()) viewOnly.add(c.get("code").asText());
        });

        assertThat(viewOnly).containsExactlyInAnyOrder("cn", "jp", "de");
    }

    @Test
    @DisplayName("date가 NewsDateResolver와 같다 — 툴팁 건수와 패널 헤더가 다른 날을 세면 안 된다")
    void dateMatchesResolver() throws Exception {
        LocalDate expected = dateResolver.resolve().orElse(LocalDate.now());

        assertThat(globe().get("date").asText()).isEqualTo(expected.toString());
    }

    @Test
    @DisplayName("업종 라벨 없는 토픽은 건수에 들어가지 않는다 — 007 FR-014 미노출")
    void unlabelledTopicsAreNotCounted() throws Exception {
        JsonNode countries = globe().get("countries");

        // 건수는 '업종당 1건으로 접은 뒤'의 수이므로 업종 6개를 넘을 수 없다.
        // 라벨 없는 토픽이 새면 이 상한이 깨진다.
        countries.forEach(c -> assertThat(c.get("topicCount").asInt())
                .as("%s 건수는 업종 수(6)를 넘을 수 없다", c.get("code").asText())
                .isBetween(0, 6));
    }

    @Test
    @DisplayName("industries가 건수 내림차순이고 0건 업종은 없다 (US5 T066 · FR-023)")
    void industriesAreSortedAndNonZero() throws Exception {
        JsonNode industries = globe().get("industries");
        assertThat(industries.isArray()).isTrue();

        int prev = Integer.MAX_VALUE;
        for (JsonNode i : industries) {
            int count = i.get("count").asInt();
            // 0건 업종은 담지 않는다 — 화면이 그리지 않으므로(FR-026, 계약 minimum: 1).
            assertThat(count).isGreaterThan(0);
            assertThat(count).as("건수 내림차순").isLessThanOrEqualTo(prev);
            prev = count;
        }
    }

    @Test
    @DisplayName("industries[].countries가 그 업종 토픽이 있는 국가만 담는다 (FR-023 호버 강조)")
    void industryCountriesAreTheHighlightTargets() throws Exception {
        JsonNode root = globe();

        List<String> allCodes = new ArrayList<>();
        root.get("countries").forEach(c -> allCodes.add(c.get("code").asText()));

        root.get("industries").forEach(i -> {
            JsonNode countries = i.get("countries");
            // 업종 합계만으로는 "그 업종 토픽이 있는 국가 마커만 밝게"를 만들 수 없다.
            assertThat(countries.size()).isGreaterThan(0);
            countries.forEach(c -> assertThat(allCodes).contains(c.asText()));
        });
    }

    @Test
    @DisplayName("업종 건수 합이 국가 건수 합과 같다 — 같은 집계에서 나온다 (SC-007)")
    void industryTotalMatchesCountryTotal() throws Exception {
        JsonNode root = globe();

        int byCountry = 0;
        for (JsonNode c : root.get("countries")) byCountry += c.get("topicCount").asInt();
        int byIndustry = 0;
        for (JsonNode i : root.get("industries")) byIndustry += i.get("count").asInt();

        // 국가 건수는 업종당 1건으로 접은 뒤의 수이고, 업종 건수는 업종이 그룹 키다.
        // 둘 다 "그 날 · 라벨 있는 토픽"이라 합이 같아야 한다 — 다르면 요약 줄의 N과
        // 툴팁 합계가 어긋난다.
        assertThat(byIndustry).isEqualTo(byCountry);
    }

    @Test
    @DisplayName("비로그인도 200이다 — 계약이 security: []다 (FR-018)")
    void openToAnonymous() throws Exception {
        // MockMvc에 인증을 붙이지 않았다. 401이면 SecurityConfig가 이 경로를 막은 것이다.
        mvc.perform(get("/api/news/globe"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.countries").isArray());
    }
}
