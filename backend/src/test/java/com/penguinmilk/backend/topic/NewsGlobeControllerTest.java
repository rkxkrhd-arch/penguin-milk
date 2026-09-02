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
    @DisplayName("비로그인도 200이다 — 계약이 security: []다 (FR-018)")
    void openToAnonymous() throws Exception {
        // MockMvc에 인증을 붙이지 않았다. 401이면 SecurityConfig가 이 경로를 막은 것이다.
        mvc.perform(get("/api/news/globe"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.countries").isArray());
    }
}
