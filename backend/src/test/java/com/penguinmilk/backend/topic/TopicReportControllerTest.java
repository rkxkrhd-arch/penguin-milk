package com.penguinmilk.backend.topic;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import jakarta.persistence.EntityManager;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

/**
 * {@code GET /api/topics/{topicId}} 통합 — 005 T050 (FR-012~017 · SC-004 · SC-005).
 *
 * <p>화면만 봐서는 알 수 없는 것들을 본다. 특히 <b>응답에 기사 본문이 없다</b>는 것은
 * 눈으로 확인할 방법이 없고(있어도 화면이 안 그리면 모른다), 저작권 경계라 테스트가 지킨다.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("seed")
class TopicReportControllerTest extends PostgresRedisContainers {

    @Autowired
    private MockMvc mvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private EntityManager em;

    private JsonNode report(long topicId) throws Exception {
        String body = mvc.perform(get("/api/topics/{id}", topicId))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(body);
    }

    /** seed에서 열 수 있는 토픽 하나 — 업종 라벨이 있는 것. */
    private Long labelledTopicId() {
        List<?> ids = em.createNativeQuery(
                        "select id from topic where industry is not null order by id limit 1")
                .getResultList();
        return ids.isEmpty() ? null : ((Number) ids.get(0)).longValue();
    }

    @Test
    @DisplayName("발행국별 그룹과 톤 평균이 온다 — 서술이 아니라 데이터다")
    void articleGroupsWithToneAverage() throws Exception {
        Long id = labelledTopicId();
        if (id == null) {
            return;
        }

        JsonNode groups = report(id).get("articleGroups");
        assertThat(groups.isArray()).isTrue();

        groups.forEach(g -> {
            assertThat(g.has("country")).isTrue();
            assertThat(g.has("toneAvg")).isTrue();
            // 그룹에 기사가 최소 1건 있어야 한다 — 빈 그룹은 만들지 않는다(계약 minItems: 1).
            assertThat(g.get("articles").size()).isGreaterThan(0);
            // toneAvg는 숫자이거나 null이다. 문장이 오면 안 된다 — 서술 금지(FR-014).
            assertThat(g.get("toneAvg").isNumber() || g.get("toneAvg").isNull()).isTrue();
        });
    }

    @Test
    @DisplayName("★ 응답 어디에도 기사 본문이 없다 — 저장하지 않는다 (SC-004 · FR-013)")
    void noArticleBodyAnywhere() throws Exception {
        Long id = labelledTopicId();
        if (id == null) {
            return;
        }

        JsonNode root = report(id);
        List<String> fields = new ArrayList<>();
        root.findParents("articles").forEach(parent ->
                parent.get("articles").forEach(a -> a.fieldNames().forEachRemaining(fields::add)));

        // 계약의 Article은 title·source·publishedAt·tone·url뿐이다.
        // body·content·text가 생기면 저작권 경계가 무너진다 — 스키마에 컬럼조차 없다.
        assertThat(fields).doesNotContain("body", "content", "text", "fullText");
        assertThat(fields).isNotEmpty();
    }

    @Test
    @DisplayName("영향 종목에 거래 불가 종목이 없다 (SC-006)")
    void onlyTradableCompanies() throws Exception {
        Long id = labelledTopicId();
        if (id == null) {
            return;
        }

        report(id).get("companies").forEach(c -> {
            String market = c.get("company").get("market").asText();
            // 열람 전용국 종목이 칩으로 보이면 사용자가 살 수 없는 것을 사려 한다.
            assertThat(market).isIn("KR", "US");
            assertThat(c.has("representative")).isTrue();
        });
    }

    @Test
    @DisplayName("폴백 토픽은 title이 비지 않고 summary가 null이다 (FR-015)")
    void fallbackHasTitleButNoSummary() throws Exception {
        Long id = labelledTopicId();
        if (id == null) {
            return;
        }

        JsonNode root = report(id);
        assertThat(root.get("title").asText()).isNotBlank();
        if (root.get("fallback").asBoolean()) {
            assertThat(root.get("summary").isNull()).isTrue();
        }
    }

    @Test
    @DisplayName("없는 토픽은 404다")
    void missingTopicIs404() throws Exception {
        mvc.perform(get("/api/topics/{id}", 999_999_999L))
                .andExpect(status().isNotFound());
    }

    @Test
    @DisplayName("★ 업종 라벨 없는 토픽도 404다 — 저장돼 있지만 열 수 없다 (007 FR-014)")
    @Transactional
    void unlabelledTopicIs404() throws Exception {
        Number id = (Number) em.createNativeQuery("""
                        insert into topic (cluster_id, country_code, occurred_on, industry)
                        values ('unlabelled-report-test', 'kr', current_date, null)
                        returning id
                        """)
                .getSingleResult();
        em.flush();

        // 존재를 알려 줄 이유가 없다. 403으로 구분하면 "있긴 있다"는 정보를 흘리는 셈이고
        // 사용자가 할 수 있는 일도 없다.
        mvc.perform(get("/api/topics/{id}", id.longValue()))
                .andExpect(status().isNotFound());
    }

    @Test
    @DisplayName("비로그인도 200이다 — 계약이 security: []다 (FR-018)")
    void openToAnonymous() throws Exception {
        Long id = labelledTopicId();
        if (id == null) {
            return;
        }
        mvc.perform(get("/api/topics/{id}", id)).andExpect(status().isOk());
    }
}
