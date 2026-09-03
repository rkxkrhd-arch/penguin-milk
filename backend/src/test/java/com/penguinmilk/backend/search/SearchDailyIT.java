package com.penguinmilk.backend.search;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.penguinmilk.backend.fx.FxStaleRule;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.web.servlet.MockMvc;

/**
 * T029 — 추이 그래프(006 US3, FR-007 · 계약 {@code search-matching.md} §10).
 *
 * <p>목 사전(`seed/R__004_topics.sql`)이 한국어 키워드마다 90일을 채운다. `관세`만 특별하다 —
 * 최근 7일에만 8~12건이고 그 앞은 전부 0이다. 007 없이 <b>급증 시나리오를 재현하려고</b> 001이
 * 그렇게 만들어 둔 데이터이고, 이 테스트가 그것을 쓴다.
 *
 * <p>일반 키워드는 공식이 {@code 1~12}를 오가므로 평균의 2배(13 이상)에 닿지 못한다 —
 * <b>급증이 없는 대조군</b>이 공짜로 생긴다. 급증만 검사하면 "전부 급증"으로 만들어도 통과한다.
 */
@SpringBootTest
@AutoConfigureMockMvc
class SearchDailyIT extends PostgresRedisContainers {

    private static final ObjectMapper JSON = new ObjectMapper();

    @Autowired
    private MockMvc mvc;

    @Test
    @DisplayName("매칭 키워드가 있으면 90일 추이가 온다")
    void trendComesBackForMatchedKeywords() throws Exception {
        List<JsonNode> daily = daily(search("반도체"));

        assertThat(daily).isNotEmpty();
        assertThat(daily).hasSizeLessThanOrEqualTo(SearchService.TREND_DAYS);
        for (JsonNode point : daily) {
            assertThat(point.hasNonNull("date")).isTrue();
            assertThat(point.get("count").isNumber()).isTrue();
            assertThat(point.get("spike").isBoolean()).isTrue();
        }
    }

    /** 오래된 순으로 와야 막대를 왼쪽부터 그릴 수 있다. 안 정하면 그래프가 매번 뒤섞인다. */
    @Test
    @DisplayName("날짜 오름차순이다")
    void pointsAreOrderedByDate() throws Exception {
        List<String> dates = daily(search("반도체")).stream()
                .map(point -> point.get("date").asText())
                .toList();

        assertThat(dates).isSorted();
        assertThat(dates).doesNotHaveDuplicates();
    }

    /**
     * <b>창은 정확히 최근 90일이다.</b> 경계를 넘는 날짜가 섞이면 막대 수가 달라지고, 분모가
     * 90 고정이므로 평균은 그대로인데 값만 늘어 급증 판정이 흔들린다.
     *
     * <p>느슨하게 잡지 않는다 — {@code TREND_DAYS + 1}을 기준으로 두면 쿼리가 91일을 돌려줘도
     * 통과한다(코드리뷰 2026-09-02). 가장 오래된 날짜가 <b>정확히</b> `오늘 - 89`여야 하고,
     * 미래 날짜도 없어야 한다.
     */
    @Test
    @DisplayName("창은 정확히 90일이고 미래 날짜가 없다")
    void windowIsExactlyNinetyDays() throws Exception {
        // 서비스가 쓰는 것과 **같은 존**으로 잰다. `LocalDate.now()`(JVM 기본)로 두면 UTC
        // 컨테이너에서 KST 00~09시에 기대값만 하루 밀려, 코드가 맞는데 테스트가 깨진다.
        // 반대로 코드가 `current_date`를 쓰던 시절에는 둘이 같이 밀려 버그를 가렸다(리뷰 지적).
        LocalDate today = LocalDate.now(FxStaleRule.KST);
        LocalDate oldest = today.minusDays(SearchService.TREND_DAYS - 1L);
        List<JsonNode> daily = daily(search("반도체"));

        assertThat(daily).hasSizeLessThanOrEqualTo(SearchService.TREND_DAYS);
        for (JsonNode point : daily) {
            LocalDate date = LocalDate.parse(point.get("date").asText());
            assertThat(date).isBetween(oldest, today);
        }
        // 목 사전이 90일을 꽉 채우므로 경계가 실제로 닿는다 — 닿지 않으면 위 단언이 헐렁하다
        assertThat(daily.getFirst().get("date").asText()).isEqualTo(oldest.toString());
    }

    /**
     * <b>여러 키워드는 날짜별로 합산한다</b>(계약 §10). 같은 날이 두 줄로 오면 화면이 막대를
     * 두 개 그린다.
     *
     * <p>`금리 환율`은 두 키워드에 걸린다. 그때도 날짜는 유일해야 하고, 합이므로 <b>한 키워드만
     * 걸리는 검색보다 크다.</b>
     */
    @Test
    @DisplayName("여러 키워드가 걸리면 날짜별로 합쳐진다")
    void multipleKeywordsAreSummedPerDate() throws Exception {
        JsonNode both = search("금리 환율");
        assertThat(both.get("matchedKeywords")).hasSizeGreaterThan(1);

        List<String> dates = daily(both).stream().map(point -> point.get("date").asText()).toList();
        assertThat(dates).doesNotHaveDuplicates();

        assertThat(sum(daily(both)))
                .as("두 키워드의 합이 한 키워드보다 커야 합산이 실제로 일어난 것이다")
                .isGreaterThan(sum(daily(search("금리"))));
    }

