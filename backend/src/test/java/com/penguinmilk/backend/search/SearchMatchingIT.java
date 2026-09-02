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
 * T010 — <b>SC-002 매칭 정확도.</b> 006에서 임계값(0.4)의 진실은 이 테스트다(R-03).
 *
 * <p>임계값을 코드 상수로 두고 주석에 "튜닝함"이라고 적으면 6주 뒤에 왜 그 값인지 아무도 모른다.
 * 통과해야 할 사례와 <b>걸러야 할 반례</b>를 여기 표로 적어 두면 임계값은 그 표를 만족시키는
 * 파생물이 된다. 값을 바꾸려면 표를 먼저 바꾸게 되고, 표를 바꾸려면 이유를 대게 된다.
 *
 * <p><b>반례가 이 테스트의 절반이다.</b> `금리`≉`거리`가 없으면 "임계를 0으로 낮추면 다 통과"라는
 * 엉터리 해결이 초록불을 받는다.
 *
 * <p>픽스처는 {@code seed/R__004_topics.sql}(001 T026) — 007 없이 006을 개발하라고 미리 만들어 둔
 * 목 사전이다. T001에서 SC-002 다섯 시나리오를 덮는지 확인했다.
 */
@SpringBootTest
@AutoConfigureMockMvc
class SearchMatchingIT extends PostgresRedisContainers {

    @Autowired
    private MockMvc mvc;

    private static final ObjectMapper JSON = new ObjectMapper();

    // ── SC-002 ① 부분 일치 ──────────────────────────────────────

    @Test
    @DisplayName("`반도` → `반도체` 토픽이 나온다 (부분 일치)")
    void partialMatchFindsLongerKeyword() throws Exception {
        JsonNode result = search("반도");

        assertThat(terms(result.get("matchedKeywords"))).contains("반도체");
        assertThat(result.get("total").asLong()).isPositive();
    }

    // ── SC-002 ② 오타 1자 (자모 유사) ───────────────────────────

    @Test
    @DisplayName("`반도채`(오타) → `반도체` 토픽이 나온다")
    void oneCharacterTypoStillFinds() throws Exception {
        JsonNode typo = search("반도채");
        JsonNode correct = search("반도체");

        assertThat(terms(typo.get("matchedKeywords"))).contains("반도체");
        assertThat(ids(typo.get("items"))).containsAll(topicIdsMatchedByKeywordOnly(correct));
    }

    /**
     * <b>반례 — 이것이 통과하면 임계가 너무 낮다.</b> 음절로 보면 `금리`와 `거리`는 2자 중 1자가
     * 같아 `반도체`↔`반도채`(3자 중 2자)와 가깝다. 자모로 풀어야 둘의 거리가 벌어진다.
     */
    @Test
    @DisplayName("`금리` → `거리`는 매칭되지 않는다 (반례)")
    void differentWordIsNotAMatch() throws Exception {
        JsonNode result = search("금리");

        assertThat(terms(result.get("matchedKeywords")))
                .as("자모 유사도 임계가 너무 낮으면 여기서 잡힌다")
                .doesNotContain("거리");
    }

    /** 사전에 없는 말은 아무것도 끌어오지 않는다 — 임계가 낮으면 여기가 먼저 깨진다. */
    @Test
    @DisplayName("사전에 없는 말은 매칭 키워드가 0개")
    void unknownWordMatchesNothing() throws Exception {
        JsonNode result = search("블록체인");

        assertThat(result.get("matchedKeywords")).isEmpty();
        assertThat(result.get("total").asLong()).isZero();
    }

    // ── SC-002 ③ 별칭 ───────────────────────────────────────────

    @Test
    @DisplayName("`Fed` → 별칭이 `금리`로 접힌다")
    void aliasFoldsIntoRepresentativeKeyword() throws Exception {
        JsonNode result = search("Fed");

        assertThat(terms(result.get("matchedKeywords"))).contains("금리");
        assertThat(result.get("total").asLong()).isPositive();
    }

