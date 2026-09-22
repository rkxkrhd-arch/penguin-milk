package com.penguinmilk.backend.company;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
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
 * {@code GET /api/companies/{companyId}/chart} 통합 — 002 T015.
 *
 * <p>seed는 종목 48 × <b>최근 90거래일</b>이다(001 T025). 3M은 62 + 선행 60 = 122봉을 원하므로
 * ma60은 표시 앞부분에서 빈다 — 이건 데이터 한계지 버그가 아니다(FR-010). 그래서 여기서는
 * <b>"첫 봉부터 ma60"을 검증하지 않는다.</b> 대신 순서·구간·기간 전환을 본다.
 * 122봉 이상 쌓이는 007 이후에 ma60 전 구간 검증을 추가한다.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("seed")   // 차트는 Redis를 안 쓴다. SeedSmokeIT·CompanyDetailControllerTest와
                          // 같은 테스트 컨텍스트를 재사용하려고 맞춘다 — 빼면 컨텍스트가 하나 더 뜬다
class ChartControllerTest extends PostgresRedisContainers {

    @Autowired
    private MockMvc mvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private CompanyRepository companyRepository;

    private long anyCompanyId() {
        return companyRepository.findAll().stream()
                .map(Company::getId)
                .findFirst()
                .orElseThrow(() -> new IllegalStateException("seed 종목이 없다 — SeedRunner 확인"));
    }

    private JsonNode chart(long id, String query) throws Exception {
        String body = mvc.perform(get("/api/companies/" + id + "/chart" + query))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(body);
    }

    @Test
    @DisplayName("★ 거래일 오름차순으로 내려온다 — findRecent가 내림차순이라 뒤집히기 쉽다")
    void barsAreAscendingByDate() throws Exception {
        JsonNode bars = chart(anyCompanyId(), "").get("bars");

        assertThat(bars.size()).isGreaterThan(1);
        LocalDate prev = null;
        for (JsonNode bar : bars) {
            LocalDate d = LocalDate.parse(bar.get("date").asText());
            if (prev != null) {
                assertThat(d).isAfter(prev);
            }
            prev = d;
        }
    }

    @Test
    @DisplayName("★ 가장 최근 구간이다 — 오래된 쪽이 잘려 나왔으면 마지막 봉이 옛날이다")
    void barsEndAtTheMostRecentTradingDay() throws Exception {
        long id = anyCompanyId();
        JsonNode w2 = chart(id, "?range=2W").get("bars");
        JsonNode m3 = chart(id, "?range=3M").get("bars");
        JsonNode y1 = chart(id, "?range=1Y").get("bars");

        String w2Last = w2.get(w2.size() - 1).get("date").asText();
        String m3Last = m3.get(m3.size() - 1).get("date").asText();
        String y1Last = y1.get(y1.size() - 1).get("date").asText();

        assertThat(m3Last)
                .as("기간이 달라도 끝나는 날은 같아야 한다 — 최근에서 거슬러 올라가므로")
                .isEqualTo(y1Last);
        assertThat(w2Last)
                .as("★ 2W는 '최근 두 주'다 — 가장 짧은 구간이라 방향이 뒤집히면 여기서 먼저 드러난다")
                .isEqualTo(y1Last);
    }

    @Test
    @DisplayName("range를 생략하면 3M — 계약이 default: 3M이다")
    void defaultRangeIsThreeMonths() throws Exception {
        assertThat(chart(anyCompanyId(), "").get("range").asText()).isEqualTo("3M");
    }

    @Test
    @DisplayName("기간 탭을 바꾸면 봉 수가 바뀐다 — 2W ≤ 1M ≤ 3M")
    void rangeChangesBarCount() throws Exception {
        long id = anyCompanyId();

        int w2 = chart(id, "?range=2W").get("bars").size();
        int m1 = chart(id, "?range=1M").get("bars").size();
        int m3 = chart(id, "?range=3M").get("bars").size();

        assertThat(w2).isEqualTo(10);           // seed 90봉 > 10이라 정확히 10
        assertThat(m1).isEqualTo(21);           // seed 90봉 > 21이라 정확히 21
        assertThat(m3).isLessThanOrEqualTo(62); // seed가 90봉이라 62를 채운다
        assertThat(w2).isLessThanOrEqualTo(m1);
        assertThat(m1).isLessThanOrEqualTo(m3);
    }

    @Test
    @DisplayName("계약 Bar 8개 필드가 다 있다 — 값이 없으면 null이지 필드가 빠지진 않는다")
    void barHasAllContractFields() throws Exception {
        JsonNode bar = chart(anyCompanyId(), "").get("bars").get(0);

        assertThat(bar.has("date")).isTrue();
        assertThat(bar.has("close")).isTrue();
        assertThat(bar.has("volume")).isTrue();
        assertThat(bar.has("ma20")).isTrue();
        assertThat(bar.has("ma60")).isTrue();
        assertThat(bar.has("volumeAvg20")).isTrue();
        assertThat(bar.has("volumeRatio")).isTrue();
        assertThat(bar.has("spike")).isTrue();
    }

    @Test
    @DisplayName("spike와 volumeRatio가 어긋나지 않는다 — 경계는 단위 테스트가 본다")
    void spikeAgreesWithRatio() throws Exception {
        // 여기서 ratio >= 2.0으로 재계산하지 않는다. VolumeRatio는 경계가 흔들리지 않도록
        // 정수(volume * 20 >= 2 * running)로 판정하고 ratio는 별도 부동소수점 나눗셈이다.
        // 둘을 double로 비교하면 정확히 2배인 날에 구현이 맞는데도 테스트가 깨진다.
        // 경계는 VolumeRatioTest가 정수로 보고, 여기서는 명백한 모순만 잡는다.
        for (JsonNode bar : chart(anyCompanyId(), "?range=1Y").get("bars")) {
            JsonNode ratio = bar.get("volumeRatio");
            boolean spike = bar.get("spike").asBoolean();
            if (ratio.isNull()) {
                assertThat(spike).as("기준선이 없으면 급증이 아니다").isFalse();
            } else if (spike) {
                assertThat(ratio.asDouble()).as("급증인데 배수가 2에 한참 못 미친다").isGreaterThan(1.99);
            } else {
                assertThat(ratio.asDouble()).as("급증이 아닌데 배수가 2를 한참 넘는다").isLessThan(2.01);
            }
        }
    }

    @Test
    @DisplayName("없는 종목은 404 — 500이 아니다")
    void unknownCompanyIsNotFound() throws Exception {
        mvc.perform(get("/api/companies/999999/chart"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("NOT_FOUND"));
    }

    @Test
    @DisplayName("계약에 없는 기간은 400 — 500이 아니다")
    void badRangeIsValidationError() throws Exception {
        mvc.perform(get("/api/companies/" + anyCompanyId() + "/chart?range=3W"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION"));
    }

    @Test
    @DisplayName("비로그인도 조회한다 — FR-027 (AU-06)")
    void publicAccess() throws Exception {
        mvc.perform(get("/api/companies/" + anyCompanyId() + "/chart"))
                .andExpect(status().isOk());
    }
}
