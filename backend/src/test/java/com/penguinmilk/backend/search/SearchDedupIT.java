package com.penguinmilk.backend.search;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.web.servlet.MockMvc;

/**
 * T011 — <b>SC-007: 동일 토픽이 결과에 중복 표시된 사례 0건.</b>
 *
 * <p>검색어 하나가 여러 경로로 같은 토픽에 닿는다. `반도체`는 키워드이면서 업종명이고, 어떤 토픽은
 * 제목에도 그 말이 있다 — 세 경로가 한 토픽을 가리킨다.
 *
 * <p>흔한 해법은 다 모은 뒤 {@code DISTINCT}로 지우는 것인데 그러지 않았다(R-04). 토픽을 기준으로
 * 한 번만 조회하고 조건은 {@code EXISTS}로 붙이므로 <b>한 토픽은 구조적으로 한 행</b>이다.
 * {@code DISTINCT}는 증상을 지우는 방식이라, 조건이 하나 늘었을 때 중복이 새로 생겨도 아무도 모른다.
 *
 * <p>이 테스트는 그 구조가 유지되는지 본다 — 조인이 폭발하면 여기가 먼저 깨진다.
 */
@SpringBootTest
@AutoConfigureMockMvc
class SearchDedupIT extends PostgresRedisContainers {

    @Autowired
    private MockMvc mvc;

    private static final ObjectMapper JSON = new ObjectMapper();

    /** `반도체` = 키워드 ∪ 업종명 ∪ 제목. 세 경로가 겹쳐도 행은 하나씩. */
    @Test
    @DisplayName("여러 경로로 걸리는 토픽도 결과에 한 번만 나온다")
    void aTopicReachedByManyPathsAppearsOnce() throws Exception {
        List<Long> ids = ids(search("반도체").get("items"));

        assertThat(ids).as("중복 없이").doesNotHaveDuplicates();
    }

    /** 다중 단어도 마찬가지 — 두 단어가 같은 토픽을 가리켜도 한 행이다(Edge Case 합집합). */
    @Test
    @DisplayName("다중 단어 검색에서도 중복이 없다")
    void multiWordSearchHasNoDuplicates() throws Exception {
        List<Long> ids = ids(search("반도체 수출").get("items"));

        assertThat(ids).doesNotHaveDuplicates();
    }

    /**
     * 별칭과 키워드가 동시에 매칭되는 경우(`금리` → 키워드 `금리` + 별칭 `연준`·`fed`→`금리`)
     * <b>같은 대표 키워드로 합쳐 한 번만 센다</b>(spec Edge Case).
     */
    @Test
    @DisplayName("별칭과 키워드가 같은 대표 키워드로 겹쳐도 칩이 한 번만")
    void aliasAndKeywordCollapseIntoOneChip() throws Exception {
        JsonNode result = search("금리");

        List<String> terms = new ArrayList<>();
        result.get("matchedKeywords").forEach(chip -> terms.add(chip.get("term").asText()));

        assertThat(terms).doesNotHaveDuplicates();
        assertThat(terms).contains("금리");
    }

    /**
     * {@code total}도 합집합 기준이다 — 중복을 세면 화면의 `N건`이 실제 행 수보다 커진다.
     * 한 페이지에 다 들어가는 검색어로 확인한다.
     */
    @Test
    @DisplayName("total이 실제 행 수와 맞는다 (중복을 세지 않는다)")
    void totalCountsUnionNotDuplicates() throws Exception {
        JsonNode result = search("반도체");

        long total = result.get("total").asLong();
        int rows = result.get("items").size();

        assertThat(total).as("한 페이지 안이면 total == 행 수").isEqualTo(rows);
        assertThat(result.get("hasMore").asBoolean()).isFalse();
    }

    private JsonNode search(String q) throws Exception {
        String body = mvc.perform(get("/api/search").param("q", q))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        return JSON.readTree(body);
    }

    private static List<Long> ids(JsonNode items) {
        List<Long> out = new ArrayList<>();
        items.forEach(item -> out.add(item.get("id").asLong()));
        return out;
    }
}
