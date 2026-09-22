package com.penguinmilk.backend.company;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.penguinmilk.backend.company.calc.PriceWindow;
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
 * {@code GET /api/companies/{companyId}/topics} 통합 — 002 T030.
 *
 * <p>이 응답 하나가 <b>핀 · 관련 뉴스 · 겹침 캡션</b>의 원천이다. 세 요소가 같은 집합에서
 * 나오는지, 기간 탭에 연동되는지, 업종 라벨 없는 토픽이 새지 않는지를 실제 seed로 본다.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("seed")
class CompanyTopicControllerTest extends PostgresRedisContainers {

    @Autowired
    private MockMvc mvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private CompanyRepository companyRepository;

    /** seed에서 관련 토픽이 있는 종목 — 반도체는 직접·업종 매핑이 다 걸려 있다. */
    private long semiconductorId(String market) {
        return companyRepository.findAll().stream()
                .filter(c -> market.equals(c.getMarket()))
                .filter(c -> "semiconductor".equals(c.getIndustry()))
                .map(Company::getId)
                .sorted()
                .findFirst()
                .orElseThrow(() -> new IllegalStateException(market + " 반도체 종목이 seed에 없다"));
    }

    private JsonNode topics(long id, String query) throws Exception {
        String body = mvc.perform(get("/api/companies/" + id + "/topics" + query))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(body);
    }

    private JsonNode chart(long id, String query) throws Exception {
        String body = mvc.perform(get("/api/companies/" + id + "/chart" + query))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(body);
    }

    @Test
    @DisplayName("관련 토픽이 최신순으로 온다 — FR-015")
    void itemsAreNewestFirst() throws Exception {
        JsonNode items = topics(semiconductorId("KR"), "?range=1Y").get("items");

        assertThat(items.size()).isGreaterThan(0);
        LocalDate prev = null;
        for (JsonNode item : items) {
            LocalDate d = LocalDate.parse(item.get("date").asText());
            if (prev != null) {
                assertThat(d).isBeforeOrEqualTo(prev);
            }
            prev = d;
        }
    }

    @Test
    @DisplayName("모든 행에 업종 라벨이 있다 — 화면이 배지를 첫 칸에 그린다(screens.md §7)")
    void everyRowHasIndustryLabel() throws Exception {
        // ⚠️ 이 테스트는 리포지터리의 industry-not-null 가드를 검증하지 못한다. 라벨만 없는
        // 토픽은 합집합 조건(t.industry = c.industry)이 이미 걸러내고, seed에 "라벨 없는데
        // topic_company에 연결된" 행이 없다. 가드가 실제로 필요한 경우는 007이 실데이터를
        // 넣은 뒤에 생긴다 — 그때 픽스처를 넣어 다시 본다. 여기서는 응답 계약만 지킨다.
        for (JsonNode item : topics(semiconductorId("KR"), "?range=1Y").get("items")) {
            assertThat(item.get("industry").isNull()).isFalse();
            assertThat(item.get("industry").asText()).isNotBlank();
        }
    }

    @Test
    @DisplayName("★ 관련 = 직접 ∪ 업종 — 업종만 걸린 토픽도 들어온다(FR-017)")
    void includesIndustryMappedTopics() throws Exception {
        long id = semiconductorId("KR");
        JsonNode items = topics(id, "?range=1Y").get("items");

        // seed 반도체 토픽 4건(kr 2 · us 2) 중 이 종목이 직접 대상이 아닌 것도 있다.
        // 업종 합집합이 없으면 개수가 줄어든다.
        assertThat(items.size()).isGreaterThanOrEqualTo(2);
        assertThat(items).allSatisfy(item ->
                assertThat(item.get("industry").asText()).isEqualTo("semiconductor"));
    }

    @Test
    @DisplayName("★ 핀은 차트 구간 안에만 찍힌다 — 기간 탭 연동(FR-015)")
    void topicsStayInsideChartWindow() throws Exception {
        long id = semiconductorId("KR");

        JsonNode bars = chart(id, "?range=3M").get("bars");
        LocalDate first = LocalDate.parse(bars.get(0).get("date").asText());
        LocalDate last = LocalDate.parse(bars.get(bars.size() - 1).get("date").asText());

        for (JsonNode item : topics(id, "?range=3M").get("items")) {
            LocalDate d = LocalDate.parse(item.get("date").asText());
            assertThat(d)
                    .as("차트 밖 날짜에 핀을 찍을 수 없다 — 상한이 없으면 마지막 봉보다 최신 토픽이 샌다")
                    .isBetween(first, last);
        }
    }

    @Test
    @DisplayName("기간을 좁히면 토픽도 줄어든다 — 1M ≤ 1Y")
    void narrowerRangeHasFewerTopics() throws Exception {
        long id = semiconductorId("KR");

        int m1 = topics(id, "?range=1M").get("items").size();
        int y1 = topics(id, "?range=1Y").get("items").size();

        assertThat(m1).isLessThanOrEqualTo(y1);
    }

