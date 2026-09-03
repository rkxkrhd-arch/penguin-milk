package com.penguinmilk.backend.search;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.penguinmilk.backend.support.PostgresRedisContainers;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.web.servlet.MockMvc;

/**
 * T021 — 001 계약 {@code SearchResult}의 <b>형태</b>가 지켜지는지.
 *
 * <p>{@code OpenApiDiffTest}는 001 소유 경로만 깊게 비교하므로 {@code /api/search}의 응답 형태는
 * 여기서 본다. 값의 정확성은 {@code SearchMatchingIT}·{@code SearchDedupIT}가 맡는다 —
 * 이 테스트는 "필드가 계약대로 있는가"만 본다.
 */
@SpringBootTest
@AutoConfigureMockMvc
class SearchContractIT extends PostgresRedisContainers {

    @Autowired
    private MockMvc mvc;

    /** 계약 {@code required}의 열 필드가 전부 있어야 한다 — 하나라도 빠지면 프론트 타입이 깨진다. */
    @Test
    @DisplayName("SearchResult의 필수 필드가 전부 있다")
    void requiredFieldsArePresent() throws Exception {
        mvc.perform(get("/api/search").param("q", "반도체"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.q").exists())
                .andExpect(jsonPath("$.total").isNumber())
                .andExpect(jsonPath("$.matchedKeywords").isArray())
                .andExpect(jsonPath("$.relatedKeywords").isArray())
                .andExpect(jsonPath("$.items").isArray())
                .andExpect(jsonPath("$.daily").isArray())
                .andExpect(jsonPath("$.suggestions").isArray())
                .andExpect(jsonPath("$.page").isNumber())
                .andExpect(jsonPath("$.hasMore").isBoolean());
    }

    /** 결과 행은 계약 {@code TopicRow} + {@code articleHighlight}다. */
    @Test
    @DisplayName("결과 행이 TopicRow 형태 + articleHighlight")
    void itemsFollowTopicRowShape() throws Exception {
        mvc.perform(get("/api/search").param("q", "반도체"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].id").isNumber())
                .andExpect(jsonPath("$.items[0].date").exists())
                .andExpect(jsonPath("$.items[0].country.code").exists())
                .andExpect(jsonPath("$.items[0].country.name").exists())
                .andExpect(jsonPath("$.items[0].industry").exists())
                .andExpect(jsonPath("$.items[0].title").exists())
                .andExpect(jsonPath("$.items[0].direction").exists())
                .andExpect(jsonPath("$.items[0].impact").exists())
                .andExpect(jsonPath("$.items[0].keywords").isArray())
                // FR-011은 SHOULD라 1차는 값이 null이다. JsonPath는 null을 "없음"으로 보므로
                // doesNotExist()가 곧 "null이다"라는 뜻이다(T038에서 채우면 이 단언이 바뀐다)
                .andExpect(jsonPath("$.items[0].articleHighlight").doesNotExist());
    }

    /** 상한은 계약이 정한다 — 매칭 10 · 공출현 5 · 페이지 20. */
    @Test
    @DisplayName("배열 상한을 지킨다")
    void arrayCapsAreRespected() throws Exception {
        mvc.perform(get("/api/search").param("q", "반도체"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.matchedKeywords.length()").value(org.hamcrest.Matchers.lessThanOrEqualTo(10)))
                .andExpect(jsonPath("$.relatedKeywords.length()").value(org.hamcrest.Matchers.lessThanOrEqualTo(5)))
                .andExpect(jsonPath("$.items.length()").value(org.hamcrest.Matchers.lessThanOrEqualTo(20)));
    }

    /**
     * 공출현이 3개 미만이면 <b>빈 배열</b>이다(FR-015) — 화면이 그걸 보고 줄을 숨긴다.
     * `유가`는 목 사전에 관련 키워드가 하나뿐이라 숨겨져야 한다.
     */
    @Test
    @DisplayName("공출현이 3개 미만이면 빈 배열 — 억지로 채우지 않는다")
    void relatedChipsHiddenWhenTooFew() throws Exception {
        mvc.perform(get("/api/search").param("q", "유가"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.relatedKeywords").isEmpty());
    }

    /** 종목 별칭이 아니면 바로가기가 없다(FR-016). */
    @Test
    @DisplayName("종목 별칭이 아니면 바로가기 없음")
    void noShortcutForNonCompanyQuery() throws Exception {
        mvc.perform(get("/api/search").param("q", "반도체"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.company").doesNotExist());
    }

    /**
     * 종목 별칭 검색 자체는 언제나 성공한다. 바로가기가 채워지는지는 시세 유무에 달렸으므로
     * 여기서 단언하지 않는다 — 그 조건은 {@code SearchCompanyShortcutIT}(seed 프로파일)와
     * {@code SearchDegradationIT}(시세 실패)가 각각 결정적으로 본다.
     */
    @Test
    @DisplayName("종목 별칭 검색도 200")
    void companyAliasSearchSucceeds() throws Exception {
        mvc.perform(get("/api/search").param("q", "엔비디아"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items").isArray());
    }

    /** 비로그인도 볼 수 있다(FR-013) — 계약이 {@code security: []}다. */
    @Test
    @DisplayName("비로그인 200")
    void anonymousCanSearch() throws Exception {
        mvc.perform(get("/api/search").param("q", "금리"))
                .andExpect(status().isOk());
    }

    /** 2자 미만·공백만은 실행하지 않는다(FR-001). 계약의 {@code minLength: 2}와 같은 기준. */
    @ParameterizedTest
    @ValueSource(strings = {"반", "a", " ", "  "})
    @DisplayName("2자 미만·공백만은 400 VALIDATION")
    void tooShortIsRejected(String q) throws Exception {
        mvc.perform(get("/api/search").param("q", q))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION"))
                .andExpect(jsonPath("$.requestId").isNotEmpty());
    }

    @Test
    @DisplayName("q가 없으면 400")
    void missingQueryIsRejected() throws Exception {
        mvc.perform(get("/api/search"))
                .andExpect(status().isBadRequest());
    }

    /**
     * 계약 {@code maxLength: 50}. 긴 입력은 단어마다 {@code ILIKE '%…%'}와 trigram 비교로 번져
     * 사전 전체를 훑게 만든다 — 경계를 정확히 못박는다.
     */
    @Test
    @DisplayName("50자는 통과, 51자는 400")
    void queryLengthCapIsEnforcedAtTheContractBoundary() throws Exception {
        mvc.perform(get("/api/search").param("q", "가".repeat(50)))
                .andExpect(status().isOk());

        mvc.perform(get("/api/search").param("q", "가".repeat(51)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION"));
    }

    @Test
    @DisplayName("음수 페이지는 400")
    void negativePageIsRejected() throws Exception {
        mvc.perform(get("/api/search").param("q", "반도체").param("page", "-1"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION"));
    }
}
