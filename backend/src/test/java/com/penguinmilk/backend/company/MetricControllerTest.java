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
 * {@code GET /api/companies/{companyId}/metrics} 통합 — 002 T049.
 *
 * <p><b>여기서 지키는 것 둘.</b>
 *
 * <ol>
 *   <li><b>항상 일곱 개</b> — 값이 없거나 업종 평균이 없어도 항목은 온다. 서버가 골라 내리면
 *       감추는 판단이 두 곳으로 갈린다(FR-023a는 그걸 화면 쪽에 두었다)</li>
 *   <li><b>{@code caveat}가 하나도 비어 있지 않다</b> — 헌법 II가 `다만` 줄 생략을 금지하고
 *       SC-002가 <i>"툴팁 7개의 100%에 `다만` 줄"</i>을 요구한다</li>
 * </ol>
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("seed")
class MetricControllerTest extends PostgresRedisContainers {

    /** 계약 {@code Metric.metric} enum — 이 순서로 와야 한다(`screens.md S5` 3열 배치). */
    private static final List<String> METRICS =
            List.of("per", "pbr", "revenue_yoy", "op_yoy", "op_margin", "debt_ratio", "ocf_sign");

    @Autowired
    private MockMvc mvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private CompanyRepository companyRepository;

    private long anyCompanyId() {
        return companyRepository.findAll().stream().map(Company::getId).sorted().findFirst()
                .orElseThrow(() -> new IllegalStateException("seed에 종목이 없다"));
    }

    /**
     * 표본 — 업종·시장·결손이 섞이도록 고른다.
     *
     * <p>예전에는 네 테스트가 각각 48종목을 순회해 <b>클래스 하나에 ~197 요청 / ~790 쿼리</b>가
     * 됐다(코드리뷰 2026-09-02). "항목마다 성립하는 불변식"은 표본으로 증명되고, 전수가
     * 실제로 필요한 것은 <b>결손 제외</b> 하나다(어느 조합에 걸리는지가 id 배치에 달려 있다).
     */
    private List<Company> sample() {
        List<Company> all = companyRepository.findAll().stream()
                .sorted(java.util.Comparator.comparing(Company::getId)).toList();
        return List.of(
                all.get(0),                       // 반도체 KR — 결손 없음
                all.get(4),                       // 반도체 US
                all.get(10),                      // 자동차 KR id 11 — PER 결손
                all.get(6),                       // id 7 — 적자 PER
                all.get(12));                     // id 13 — 부채비율 결손
    }

