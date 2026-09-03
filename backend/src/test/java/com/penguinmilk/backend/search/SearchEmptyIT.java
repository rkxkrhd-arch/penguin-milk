package com.penguinmilk.backend.search;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.penguinmilk.backend.company.CompanyRepository;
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
 * T033 — 못 찾았을 때(006 US4, FR-008·FR-009 · 계약 {@code search-matching.md} §8).
 *
 * <p><b>SC-004가 이 스토리의 게이트다</b>: "0건 화면의 100%에 급증 키워드 제안 <b>또는</b> 필터
 * 해제 안내". 그래서 0건이 되는 경로마다 <b>둘 중 하나가 반드시 있는지</b>를 본다. 빈 화면에
 * 문구만 남는 경로가 하나라도 있으면 이 스토리는 끝난 것이 아니다.
 *
 * <p>목 사전(`seed/R__004_topics.sql`)이 `관세`를 급증 시나리오로 만들어 뒀다 — 최근 7일에만
 * 8~12건이고 그 앞은 전부 0이다. 비율(최근 7일 합 ÷ 90일 일평균)로 고르므로 `관세`가 1위다.
 * 일반 키워드는 90일 내내 1~12를 오가 비율이 7 근처에 머문다.
 */
@SpringBootTest
@AutoConfigureMockMvc
class SearchEmptyIT extends PostgresRedisContainers {

    private static final ObjectMapper JSON = new ObjectMapper();

    /** 사전에 없는 말. 목 키워드 17개·별칭 8개·업종명 6개·토픽 제목 어디에도 없다. */
    private static final String UNKNOWN = "블록체인";

    @Autowired
    private MockMvc mvc;

    @Autowired
    private CompanyRepository companyRepository;

    @Test
    @DisplayName("사전에 없는 검색어 — 0건 + 급증 키워드 제안 3개")
    void unknownTermGetsSpikeSuggestions() throws Exception {
        JsonNode result = search(UNKNOWN);

        assertThat(result.get("total").asInt()).isZero();
        assertThat(result.get("matchedKeywords")).isEmpty();

        List<JsonNode> suggestions = list(result, "suggestions");
        assertThat(suggestions).hasSize(SearchService.SUGGESTIONS);
        for (JsonNode chip : suggestions) {
            assertThat(chip.get("id").isNumber()).isTrue();
            assertThat(chip.get("term").asText()).isNotBlank();
        }
    }

    /**
     * 제안은 <b>비율</b>로 고른다(계약 §8). 절대 건수로 고르면 늘 많이 나오는 말만 영원히
     * 제안돼 "요즘 많이 언급된"이 거짓말이 된다. 목 데이터에서 그 차이가 드러나는 키워드가
     * `관세`다 — 최근 7일에만 몰려 있고 90일 평균은 낮다.
     */
    @Test
    @DisplayName("최근에 튄 키워드가 앞에 온다 — 늘 많은 키워드가 아니라")
    void suggestionsRankByRatioNotVolume() throws Exception {
        List<String> terms = terms(search(UNKNOWN), "suggestions");

        assertThat(terms).contains("관세");
        assertThat(terms.get(0)).isEqualTo("관세");
    }

    /** 같은 요청을 두 번 하면 같은 순서여야 한다 — 동점 정렬을 안 정하면 화면이 매번 흔들린다. */
    @Test
    @DisplayName("제안 순서가 결정적이다")
    void suggestionsAreDeterministic() throws Exception {
        assertThat(terms(search(UNKNOWN), "suggestions"))
                .isEqualTo(terms(search(UNKNOWN), "suggestions"));
    }

    /**
     * <b>이 커밋이 계약 §8을 고친 이유가 정확히 이 경우다.</b> 판정 기준이 "매칭 키워드가 아예
     * 없음"이었다면 여기서 제안이 비어 — 해제할 필터도 없으니 빈 화면에 문구만 남고 SC-004
     * ("0건 화면 100%에 제안 또는 필터 해제 안내")를 어긴다. 기준을 `필터 유무`로 바꾼 것이
     * 그 구멍을 막는다.
     *
     * <p>픽스처는 목 사전의 {@code earnings}다 — {@code keyword}에는 있지만 {@code topic_keyword}
     * 연결이 없고, 어떤 토픽 제목에도 없고, 업종명도 아니다. 그래서 <b>키워드는 잡히는데 토픽은
     * 0건</b>이라는 상태를 만든다.
     *
     * <p>이 테스트가 없으면 구현이 {@code keywordIds.isEmpty()}로 되돌아가도 나머지 테스트가
     * 전부 통과한다(코드리뷰 2026-09-03 지적). 조건을 넓힌 이유를 지키는 것이 이 테스트다.
     */
    @Test
    @DisplayName("키워드는 잡혔지만 토픽이 0건이고 필터도 없으면 — 제안이 온다")
    void matchedButNoTopicsStillGetsSuggestions() throws Exception {
        JsonNode result = search("earnings");

        assertThat(result.get("matchedKeywords")).as("사전에 있는 말이므로 칩은 뜬다").isNotEmpty();
        assertThat(result.get("total").asInt()).as("연결된 토픽이 없다").isZero();
        assertThat(list(result, "suggestions"))
                .as("해제할 필터가 없으므로 제안이 유일한 출구다(SC-004)")
                .hasSize(SearchService.SUGGESTIONS);
    }

