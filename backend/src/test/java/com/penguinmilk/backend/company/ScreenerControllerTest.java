package com.penguinmilk.backend.company;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.penguinmilk.backend.support.PostgresRedisContainers;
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
 * {@code GET /api/companies} 통합 — 002 T040.
 *
 * <p><b>여기서 보는 것은 "카드에 무엇이 없는가"다.</b> SC-003이 <i>"카드에 재무 지표 0장"</i>을
 * 요구하고 FR-004가 필드 목록을 못박았다. 지표를 하나 더 내려 주기는 쉽고, 그러면 헌법 II의
 * 정보 위계가 카드에서 무너진다 — 3급 정보는 상세 화면에만 있어야 한다.
 *
 * <p>정렬 뱃지(FR-005)는 그 예외이므로 <b>붙어야 할 때만 붙는지</b>를 함께 본다.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("seed")
class ScreenerControllerTest extends PostgresRedisContainers {

    @Autowired
    private MockMvc mvc;

    @Autowired
    private ObjectMapper objectMapper;

    private JsonNode screen(String query) throws Exception {
        String body = mvc.perform(get("/api/companies" + query))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(body);
    }

    private static List<JsonNode> items(JsonNode screener) {
        List<JsonNode> out = new ArrayList<>();
        screener.get("items").forEach(out::add);
        return out;
    }

    /**
     * ★ SC-003 — <b>카드에 재무 지표가 없다.</b>
     *
     * <p>계약 {@code CompanyCard}의 필드는 일곱이다. 여기에 {@code per}·{@code pbr}·
     * {@code opMargin} 같은 것이 하나라도 늘면 이 단언이 깨진다 — 서버가 내려 주기 시작하면
     * 화면이 그리는 것은 시간문제다.
     */
    @Test
    @DisplayName("★ 카드 필드는 계약의 일곱 개뿐이다 — 재무 지표가 새지 않는다")
    void cardHasNoFinancialMetrics() throws Exception {
        JsonNode card = items(screen("")).getFirst();

        List<String> fields = new ArrayList<>();
        card.fieldNames().forEachRemaining(fields::add);

        assertThat(fields).containsExactlyInAnyOrder(
                "company", "price", "priceKrw", "changePct", "volumeRatio", "newsCount", "badge");
    }

    @Test
    @DisplayName("정렬을 생략하면 change — 등락률 내림차순")
    void defaultSortIsChange() throws Exception {
        JsonNode screener = screen("");
        assertThat(screener.get("sort").asText()).isEqualTo("change");

        List<Double> changes = items(screener).stream().map(c -> c.get("changePct").asDouble()).toList();
        assertThat(changes).isSortedAccordingTo((a, b) -> Double.compare(b, a));
    }

    /**
     * ★ FR-005 — {@code change}·{@code volume}에서는 <b>뱃지가 없다.</b>
     * 늘 붙이면 카드에 재무 지표가 상주하게 되고 SC-003이 깨진다.
     */
    @Test
    @DisplayName("★ change·volume 정렬에는 badge가 null이다")
    void noBadgeForChangeAndVolume() throws Exception {
        for (String sort : List.of("change", "volume")) {
            assertThat(items(screen("?sort=" + sort)))
                    .allSatisfy(card -> assertThat(card.get("badge").isNull())
                            .as("sort=%s 에서 badge", sort)
                            .isTrue());
        }
    }

    /**
     * ★ FR-005 — {@code per}·{@code revenueYoy}에서는 뱃지가 붙고 <b>업종 평균을 병기</b>한다.
     * 절대값만 주면 헌법 II 위반이다 — 사용자가 22.1이 높은지 낮은지 알 방법이 없다.
     */
    @Test
    @DisplayName("★ per 정렬에는 badge와 업종 평균이 함께 온다")
    void perSortCarriesBadgeWithIndustryAverage() throws Exception {
        List<JsonNode> cards = items(screen("?industry=semiconductor&market=KR&sort=per"));
        assertThat(cards).isNotEmpty();

        assertThat(cards).allSatisfy(card -> {
            JsonNode badge = card.get("badge");
            assertThat(badge.isNull()).as("badge 존재").isFalse();
            assertThat(badge.get("metric").asText()).isEqualTo("per");
            // 값은 결손일 수 있다(`공시 자료 없음`). 평균은 병기 자리가 있어야 한다.
            assertThat(badge.has("value")).isTrue();
            assertThat(badge.has("industryAvg")).isTrue();
        });

        // seed에 반도체 재무가 있으므로 업종 평균이 실제로 채워져야 한다.
        assertThat(cards).anySatisfy(card ->
                assertThat(card.get("badge").get("industryAvg").isNull()).isFalse());
    }

