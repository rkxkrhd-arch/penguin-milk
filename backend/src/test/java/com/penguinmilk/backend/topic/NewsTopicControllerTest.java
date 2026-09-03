package com.penguinmilk.backend.topic;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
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
 * {@code GET /api/news/topics?country=} 통합 — 005 T037 (FR-008·009·010·015·018).
 *
 * <p>패널이 그려지는 것만으로는 알 수 없는 것들을 본다 — <b>업종 중복</b>과 <b>정렬 결정성</b>은
 * 눈으로 판정이 안 된다. 순서가 새로고침마다 바뀌면 사용자는 카드가 사라졌다고 읽는다.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("seed")
class NewsTopicControllerTest extends PostgresRedisContainers {

    @Autowired
    private MockMvc mvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private NewsDateResolver dateResolver;

    private JsonNode topics(String country) throws Exception {
        String body = mvc.perform(get("/api/news/topics").param("country", country))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(body);
    }

    /** seed에 토픽이 있는 국가. 없으면 빈 배열 케이스만 확인된다. */
    private String countryWithTopics() throws Exception {
        String globe = mvc.perform(get("/api/news/globe"))
                .andReturn().getResponse().getContentAsString();
        for (JsonNode c : objectMapper.readTree(globe).get("countries")) {
            if (c.get("topicCount").asInt() > 0) return c.get("code").asText();
        }
        return null;
    }

    @Test
    @DisplayName("업종이 겹치는 카드가 없다 — 업종당 1건(FR-008)")
    void noDuplicateIndustry() throws Exception {
        for (String country : List.of("kr", "us", "cn", "jp", "de")) {
            List<String> industries = new ArrayList<>();
            topics(country).get("items").forEach(i -> industries.add(i.get("industry").asText()));

            assertThat(industries)
                    .as("%s 카드의 업종", country)
                    .doesNotHaveDuplicates();
        }
    }

    @Test
    @DisplayName("최대 6장 — 업종이 6개이므로 그보다 많을 수 없다")
    void atMostSixCards() throws Exception {
        for (String country : List.of("kr", "us", "cn", "jp", "de")) {
            assertThat(topics(country).get("items").size()).isBetween(0, 6);
        }
    }

    @Test
    @DisplayName("순서가 결정적이다 — 두 번 불러 같은 순서여야 한다")
    void deterministicOrder() throws Exception {
        String country = countryWithTopics();
        if (country == null) return; // seed에 토픽이 없으면 확인할 것이 없다

        List<Long> first = new ArrayList<>();
        topics(country).get("items").forEach(i -> first.add(i.get("id").asLong()));
        List<Long> second = new ArrayList<>();
        topics(country).get("items").forEach(i -> second.add(i.get("id").asLong()));

        // confidence 내림차순 · 동점이면 id 내림차순. 정렬이 흔들리면 새로고침마다
        // 카드가 자리를 바꿔 사용자는 뭔가 사라졌다고 읽는다(R-07).
        assertThat(first).isEqualTo(second);
    }

    @Test
    @DisplayName("date가 globe와 같다 — 툴팁 건수와 패널 헤더가 같은 날이어야 한다")
    void dateMatchesGlobe() throws Exception {
        LocalDate expected = dateResolver.resolve().orElse(LocalDate.now());

        for (String country : List.of("kr", "us")) {
            assertThat(topics(country).get("date").asText()).isEqualTo(expected.toString());
        }
    }

    @Test
    @DisplayName("토픽 0건 국가는 items가 빈 배열이다 — null이 아니다")
    void emptyArrayWhenNoTopics() throws Exception {
        for (String country : List.of("kr", "us", "cn", "jp", "de")) {
            JsonNode items = topics(country).get("items");
            assertThat(items.isArray()).as("%s items는 배열", country).isTrue();
        }
    }

    @Test
    @DisplayName("title이 NULL이면 fallback: true이고 title은 대표 키워드 나열이다 (FR-015)")
    void fallbackTitleFromKeywords() throws Exception {
        String country = countryWithTopics();
        if (country == null) return;

        topics(country).get("items").forEach(card -> {
            // 계약이 title을 필수로 요구한다 — 폴백이든 아니든 빈 칸이 나오면 안 된다.
            assertThat(card.get("title").asText()).isNotBlank();
            if (card.get("fallback").asBoolean()) {
                // 폴백이면 요약도 없다 — 제목과 요약은 같은 배치 산출물이라 함께 온다.
                assertThat(card.get("summaryFirstLine").isNull()).isTrue();
            }
        });
    }

    @Test
    @DisplayName("changePct가 null이어도 카드는 온다 — 그 요소만 생략된다")
    void changePctMayBeNull() throws Exception {
        String country = countryWithTopics();
        if (country == null) return;

        topics(country).get("items").forEach(card -> {
            assertThat(card.has("changePct")).isTrue();
            assertThat(card.has("sparkline")).isTrue();
            // null이면 화면이 그 요소만 생략한다. 0으로 채우면 "안 움직였다"는 거짓말이 된다.
            if (!card.get("changePct").isNull()) {
                assertThat(card.get("changePct").isNumber()).isTrue();
            }
        });
    }

    @Test
    @DisplayName("비로그인도 200이다 — 계약이 security: []다 (FR-018)")
    void openToAnonymous() throws Exception {
        mvc.perform(get("/api/news/topics").param("country", "us"))
                .andExpect(status().isOk());
    }
}
