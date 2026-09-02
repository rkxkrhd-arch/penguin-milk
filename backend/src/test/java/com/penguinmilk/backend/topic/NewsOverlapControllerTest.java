package com.penguinmilk.backend.topic;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.penguinmilk.backend.company.calc.VolumeRatio;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import java.time.LocalDate;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

/**
 * {@code GET /api/news/overlaps} 통합 — 005 T067 (FR-024 · FR-026 · SC-010).
 *
 * <p>이 카드가 <i>"뉴스가 종목으로 이어진다"</i>를 진입 즉시 증명한다. 그래서 <b>002 겹침 캡션과
 * 같은 종목을 지목해야</b> 하고, 다르면 같은 날 두 화면이 다른 말을 한다.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("seed")
class NewsOverlapControllerTest extends PostgresRedisContainers {

    @Autowired
    private MockMvc mvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private NewsDateResolver dateResolver;

    private JsonNode overlaps() throws Exception {
        String body = mvc.perform(get("/api/news/overlaps"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(body);
    }

    @Test
    @DisplayName("겹침이 없으면 items가 빈 배열이다 — 화면이 카드를 숨긴다 (FR-026)")
    void emptyArrayWhenNoOverlap() throws Exception {
        JsonNode items = overlaps().get("items");

        // null이 아니라 빈 배열이어야 한다. null이면 화면이 `0건` 자리표시를 그리게 된다.
        assertThat(items.isArray()).isTrue();
    }

    @Test
    @DisplayName("★ volumeRatio가 002 급증 기준을 넘는 것만 온다 (SC-010)")
    void onlySpikesAreIncluded() throws Exception {
        overlaps().get("items").forEach(item -> {
            double ratio = item.get("volumeRatio").asDouble();
            // 판정을 005가 다시 정의하지 않는다 — VolumeRatio.SPIKE_MULTIPLE이 소유한다.
            // 여기서 2를 리터럴로 쓰면 002가 기준을 바꿀 때 두 화면이 다른 종목을 지목한다.
            assertThat(ratio)
                    .as("거래량 배수는 002 급증 기준(%d배) 이상", VolumeRatio.SPIKE_MULTIPLE)
                    .isGreaterThanOrEqualTo(VolumeRatio.SPIKE_MULTIPLE);
        });
    }

    @Test
    @DisplayName("최대 3장이고 거래량 배수 내림차순이다")
    void atMostThreeSortedByRatio() throws Exception {
        JsonNode items = overlaps().get("items");

        assertThat(items.size()).isBetween(0, 3);
        double prev = Double.MAX_VALUE;
        for (JsonNode i : items) {
            double ratio = i.get("volumeRatio").asDouble();
            assertThat(ratio).isLessThanOrEqualTo(prev);
            prev = ratio;
        }
    }

    @Test
    @DisplayName("모든 항목에 토픽이 1건 이상 있다 — 겹침의 정의다")
    void everyItemHasTopics() throws Exception {
        overlaps().get("items").forEach(item -> {
            // 거래량만 튄 종목은 겹침이 아니다. 계약도 topicCount: minimum 1이다.
            assertThat(item.get("topicCount").asInt()).isGreaterThanOrEqualTo(1);
            assertThat(item.get("company").get("market").asText()).isIn("KR", "US");
        });
    }

    @Test
    @DisplayName("date가 globe·topics와 같다 — 세 화면이 같은 날을 말한다")
    void dateMatchesResolver() throws Exception {
        LocalDate expected = dateResolver.resolve().orElse(LocalDate.now());

        assertThat(overlaps().get("date").asText()).isEqualTo(expected.toString());
    }

    @Test
    @DisplayName("비로그인도 200이다 — 계약이 security: []다 (FR-018)")
    void openToAnonymous() throws Exception {
        mvc.perform(get("/api/news/overlaps")).andExpect(status().isOk());
    }
}
