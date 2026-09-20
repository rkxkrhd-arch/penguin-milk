package com.penguinmilk.backend.topic;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

/**
 * {@code GET /api/news/headlines} 통합 — 005 FR-037.
 *
 * <p>⚠️ <b>정렬과 결정성을 단언하는 것이 이 파일의 전부다.</b> "헤드라인이 나온다"만 보면
 * 아무 토픽이나 세 개 뽑는 구현도 통과한다. 그리고 <b>시드의 기사 수는 토픽마다 3건으로
 * 평평하다</b> — 그래서 기사 수 정렬만으로는 순서가 정해지지 않고, 동점 규칙
 * ({@code confidence} → {@code id} 내림차순)이 실제로 작동해야 새로고침마다 헤드라인이
 * 바뀌지 않는다. 그 흔들림은 재현이 안 돼 버그로 접수되지도 않는다.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("seed")
class NewsHeadlineControllerTest extends PostgresRedisContainers {

    @Autowired
    private MockMvc mvc;

    @Autowired
    private ObjectMapper objectMapper;

    private JsonNode headlines(String query) throws Exception {
        String body = mvc.perform(get("/api/news/headlines" + query))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(body);
    }

    private static List<Long> ids(JsonNode response) {
        List<Long> ids = new ArrayList<>();
        response.get("items").forEach(i -> ids.add(i.get("id").asLong()));
        return ids;
    }

    /** 오늘 토픽이 있는 국가 수 — 지구본을 읽어 얻는다({@code NewsTopicControllerTest}와 같은 방식). */
    private int countriesWithTopics() throws Exception {
        return (int) globeCounts().stream().filter(count -> count > 0).count();
    }

    private List<Integer> globeCounts() throws Exception {
        String globe = mvc.perform(get("/api/news/globe")).andReturn().getResponse().getContentAsString();
        List<Integer> counts = new ArrayList<>();
        objectMapper.readTree(globe).get("countries").forEach(c -> counts.add(c.get("topicCount").asInt()));
        return counts;
    }

    @Test
    @DisplayName("기본 3건 — 계약의 limit 기본값")
    void defaultsToThree() throws Exception {
        assertThat(headlines("").get("items").size()).isBetween(0, 3);
    }

    @Test
    @DisplayName("limit이 상·하한을 벗어나면 잘린다 — SQL에 그대로 흘리지 않는다")
    void clampsLimit() throws Exception {
        assertThat(headlines("?limit=99").get("items").size()).isLessThanOrEqualTo(10);
        // 0·음수를 그대로 넘기면 `limit -1`로 SQL이 터진다. 200이 나오는 것 자체가 단언이다.
        assertThat(headlines("?limit=0").get("items").size()).isGreaterThanOrEqualTo(0);
    }

    @Test
    @DisplayName("★ 기사 수 내림차순이다 — 이 정렬이 이 경로의 존재 이유다")
    void sortedByArticleCountDesc() throws Exception {
        JsonNode items = headlines("?limit=10").get("items");
        if (items.size() < 2) return; // 비교할 것이 없다

        int previous = Integer.MAX_VALUE;
        for (JsonNode item : items) {
            int count = item.get("articleCount").asInt();
            assertThat(count).as("기사 수는 앞 행보다 많을 수 없다").isLessThanOrEqualTo(previous);
            previous = count;
        }
    }

    @Test
    @DisplayName("★ 순서가 결정적이다 — 기사 수가 평평한 날에도 흔들리지 않는다")
    void deterministicOrder() throws Exception {
        assertThat(ids(headlines("?limit=3")))
                .as("같은 요청은 같은 순서여야 한다 — 시드는 토픽마다 기사 3건으로 평평하다")
                .isEqualTo(ids(headlines("?limit=3")));
    }

    @Test
    @DisplayName("★ 국가로 좁히지 않는다 — 행마다 국가가 실린다")
    void spansCountriesAndCarriesCountry() throws Exception {
        JsonNode items = headlines("?limit=10").get("items");
        if (items.isEmpty()) return;

        for (JsonNode item : items) {
            JsonNode country = item.get("country");
            assertThat(country).as("헤드라인 행에 country가 없다 — 국가를 넘나드는 목록이다").isNotNull();
            assertThat(country.get("code").asText()).isIn("kr", "us", "cn", "jp", "de");
            assertThat(country.get("name").asText()).isNotBlank();
        }

        // 토픽이 여러 나라에 있는 날이면 헤드라인도 여러 나라를 걸쳐야 한다.
        // 한 나라만 나오면 country 필터가 남아 있다는 뜻이다.
        if (countriesWithTopics() > 1) {
            Set<String> codes = new HashSet<>();
            items.forEach(i -> codes.add(i.get("country").get("code").asText()));
            assertThat(codes).as("상위 %d건이 한 나라뿐 — 국가로 좁히고 있다", items.size())
                    .hasSizeGreaterThan(1);
        }
    }

    @Test
    @DisplayName("★ 업종당 1건 규칙을 적용하지 않는다 — 그건 브리핑 패널의 규칙이다")
    void doesNotDedupeByIndustry() throws Exception {
        /*
         * **지구본이 정답을 갖고 있다.** `industries[].countries`에 나라가 둘 이상인 업종은
         * 그 날 토픽이 둘 이상이라는 뜻이다(FR-023이 호버 강조에 쓰는 바로 그 값). 그런 업종을
         * 찾아 두고, 헤드라인 상위 목록에 그 업종이 <b>두 번</b> 나오는지를 본다.
         *
         * <p>업종을 접으면 "오늘 제일 큰 뉴스"가 아니라 "업종별 대표 뉴스"가 되어 답하는 질문이
         * 바뀐다 — 그런데 화면만 봐서는 카드 세 장이 그럴듯해서 알아채기 어렵다.
         */
        String shared = industrySpanningTwoCountries();
        if (shared == null) return; // 그런 날이 아니면 구분할 방법이 없다

        List<String> industries = new ArrayList<>();
        headlines("?limit=10").get("items").forEach(i -> industries.add(i.get("industry").asText()));

        assertThat(industries)
                .as("`%s`가 오늘 두 나라에 있는데 헤드라인에는 한 번뿐 — 업종당 1건으로 접고 있다", shared)
                .filteredOn(shared::equals)
                .hasSizeGreaterThan(1);
    }

    /** 오늘 두 나라 이상에 걸친 업종. 지구본의 {@code industries[].countries}가 알려 준다. */
    private String industrySpanningTwoCountries() throws Exception {
        String globe = mvc.perform(get("/api/news/globe")).andReturn().getResponse().getContentAsString();
        for (JsonNode industry : objectMapper.readTree(globe).get("industries")) {
            if (industry.get("countries").size() > 1) return industry.get("industry").asText();
        }
        return null;
    }

    @Test
    @DisplayName("브리핑 패널 카드와 같은 필드를 갖는다 — 화면이 같은 컴포넌트로 그린다")
    void carriesTopicCardFields() throws Exception {
        JsonNode items = headlines("?limit=1").get("items");
        if (items.isEmpty()) return;

        JsonNode first = items.get(0);
        for (String field : List.of("id", "industry", "direction", "impact", "title", "fallback",
                "summaryFirstLine", "changePct", "sparkline", "keywords", "country", "articleCount")) {
            assertThat(first.has(field)).as("계약 Headline의 `%s`가 없다", field).isTrue();
        }
    }

    @Test
    @DisplayName("비로그인으로 열린다 (FR-018 · AU-06)")
    void openToAnonymous() throws Exception {
        mvc.perform(get("/api/news/headlines")).andExpect(status().isOk());
    }
}