    private List<JsonNode> items(long companyId) throws Exception {
        String body = mvc.perform(get("/api/companies/" + companyId + "/metrics"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        List<JsonNode> out = new ArrayList<>();
        objectMapper.readTree(body).get("items").forEach(out::add);
        return out;
    }

    @Test
    @DisplayName("★ 항상 일곱 개가 계약 순서로 온다")
    void alwaysSevenInContractOrder() throws Exception {
        for (Company company : sample()) {
            List<JsonNode> items = items(company.getId());
            assertThat(items).as("종목 %s", company.getCode()).hasSize(7);
            assertThat(items.stream().map(i -> i.get("metric").asText()).toList())
                    .as("종목 %s 지표 순서", company.getCode())
                    .containsExactlyElementsOf(METRICS);
        }
    }

    /**
     * ★ SC-002 — 툴팁 7개의 100%에 `다만` 줄이 있다. 스키마가 {@code CHECK (caveat <> '')}로
     * 막지만, 시드가 비어 있거나 서비스가 문구를 못 붙이면 여기서 걸린다.
     */
    @Test
    @DisplayName("★ 일곱 개 전부 help 3줄이 채워져 있다 — `다만`이 비지 않는다")
    void everyMetricHasThreeLineHelp() throws Exception {
        for (JsonNode item : items(anyCompanyId())) {
            JsonNode help = item.get("help");
            assertThat(help.isNull()).as("%s help", item.get("metric").asText()).isFalse();
            for (String line : List.of("whatIs", "whatToLook", "caveat")) {
                assertThat(help.get(line).asText())
                        .as("%s.%s", item.get("metric").asText(), line)
                        .isNotBlank();
            }
        }
    }

    /**
     * ★ 화면은 `다만`을 <b>라벨</b>로 쓴다. 문구가 다시 `다만`으로 시작하면
     * <b>`다만  다만 이익이 …`</b>이 된다 — 시드 7행이 실제로 그랬다(T061).
     */
    @Test
    @DisplayName("★ caveat이 `다만`으로 시작하지 않는다 — 라벨과 중복되지 않는다")
    void caveatDoesNotRepeatLabel() throws Exception {
        for (JsonNode item : items(anyCompanyId())) {
            assertThat(item.get("help").get("caveat").asText())
                    .as("%s caveat", item.get("metric").asText())
                    .doesNotStartWith("다만");
        }
    }

    @Test
    @DisplayName("업종 평균과 분모가 함께 온다 — 절대값 단독 금지(헌법 II)")
    void averageAndCountTogether() throws Exception {
        for (JsonNode item : items(anyCompanyId())) {
            assertThat(item.has("industryAvg")).isTrue();
            assertThat(item.has("industryCount")).isTrue();
            // 평균이 있으면 분모가 1 이상, 없으면 0이다 — 둘이 어긋나면 화면 분수가 깨진다
            if (item.get("industryAvg").isNull()) {
                assertThat(item.get("industryCount").asInt()).isZero();
            } else {
                assertThat(item.get("industryCount").asInt()).isPositive();
            }
        }
    }

    /**
     * ★ 결손 종목이 분모에 들면 평균이 0쪽으로 끌려간다 — PER 자료가 4종목 중 3종목에만
     * 있는데 4로 나누면 업종이 실제보다 싸 보이고, 사용자는 그 평균과 자기 종목을 비교한다.
     *
     * <p>seed가 {@code id % 11 = 0}에 PER 결손, {@code id % 13 = 0}에 부채비율 결손,
     * {@code id % 7 = 0}에 적자 PER을 심는다. <b>어느 (업종, 시장) 조합에 걸리는지는
     * 종목 id 배치에 달려 있어</b> 한 조합을 지목하지 않고 전체에서 찾는다 — 반도체 국내는
     * id 1~4라 해당이 없고, 자동차 국내(id 9~12)에 {@code id 11}이 있다.
     *
     * <p><b>분모 < 업종 종목 수인 지표가 하나도 없으면</b> 결손 제외가 안 되고 있거나
     * 시드가 결손을 안 심는 것이다. 둘 다 이 가드가 잡아야 하는 상황이다.
     */
    @Test
    @DisplayName("★ 결손이 분모에서 빠진다 — industryCount < 업종 종목 수인 조합이 있다")
    void missingExcludedFromDenominator() throws Exception {
        boolean sawExclusion = false;

        for (Company company : companyRepository.findAll()) {
            int peers = companyRepository
                    .findByIndustryAndMarketOrderByCode(company.getIndustry(), company.getMarket())
                    .size();
            for (JsonNode item : items(company.getId())) {
                int count = item.get("industryCount").asInt();
                assertThat(count)
                        .as("%s %s 분모가 업종 종목 수를 넘었다", company.getCode(),
                                item.get("metric").asText())
                        .isLessThanOrEqualTo(peers);
                if (count < peers) {
                    sawExclusion = true;
                }
            }
        }

        assertThat(sawExclusion)
                .as("결손·적자가 분모에서 빠진 지표가 하나도 없다 — 제외가 안 되거나 시드가 바뀌었다")
                .isTrue();
    }

    /** FR-022 — 값이 없거나 PER이 적자면 `na`다. 모르는 값에 의미색을 칠하지 않는다. */
    @Test
    @DisplayName("값이 없으면 verdict가 na다")
    void naWhenValueMissing() throws Exception {
        for (Company company : sample()) {
            for (JsonNode item : items(company.getId())) {
                if (item.get("value").isNull()) {
                    assertThat(item.get("verdict").asText())
                            .as("%s %s", company.getCode(), item.get("metric").asText())
                            .isEqualTo("na");
                }
            }
        }
    }

    @Test
    @DisplayName("★ PER 적자는 na다 — 낮다고 초록이 되지 않는다")
    void naWhenPerNegative() throws Exception {
        boolean sawLoss = false;
        for (Company company : sample()) {
            JsonNode per = items(company.getId()).getFirst();
            if (!per.get("value").isNull() && per.get("value").asDouble() < 0) {
                sawLoss = true;
                assertThat(per.get("verdict").asText()).as("%s PER 적자", company.getCode())
                        .isEqualTo("na");
            }
        }
        // seed가 `id % 7 = 0`에 음수 PER을 심는다 — 하나도 못 봤으면 시드가 바뀐 것이다.
        assertThat(sawLoss).as("seed에 적자 PER 종목이 있어야 한다").isTrue();
    }

    /**
     * ocf_sign은 <b>양수 비율</b>이라 0~1 사이다(§2-5). 산술평균을 내면 -1~1이 되어
     * 화면 분수 표기 {@code round(avg × count)}가 음수 분자를 만든다.
     */
    @Test
    @DisplayName("ocf_sign 업종 평균은 0~1 비율이다")
    void ocfSignAverageIsRatio() throws Exception {
        JsonNode ocf = items(anyCompanyId()).getLast();
        assertThat(ocf.get("metric").asText()).isEqualTo("ocf_sign");
        if (!ocf.get("industryAvg").isNull()) {
            assertThat(ocf.get("industryAvg").asDouble()).isBetween(0.0, 1.0);
        }
    }

    @Test
    @DisplayName("없는 종목은 404다")
    void notFound() throws Exception {
        mvc.perform(get("/api/companies/999999/metrics")).andExpect(status().isNotFound());
    }
}