    /**
     * <b>일별 집계는 한국어 키워드만 있다</b>({@code seed}의 {@code where k.lang = 'ko'}).
     * 그래서 매칭은 됐는데 추이가 빈 경우가 실제로 존재한다 — 화면이 그걸 "0건인 90일"로
     * 그리면 없는 사실을 보여 주는 것이 된다. 빈 배열이어야 줄을 숨길 수 있다.
     */
    @Test
    @DisplayName("영문 키워드만 걸리면 추이가 빈 배열이다")
    void englishOnlyKeywordHasNoTrend() throws Exception {
        JsonNode result = search("earnings");

        assertThat(result.get("matchedKeywords")).isNotEmpty();
        assertThat(result.get("daily")).isEmpty();
    }

    /**
     * <b>급증이 실제로 표시된다.</b> seed의 `관세`는 앞 83일이 0이고 최근 7일만 8~12건이다 —
     * 평균이 1 근처라 최근 날들이 2배를 크게 넘는다.
     */
    @Test
    @DisplayName("급증일에 표시가 붙는다")
    void spikeIsMarked() throws Exception {
        List<JsonNode> daily = daily(search("관세"));

        assertThat(daily).isNotEmpty();
        assertThat(daily).anySatisfy(point -> assertThat(point.get("spike").asBoolean()).isTrue());
        // 급증은 최근 쪽에 몰려 있다 — 앞쪽 0건 구간이 급증이면 판정이 뒤집힌 것이다
        assertThat(daily).filteredOn(point -> point.get("spike").asBoolean())
                .allSatisfy(point -> assertThat(point.get("count").asLong()).isPositive());
    }

    /**
     * <b>0건인 날은 급증이 아니다.</b> 창이 전부 0이면 평균도 0이고 {@code 0 >= 2 × 0}이 참이라
     * 모든 막대에 불이 켜진다 — 사전에 아직 아무것도 없는 키워드가 그 상황이다.
     */
    @Test
    @DisplayName("0건인 날은 급증이 아니다")
    void zeroDaysAreNeverSpikes() throws Exception {
        assertThat(daily(search("관세")))
                .filteredOn(point -> point.get("count").asLong() == 0)
                .allSatisfy(point -> assertThat(point.get("spike").asBoolean()).isFalse());
    }

    /**
     * <b>강조가 전부면 강조가 아니다.</b> 일반 키워드는 값이 1~12를 오가 평균의 2배에 닿지
     * 못한다 — 급증이 하나도 없어야 한다. 이 대조군이 없으면 "전부 급증"으로 만들어도 위
     * 테스트가 통과한다.
     */
    @Test
    @DisplayName("평탄한 키워드에는 급증이 없다")
    void flatKeywordHasNoSpike() throws Exception {
        List<JsonNode> daily = daily(search("반도체"));

        assertThat(daily).isNotEmpty();
        assertThat(daily).allSatisfy(point -> assertThat(point.get("spike").asBoolean()).isFalse());
    }

    /** 매칭 키워드가 없으면 그릴 것이 없다 — 빈 배열이고, 쿼리도 날리지 않는다. */
    @Test
    @DisplayName("매칭 0건이면 추이는 빈 배열이다")
    void noMatchMeansEmptyTrend() throws Exception {
        JsonNode result = search("블록체인");

        assertThat(result.get("matchedKeywords")).isEmpty();
        assertThat(result.get("daily")).isEmpty();
    }

    /**
     * <b>추이는 필터를 따르지 않는다.</b> 그래프는 "이 키워드가 언제 떴는가"를 보여 주는 것이라
     * 결과 목록의 필터와 무관하다 — 계약 §10이 매칭 키워드만 입력으로 쓴다.
     *
     * <p>따르게 만들면 막대를 눌러 하루로 좁힌 순간 그래프가 막대 하나로 줄어들어, 되돌릴
     * 근거가 화면에서 사라진다.
     */
    @Test
    @DisplayName("필터를 걸어도 추이는 그대로다")
    void trendIgnoresFilters() throws Exception {
        List<JsonNode> plain = daily(search("반도체"));
        List<JsonNode> filtered = daily(search("반도체", "country", "kr", "period", "1w"));

        assertThat(filtered).hasSameSizeAs(plain);
    }

    // ── 도우미 ────────────────────────────────────────────────────

    private static long sum(List<JsonNode> points) {
        return points.stream().mapToLong(point -> point.get("count").asLong()).sum();
    }

    private static List<JsonNode> daily(JsonNode result) {
        List<JsonNode> points = new ArrayList<>();
        result.get("daily").forEach(points::add);
        return points;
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