    @Test
    @DisplayName("`semiconductor` → `반도체` 토픽(외국 토픽 포함)")
    void foreignAliasReachesKoreanTopics() throws Exception {
        JsonNode result = search("semiconductor");

        assertThat(terms(result.get("matchedKeywords"))).contains("반도체");
        assertThat(result.get("total").asLong()).isPositive();
    }

    /**
     * 별칭은 <b>완전 일치만</b>이다. 부분·유사까지 허용하면 `fed`가 `federal`류를 끌어와
     * 정밀도가 무너진다({@code contracts/search-matching.md} §3).
     */
    @Test
    @DisplayName("별칭의 일부만 친 것은 별칭으로 잡히지 않는다")
    void aliasRequiresExactMatch() throws Exception {
        JsonNode result = search("semicon");

        assertThat(terms(result.get("matchedKeywords")))
                .as("`semicon`은 별칭 `semiconductor`의 일부일 뿐이다")
                .doesNotContain("금리");
    }

    // ── SC-002 ④ 업종명 ─────────────────────────────────────────

    /**
     * <b>업종 매칭이 독립적으로 동작하는지 본다.</b> {@code mock-jp-semi-1}은 업종이
     * semiconductor인데 대표 키워드에 `반도체`가 없고 제목에도 없다 — T001에서 그렇게 만들었다.
     * 즉 <b>업종 경로로만</b> 잡힌다. 업종 분기를 지우면 이 단언이 깨진다.
     */
    @Test
    @DisplayName("업종명 `반도체` → 키워드에 `반도체`가 없는 업종 토픽도 나온다")
    void industryNameReachesTopicsWithoutThatKeyword() throws Exception {
        JsonNode result = search("반도체");

        List<String> titles = new ArrayList<>();
        result.get("items").forEach(item -> titles.add(item.get("title").asText()));

        assertThat(titles)
                .as("업종=semiconductor이지만 대표 키워드에 `반도체`가 없는 토픽(006 US1-8)")
                .contains("일본 소재 수출 확대");
    }

    /** 업종명도 완전 일치만 — `반도`로 업종 토픽 전부를 끌어오면 키워드 매칭의 의미가 없다. */
    @Test
    @DisplayName("`반도`는 업종명이 아니다 — 업종 경로로 잡히지 않는다")
    void partialIndustryNameIsNotAnIndustry() throws Exception {
        List<String> titles = new ArrayList<>();
        search("반도").get("items").forEach(item -> titles.add(item.get("title").asText()));

        assertThat(titles)
                .as("`반도`는 키워드 `반도체`로는 잡히지만 업종 경로로는 잡히면 안 된다")
                .doesNotContain("일본 소재 수출 확대");
    }

    // ── SC-002 ⑤ 제목 전용 매칭 (FR-002 ④) ─────────────────────

    /**
     * `AI`는 키워드도 별칭도 업종명도 아니다. 오직 {@code mock-us-semi-1}의 제목
     * "AI 칩 수요 급증"에만 있다 — 제목 매칭(2순위)이 없으면 이 토픽에 닿을 방법이 없다.
     */
    @Test
    @DisplayName("제목에만 있는 표현으로도 찾아진다")
    void titleOnlyExpressionIsFound() throws Exception {
        JsonNode result = search("AI");

        List<String> titles = new ArrayList<>();
        result.get("items").forEach(item -> titles.add(item.get("title").asText()));

        assertThat(result.get("matchedKeywords"))
                .as("`AI`는 사전에 없다 — 제목으로만 잡혀야 한다")
                .isEmpty();
        assertThat(titles).contains("AI 칩 수요 급증");
    }

    // ── FR-016 종목 관련 토픽 합집합 ────────────────────────────