    @Test
    @DisplayName("revenueYoy 정렬의 metric 표기는 계약 enum `revenue_yoy`다 — 파라미터 이름과 다르다")
    void revenueYoyBadgeUsesContractEnum() throws Exception {
        List<JsonNode> cards = items(screen("?industry=semiconductor&sort=revenueYoy"));
        assertThat(cards).isNotEmpty();
        assertThat(cards).allSatisfy(card ->
                assertThat(card.get("badge").get("metric").asText()).isEqualTo("revenue_yoy"));
    }

    /**
     * ★ PER 오름차순에서 <b>없거나 적자가 앞에 서지 않는다</b>(FR-003).
     * 값이 있는 흑자 종목이 전부 앞에 몰려야 한다.
     */
    @Test
    @DisplayName("★ per 정렬 — 없음·적자는 값이 있는 흑자 뒤에 온다")
    void perSortPushesMissingAndLossToTail() throws Exception {
        List<JsonNode> cards = items(screen("?industry=semiconductor&sort=per"));

        int lastPositive = -1;
        int firstTail = Integer.MAX_VALUE;
        for (int i = 0; i < cards.size(); i++) {
            JsonNode value = cards.get(i).get("badge").get("value");
            boolean tail = value.isNull() || value.asDouble() < 0;
            if (tail) {
                firstTail = Math.min(firstTail, i);
            } else {
                lastPositive = Math.max(lastPositive, i);
            }
        }
        // 뒤 등급이 하나라도 있으면, 그것이 모든 흑자보다 뒤에 있어야 한다.
        if (firstTail != Integer.MAX_VALUE) {
            assertThat(firstTail).isGreaterThan(lastPositive);
        }
    }

    @Test
    @DisplayName("업종·시장 필터가 실제로 걸리고 응답이 에코한다")
    void filtersEcho() throws Exception {
        JsonNode screener = screen("?industry=semiconductor&market=KR");

        assertThat(screener.get("industry").asText()).isEqualTo("semiconductor");
        assertThat(screener.get("market").asText()).isEqualTo("KR");
        assertThat(items(screener)).allSatisfy(card -> {
            assertThat(card.get("company").get("industry").asText()).isEqualTo("semiconductor");
            assertThat(card.get("company").get("market").asText()).isEqualTo("KR");
        });
        assertThat(screener.get("count").asInt()).isEqualTo(items(screener).size());
    }

    /**
     * 요약 줄 `업종 · N종목 · 업종 평균 ±x.x%`의 평균은 <b>그 목록의 단순평균</b>이다(§2-4).
     * 모집단이 갈리면 사용자가 보는 4종목과 평균의 근거가 달라진다.
     */
    @Test
    @DisplayName("industryAvgChangePct는 내려준 목록의 단순평균이다")
    void averageMatchesReturnedItems() throws Exception {
        JsonNode screener = screen("?industry=semiconductor&market=KR");
        List<JsonNode> cards = items(screener);

        double expected = cards.stream().mapToDouble(c -> c.get("changePct").asDouble()).average().orElseThrow();
        assertThat(screener.get("industryAvgChangePct").asDouble()).isCloseTo(expected, org.assertj.core.data.Offset.offset(0.01));
    }

    @Test
    @DisplayName("미국 종목은 priceKrw가 환산되고 국내는 원가와 같다")
    void priceKrwConverted() throws Exception {
        for (JsonNode card : items(screen("?industry=semiconductor"))) {
            JsonNode krw = card.get("priceKrw");
            if (krw.isNull()) {
                continue;   // 환율 성공값 부재 — FR-019, 목록은 그대로 내린다
            }
            double price = card.get("price").asDouble();
            if ("US".equals(card.get("company").get("market").asText())) {
                assertThat(krw.asDouble()).isGreaterThan(price);   // 환율 > 1
            } else {
                assertThat(krw.asDouble()).isCloseTo(price, org.assertj.core.data.Offset.offset(1.0));
            }
        }
    }

    /** 거래량 배수는 서버가 계산해 내려준다 — 화면이 다시 세지 않는다(FR-004·FR-011 단일 정의). */
    @Test
    @DisplayName("volumeRatio가 채워진다 — seed는 거래일이 충분하다")
    void volumeRatioPresent() throws Exception {
        assertThat(items(screen("?industry=semiconductor")))
                .anySatisfy(card -> assertThat(card.get("volumeRatio").isNull()).isFalse());
    }

    @Test
    @DisplayName("잘못된 정렬 값은 400이다 — 조용히 기본값으로 떨어지지 않는다")
    void rejectsUnknownSort() throws Exception {
        mvc.perform(get("/api/companies?sort=marketCap")).andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("잘못된 업종·시장도 400이다")
    void rejectsUnknownFilters() throws Exception {
        mvc.perform(get("/api/companies?industry=biotech")).andExpect(status().isBadRequest());
        mvc.perform(get("/api/companies?market=JP")).andExpect(status().isBadRequest());
    }
}