    /**
     * <b>필터 때문에 0건이면 제안하지 않는다.</b> 걷어내면 결과가 있는데 다른 키워드를 권하면
     * 사용자를 엉뚱한 곳으로 보낸다. 화면은 대신 필터 해제를 안내한다(계약 §8).
     */
    @Test
    @DisplayName("필터로 0건이면 제안이 비어 있다")
    void filteredToZeroGetsNoSuggestions() throws Exception {
        // `반도체`는 결과가 있지만 중국 + 금융 조합에는 없다
        JsonNode result = search("반도체", "country", "cn", "industry", "finance");

        assertThat(result.get("total").asInt()).isZero();
        assertThat(result.get("matchedKeywords")).isNotEmpty();
        assertThat(list(result, "suggestions")).isEmpty();
    }

    /** 종목 스코프도 필터다 — 진입 맥락 때문에 0건이면 해제 안내가 답이다(FR-014). */
    @Test
    @DisplayName("종목 스코프로 0건이어도 제안이 비어 있다")
    void companyScopeToZeroGetsNoSuggestions() throws Exception {
        // 태양광 토픽은 신재생 업종이라 자동차 종목과 무관하다
        JsonNode result = search("태양광", "companyId", String.valueOf(companyId("auto", "US", "TSLA")));

        assertThat(result.get("total").asInt()).isZero();
        assertThat(list(result, "suggestions")).isEmpty();
    }

    /**
     * 블랙리스트 단어는 <b>006이 따로 거르지 않는다.</b> 007이 사전에 넣지 않으므로
     * `keyword`에 애초에 없고, 자연히 "사전에 없는 검색어" 경로로 온다(spec Edge Case).
     * 여기서 특별 처리를 하면 007과 두 벌이 된다.
     */
    @Test
    @DisplayName("블랙리스트 단어는 그냥 사전에 없는 말이다")
    void blacklistedTermFallsThroughAsUnknown() throws Exception {
        JsonNode result = search("속보");

        assertThat(result.get("matchedKeywords")).isEmpty();
        assertThat(result.get("total").asInt()).isZero();
        assertThat(list(result, "suggestions")).hasSize(SearchService.SUGGESTIONS);
    }

    /** 결과가 있으면 제안은 없다 — 있으면 화면이 "못 찾았다"로 오해할 여지를 준다. */
    @Test
    @DisplayName("결과가 있으면 제안이 비어 있다")
    void resultsMeanNoSuggestions() throws Exception {
        JsonNode result = search("반도체");

        assertThat(result.get("total").asInt()).isPositive();
        assertThat(list(result, "suggestions")).isEmpty();
    }

    /** 2자 미만·공백만은 검색을 실행하지 않는다(FR-001, 계약 §1 · `minLength: 2`). */
    @Test
    @DisplayName("2자 미만과 공백만은 400 VALIDATION")
    void tooShortIsRejected() throws Exception {
        for (String q : List.of("반", " ", "  ")) {
            mvc.perform(get("/api/search").param("q", q))
                    .andExpect(status().isBadRequest());
        }
    }

    /** 비로그인도 0건 화면을 본다(FR-013) — 로그인 유도로 바뀌면 안 된다. */
    @Test
    @DisplayName("비로그인도 제안을 받는다")
    void anonymousGetsSuggestions() throws Exception {
        assertThat(list(search(UNKNOWN), "suggestions")).hasSize(SearchService.SUGGESTIONS);
    }

    // ── 도우미 ────────────────────────────────────────────────────

    private static List<JsonNode> list(JsonNode result, String field) {
        List<JsonNode> nodes = new ArrayList<>();
        result.get(field).forEach(nodes::add);
        return nodes;
    }

    private static List<String> terms(JsonNode result, String field) {
        return list(result, field).stream().map(chip -> chip.get("term").asText()).toList();
    }

    /**
     * {@code companyId}는 seed가 시퀀스로 넣으므로 코드로 찾는다 — 숫자를 박으면 seed에 묶인다.
     * {@code SearchFilterIT}와 같은 방식이다.
     *
     * <p>API의 종목 바로가기에서 id를 얻지 않는다. 그 필드는 시세 조회가 실패하면 {@code null}이
     * 되는 <b>선택적 값</b>이라(`CompanyShortcutLookup`), 이 테스트가 US4와 무관한 이유로 깨진다.
     */
    private long companyId(String industry, String market, String code) {
        return companyRepository.findByIndustryAndMarketOrderByCode(industry, market).stream()
                .filter(company -> company.getCode().equals(code))
                .findFirst()
                .orElseThrow()
                .getId();
    }

    /** @param params 이름·값 쌍 */
    private JsonNode search(String q, String... params) throws Exception {
        var request = get("/api/search").param("q", q);
        for (int i = 0; i < params.length; i += 2) {
            request = request.param(params[i], params[i + 1]);
        }
        return JSON.readTree(mvc.perform(request)
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8));
    }
}