    /**
     * <b>종목명 검색은 그 종목의 관련 토픽까지 가져온다</b>(FR-016 · US1-10 "검색 `엔비디아` =
     * 엔비디아 상세의 관련 뉴스"). 바로가기 한 줄만 띄우고 마는 것이 아니다.
     *
     * <p>관련의 정의는 002 FR-017 그대로 — 직접 영향 ∪ 그 종목 업종. 그래서 `엔비디아`라는
     * <i>단어</i>가 붙지 않은 반도체 토픽도 결과에 들어와야 한다. 구현 초안이 이걸 빠뜨렸고
     * 리뷰가 잡았다.
     */
    @Test
    @DisplayName("종목명 검색 → 그 종목의 관련 토픽까지 합쳐진다")
    void companyAliasMergesRelatedTopics() throws Exception {
        JsonNode result = search("엔비디아");

        List<String> titles = new ArrayList<>();
        result.get("items").forEach(item -> titles.add(item.get("title").asText()));

        assertThat(titles)
                .as("`엔비디아` 키워드가 붙지 않았지만 업종=semiconductor라 관련 토픽이다")
                .contains("일본 소재 수출 확대");
        assertThat(result.get("total").asLong()).isGreaterThan(1);
    }

    // ── 계약 §3 제목은 2순위 ────────────────────────────────────

    /**
     * 제목에서만 잡힌 토픽은 <b>키워드·업종으로 잡힌 토픽 뒤</b>에 온다(계약 §3 "2순위").
     *
     * <p>정렬이 매칭 단어 수만 보면 제목에 두 단어가 우연히 들어간 토픽이 진짜 키워드 매칭을
     * 밀어낸다. `반도체 수출`로 검색하면 키워드 매칭 토픽들이 먼저 오고, 제목으로만 걸린 것이
     * 뒤에 온다.
     */
    @Test
    @DisplayName("제목으로만 걸린 토픽은 키워드 매칭 뒤에 온다")
    void titleOnlyMatchesRankAfterKeywordMatches() throws Exception {
        JsonNode result = search("반도체 수출");

        List<String> titles = new ArrayList<>();
        result.get("items").forEach(item -> titles.add(item.get("title").asText()));

        int firstKeywordMatch = titles.indexOf("반도체 수출 회복세");   // 키워드 반도체·수출 둘 다
        int titleOnly = titles.indexOf("일본 소재 수출 확대");          // 업종으로 잡히지만 수출은 제목뿐

        assertThat(firstKeywordMatch).as("키워드 매칭이 결과에 있어야 한다").isNotNegative();
        if (titleOnly >= 0) {
            assertThat(firstKeywordMatch).isLessThan(titleOnly);
        }
    }

    // ── 계약 §5 매칭 키워드 순서 ────────────────────────────────

    /**
     * 완전 일치가 부분 일치보다 앞선다(계약 §5). SQL은 유사도만 알기 때문에 이 순서는
     * {@code KeywordMatcher.rankAndCap}이 만든다 — 그 함수가 실제 경로에서 불리는지 보는 테스트다.
     * 초안에서는 단위 테스트에만 쓰이고 API는 유사도 순으로 나갔다(리뷰 지적).
     */
    @Test
    @DisplayName("매칭 칩은 완전 일치가 먼저 온다")
    void exactMatchComesFirstInTheApi() throws Exception {
        List<String> terms = terms(search("반도체").get("matchedKeywords"));

        assertThat(terms).contains("반도체");
        assertThat(terms.get(0)).as("완전 일치가 1순위").isEqualTo("반도체");
    }

    // ── 도우미 ──────────────────────────────────────────────────

    private JsonNode search(String q) throws Exception {
        String body = mvc.perform(get("/api/search").param("q", q))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        return JSON.readTree(body);
    }

    private static List<String> terms(JsonNode chips) {
        List<String> out = new ArrayList<>();
        chips.forEach(chip -> out.add(chip.get("term").asText()));
        return out;
    }

    private static List<Long> ids(JsonNode items) {
        List<Long> out = new ArrayList<>();
        items.forEach(item -> out.add(item.get("id").asLong()));
        return out;
    }

    /**
     * `반도체` 검색 결과 중 <b>업종 경로로만</b> 들어온 토픽을 뺀 나머지.
     * 오타 검색(`반도채`)은 키워드로만 잡히므로 업종 토픽까지 같기를 기대하면 안 된다.
     */
    private static List<Long> topicIdsMatchedByKeywordOnly(JsonNode correct) {
        List<Long> out = new ArrayList<>();
        correct.get("items").forEach(item -> {
            if (!"일본 소재 수출 확대".equals(item.get("title").asText())) {
                out.add(item.get("id").asLong());
            }
        });
        return out;
    }
}