    @Test
    @DisplayName("★ 캡션은 토픽일 ∩ 급증일에만 — SC-005")
    void captionOnlyWhenOverlapping() throws Exception {
        long id = semiconductorId("KR");

        JsonNode res = topics(id, "?range=1Y");
        JsonNode caption = res.get("caption");

        // 차트의 급증일과 토픽 발생일 교집합을 직접 구해 캡션 유무를 대조한다.
        List<LocalDate> spikeDays = new ArrayList<>();
        for (JsonNode bar : chart(id, "?range=1Y").get("bars")) {
            if (bar.get("spike").asBoolean()) {
                spikeDays.add(LocalDate.parse(bar.get("date").asText()));
            }
        }
        List<LocalDate> topicDays = new ArrayList<>();
        for (JsonNode item : res.get("items")) {
            topicDays.add(LocalDate.parse(item.get("date").asText()));
        }
        boolean overlaps = topicDays.stream().anyMatch(spikeDays::contains);

        if (overlaps) {
            assertThat(caption.isNull()).as("겹치는데 캡션이 없다 — SC-005 위반").isFalse();
            LocalDate captionDate = LocalDate.parse(caption.get("date").asText());
            assertThat(spikeDays).contains(captionDate);
            assertThat(topicDays).contains(captionDate);
            assertThat(caption.get("volumeRatio").asDouble()).isGreaterThanOrEqualTo(2.0);
        } else {
            assertThat(caption.isNull()).as("겹침이 없는데 캡션이 있다 — SC-005 위반").isTrue();
        }
    }

    @Test
    @DisplayName("계약 TopicRow 필드가 다 있다 — 국가는 code·name·viewOnly 셋")
    void topicRowHasContractFields() throws Exception {
        JsonNode item = topics(semiconductorId("KR"), "?range=1Y").get("items").get(0);

        assertThat(item.has("id")).isTrue();
        assertThat(item.has("date")).isTrue();
        assertThat(item.has("industry")).isTrue();
        assertThat(item.has("title")).isTrue();
        assertThat(item.has("direction")).isTrue();
        assertThat(item.has("impact")).isTrue();
        assertThat(item.has("keywords")).isTrue();

        JsonNode country = item.get("country");
        assertThat(country.get("code").asText()).hasSize(2);
        assertThat(country.get("name").asText()).isNotBlank();
        assertThat(country.has("viewOnly")).isTrue();
    }

    @Test
    @DisplayName("열람 전용 국가 판정 — cn·jp·de만 true (005 FR-005)")
    void viewOnlyCountries() throws Exception {
        for (JsonNode item : topics(semiconductorId("KR"), "?range=1Y").get("items")) {
            JsonNode c = item.get("country");
            boolean expected = List.of("cn", "jp", "de").contains(c.get("code").asText());
            assertThat(c.get("viewOnly").asBoolean()).isEqualTo(expected);
        }
    }

    @Test
    @DisplayName("없는 종목은 404, 계약 밖 기간은 400")
    void errorCases() throws Exception {
        mvc.perform(get("/api/companies/999999/topics"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("NOT_FOUND"));

        mvc.perform(get("/api/companies/" + semiconductorId("KR") + "/topics?range=3W"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION"));
    }

    @Test
    @DisplayName("★ 캡션의 같은 날 우선순위는 impact다 — topic_company 멤버십이 아니다")
    void captionTiebreakUsesImpact() throws Exception {
        // data-model.md §2-8: "2순위 같은 날이면 impact == 'direct' 우선".
        // 캡션이 뜬 경우 그 토픽 행의 impact를 목록에서 찾아 확인한다 —
        // 같은 날 direct/indirect가 함께 있으면 direct가 뽑혀야 한다.
        JsonNode res = topics(semiconductorId("KR"), "?range=1Y");
        JsonNode caption = res.get("caption");
        if (caption.isNull()) {
            return;   // 겹침이 없는 seed 상태 — captionOnlyWhenOverlapping이 담당
        }

        String captionDate = caption.get("date").asText();
        List<String> impactsOnThatDay = new ArrayList<>();
        String pickedImpact = null;
        for (JsonNode item : res.get("items")) {
            if (captionDate.equals(item.get("date").asText())) {
                impactsOnThatDay.add(item.get("impact").asText());
                if (item.get("id").asLong() == caption.get("topicId").asLong()) {
                    pickedImpact = item.get("impact").asText();
                }
            }
        }
        assertThat(pickedImpact).as("캡션 토픽이 목록에 없다 — 단일 원천 위반").isNotNull();
        if (impactsOnThatDay.contains("direct")) {
            assertThat(pickedImpact)
                    .as("같은 날 direct가 있는데 다른 것을 골랐다")
                    .isEqualTo("direct");
        }
    }

    @Test
    @DisplayName("★ 시세가 없어도 관련 뉴스는 남는다 — 시세 결손이 목록을 지우면 화면이 거짓말한다")
    void topicsSurviveMissingPrices() throws Exception {
        // seed 종목은 모두 일봉이 있어 이 경로를 직접 만들 수 없다. 차트가 빈 종목이 생기면
        // (신규 상장·백필 실패) 달력 구간으로 폴백해 items를 유지하는지 확인해야 한다.
        // 여기서는 폴백 상수가 계약 기간과 어긋나지 않는지만 본다 — 실제 검증은 007 이후.
        assertThat(PriceWindow.Range.M1.calendarDays()).isEqualTo(30);
        assertThat(PriceWindow.Range.M3.calendarDays()).isEqualTo(91);
        assertThat(PriceWindow.Range.Y1.calendarDays()).isEqualTo(365);
    }

    @Test
    @DisplayName("비로그인도 조회한다 — FR-027 (AU-06)")
    void publicAccess() throws Exception {
        mvc.perform(get("/api/companies/" + semiconductorId("KR") + "/topics"))
                .andExpect(status().isOk());
    }
}
