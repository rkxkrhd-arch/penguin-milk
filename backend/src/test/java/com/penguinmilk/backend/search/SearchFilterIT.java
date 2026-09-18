package com.penguinmilk.backend.search;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.penguinmilk.backend.company.Company;
import com.penguinmilk.backend.company.CompanyRepository;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * T025 — 필터(006 US2, FR-005·FR-007·FR-014, 계약 {@code search-matching.md} §7).
 *
 * <p>목 사전은 {@code seed/R__004_topics.sql}이고 토픽 날짜가 {@code current_date - N}이라
 * <b>기간 필터를 날짜 고정 없이 검증할 수 있다.</b> 그래서 이 테스트는 절대 건수를 단언하지 않고
 * <b>관계</b>를 단언한다 — 넓힌 필터의 건수가 좁힌 것보다 적지 않다는 관계. 절대값을 박으면
 * 007이 목 데이터를 한 줄 고칠 때마다 깨지고, 그렇게 깨지는 테스트는 결국 꺼진다.
 *
 * <p><b>{@code total}과 {@code items}를 함께 본다.</b> 둘은 같은 조건이어야 하는데(공유 상수
 * {@code SearchRepository.MATCH_WHERE}) 갈리면 화면이 `14건`이라 말하고 13개를 그린다 —
 * 사용자에게는 검색이 틀린 것으로 보인다.
 */
@SpringBootTest
@AutoConfigureMockMvc
class SearchFilterIT extends PostgresRedisContainers {

    private static final ObjectMapper JSON = new ObjectMapper();

    @Autowired
    private MockMvc mvc;

    @Autowired
    private CompanyRepository companyRepository;

    // ── 기본값 (FR-005) ────────────────────────────────────────────

    /** 파라미터가 없으면 전체다 — {@code period=all}과 같은 결과여야 한다. */
    @Test
    @DisplayName("필터가 없으면 전체 기간이다")
    void noFilterEqualsAll() throws Exception {
        assertThat(total(search("반도체"))).isEqualTo(total(search("반도체", "period", "all")));
    }

    // ── 단조 감소 (FR-005) ─────────────────────────────────────────

    /**
     * 필터를 좁힐 때 건수가 <b>늘지 않는다.</b> 이것이 깨지면 사용자는 필터를 신뢰할 수 없다 —
     * `1주`를 골랐는데 `전체`보다 많이 나오는 화면은 필터가 반대로 걸렸다는 뜻이다.
     *
     * <p>절대값이 아니라 관계를 본다. 목 데이터가 바뀌어도 이 관계는 성립해야 한다.
     */
    @Test
    @DisplayName("기간을 좁히면 건수가 늘지 않는다")
    void narrowerPeriodNeverGrows() throws Exception {
        long all = total(search("반도체", "period", "all"));
        long threeMonths = total(search("반도체", "period", "3m"));
        long oneMonth = total(search("반도체", "period", "1m"));
        long oneWeek = total(search("반도체", "period", "1w"));

        assertThat(all).isGreaterThanOrEqualTo(threeMonths);
        assertThat(threeMonths).isGreaterThanOrEqualTo(oneMonth);
        assertThat(oneMonth).isGreaterThanOrEqualTo(oneWeek);
        // 좁혀도 결과가 남아 있어야 관계 단언에 의미가 있다 — 전부 0이면 어떤 순서든 통과한다
        assertThat(oneWeek).isPositive();
        // 관계만 보면 **파라미터가 통째로 무시돼 전부 같아도** 통과한다. 실제로 줄어드는지 본다
        assertThat(oneWeek).isLessThan(all);
    }

    /**
     * 기간이 <b>실제로 무엇을 잘라내는지</b> 본다. 관계 단언(위)은 배선이 끊겨 모든 건수가
     * 같아져도 통과하므로, 회귀를 잡는 것은 이 테스트다(코드리뷰 2026-09-02).
     *
     * <p>seed의 `mock-kr-semi-2`(메모리 단가 하락 우려)는 <b>21일 전</b>이라 `1m` 안이고
     * `1w` 밖이다. 날짜를 박지 않고 제목으로 찾는 이유는 seed가 {@code current_date - N}을
     * 쓰기 때문이다.
     */
    @Test
    @DisplayName("기간 밖의 토픽은 실제로 빠진다")
    void periodActuallyExcludesOlderTopics() throws Exception {
        String olderThanAWeek = "메모리 단가 하락 우려";

        assertThat(titles(search("반도체", "period", "1m")))
                .as("21일 전 토픽은 1개월 창 안이다")
                .contains(olderThanAWeek);
        assertThat(titles(search("반도체", "period", "1w")))
                .as("21일 전 토픽이 1주 창에 남아 있으면 기간이 안 걸린 것이다")
                .doesNotContain(olderThanAWeek);
    }

    /**
     * 경계일은 <b>포함</b>이다 — 계약 §7이 {@code occurred_on >= 오늘 - N}이다.
     *
     * <p>`>`로 잘못 쓰면 딱 그날의 토픽 하나가 사라지는데, 그건 목록을 보고는 알 수 없다.
     * 그 토픽의 날짜를 그대로 {@code date}로 넣어 조회되는 것으로 경계를 확인한다.
     */
    @Test
    @DisplayName("기간 경계일의 토픽은 포함된다")
    void periodBoundaryIsInclusive() throws Exception {
        JsonNode oneWeek = search("반도체", "period", "1w");
        assertThat(items(oneWeek)).isNotEmpty();

        // 1주 창에서 가장 오래된 행 = 경계에 가장 가까운 행
        String oldest = items(oneWeek).stream()
                .map(item -> item.get("date").asText())
                .min(String::compareTo)
                .orElseThrow();

        assertThat(titles(search("반도체", "date", oldest))).isNotEmpty();
    }

    @Test
    @DisplayName("국가·업종을 더할수록 건수가 늘지 않는다")
    void addingFiltersNeverGrows() throws Exception {
        long plain = total(search("반도체"));
        long korea = total(search("반도체", "country", "kr"));
        long koreaSemi = total(search("반도체", "country", "kr", "industry", "semiconductor"));

        assertThat(plain).isGreaterThanOrEqualTo(korea);
        assertThat(korea).isGreaterThanOrEqualTo(koreaSemi);
        assertThat(koreaSemi).isPositive();
    }

    /** 필터는 결과 <b>내용</b>에도 걸려야 한다 — 건수만 줄고 남의 나라 행이 섞이면 안 된다. */
    @Test
    @DisplayName("국가 필터를 걸면 그 나라 행만 남는다")
    void countryFilterAppliesToRows() throws Exception {
        JsonNode result = search("반도체", "country", "us");

        assertThat(items(result)).isNotEmpty();
        for (JsonNode item : items(result)) {
            assertThat(item.get("country").get("code").asText()).isEqualTo("us");
        }
    }

    @Test
    @DisplayName("업종 필터를 걸면 그 업종 행만 남는다")
    void industryFilterAppliesToRows() throws Exception {
        JsonNode result = search("수출", "industry", "auto");

        assertThat(items(result)).isNotEmpty();
        for (JsonNode item : items(result)) {
            assertThat(item.get("industry").asText()).isEqualTo("auto");
        }
    }

    /**
     * 업종 <b>필터</b>는 검색어의 업종명 매칭(FR-002 ③)과 다른 것이다 — 그건 넓히고 이건 좁힌다.
     * `반도체`(업종명이면서 키워드)를 치고 업종을 {@code auto}로 걸면 교집합만 남는다.
     */
    @Test
    @DisplayName("업종명 검색어와 업종 필터가 어긋나면 교집합만 남는다")
    void industryFilterNarrowsIndustryNameSearch() throws Exception {
        JsonNode result = search("반도체", "industry", "auto");

        for (JsonNode item : items(result)) {
            assertThat(item.get("industry").asText()).isEqualTo("auto");
        }
        assertThat(total(result)).isLessThan(total(search("반도체")));
    }

    // ── date가 period를 이긴다 (FR-007 · 계약 §7) ───────────────────

    /**
     * <b>{@code date}가 {@code period}를 이긴다.</b> 추이 막대를 누르면 그 하루로 좁히고, 화면에
     * 걸려 있던 기간은 무시한다.
     *
     * <p>합쳐 걸면(그 하루 <i>그리고</i> 최근 1주) 1주 밖의 막대를 눌렀을 때 0건이 된다 —
     * 사용자는 방금 그 막대에 건수가 있는 것을 보았으므로 버그로 읽는다. 그래서 <b>1주 창 밖의
     * 날짜</b>로 검증한다.
     */
    @Test
    @DisplayName("`date`가 `period`를 이긴다 — 1주 밖의 날짜도 나온다")
    void dateBeatsPeriod() throws Exception {
        // seed의 `mock-kr-semi-2`는 21일 전이다 — `1w` 창 밖이라 period만으로는 안 나온다
        String outsideWeek = dateOf(search("반도체", "period", "3m"), "메모리 단가 하락 우려");

        assertThat(total(search("반도체", "period", "1w", "date", outsideWeek))).isPositive();
        assertThat(items(search("반도체", "period", "1w", "date", outsideWeek)))
                .allSatisfy(item -> assertThat(item.get("date").asText()).isEqualTo(outsideWeek));
    }

    @Test
    @DisplayName("`date`는 그 하루로 고정한다")
    void dateFixesOneDay() throws Exception {
        String day = dateOf(search("반도체"), "반도체 수출 회복세");

        JsonNode result = search("반도체", "date", day);

        assertThat(items(result)).isNotEmpty();
        assertThat(items(result))
                .allSatisfy(item -> assertThat(item.get("date").asText()).isEqualTo(day));
    }

    // ── 종목 스코프 (FR-014) ────────────────────────────────────────

    /**
     * 종목 스코프는 002 FR-017 관련 토픽 집합으로 <b>좁힌다</b> — 직접 영향 ∪ 그 종목의 업종.
     *
     * <p>`수출`은 제목으로 반도체·자동차 토픽에 함께 걸린다. TSLA(자동차)로 좁히면 자동차만 남는다.
     */
    @Test
    @DisplayName("종목 스코프로 좁혀진다")
    void companyScopeNarrows() throws Exception {
        long scoped = total(search("수출", "companyId", String.valueOf(companyId("auto", "US", "TSLA"))));

        assertThat(scoped).isPositive();
        assertThat(scoped).isLessThan(total(search("수출")));
    }

    /**
     * <b>스코프와 무관한 키워드면 0건이다</b>(spec Edge Case). 금리 토픽은 금융이고 TSLA는
     * 자동차라 관련 집합에 없다.
     *
     * <p>여기서 억지로 무언가를 보여 주면 안 된다 — 사용자는 종목 상세에서 들어왔으므로 그 종목과
     * 관계있는 뉴스만 기대한다. 0건이 정답이고, 화면이 스코프 해제를 안내한다.
     */
    @Test
    @DisplayName("스코프와 무관한 키워드면 0건이다")
    void companyScopeCanExcludeEverything() throws Exception {
        JsonNode result = search("금리", "companyId", String.valueOf(companyId("auto", "US", "TSLA")));

        assertThat(total(search("금리"))).as("스코프 없이는 결과가 있어야 대조가 성립한다").isPositive();
        assertThat(total(result)).isZero();
        assertThat(items(result)).isEmpty();
    }

    // ── 잘못된 값 (T024) ───────────────────────────────────────────

    /**
     * 계약 enum에 없는 값은 <b>400</b>이다. 조용히 무시하면 사용자에게는 "필터가 안 먹는다"가
     * 아니라 "결과가 저렇다"로 보인다.
     */
    @ParameterizedTest
    @CsvSource({"period, 1d", "period, week", "country, xx", "country, KR", "industry, bio", "industry, 반도체"})
    @DisplayName("계약에 없는 필터 값은 400 VALIDATION")
    void unknownFilterValueIsRejected(String name, String value) throws Exception {
        mvc.perform(get("/api/search").param("q", "반도체").param(name, value))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION"));
    }

    /** 날짜 형식이 아니면 전역 핸들러가 같은 모양으로 낸다 — 006이 따로 처리하지 않는다(R-06). */
    @Test
    @DisplayName("날짜 형식이 아니면 400 VALIDATION")
    void malformedDateIsRejected() throws Exception {
        mvc.perform(get("/api/search").param("q", "반도체").param("date", "2026-13-99"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION"));
    }

    // ── 필터와 페이지 (FR-010) ──────────────────────────────────────

    /**
     * 필터가 걸린 상태에서도 {@code hasMore}가 필터 뒤 건수를 따라야 한다. 필터를 적용하지 않은
     * 건수로 판정하면 <b>빈 다음 페이지</b>가 생겨 `더 보기`를 눌렀을 때 아무것도 안 붙는다.
     */
    @Test
    @DisplayName("필터를 좁히면 hasMore도 따라 줄어든다")
    void hasMoreFollowsTheFilteredCount() throws Exception {
        JsonNode narrow = search("반도체", "country", "kr", "industry", "semiconductor");

        assertThat(total(narrow)).isLessThanOrEqualTo(SearchService.PAGE_SIZE);
        assertThat(narrow.get("hasMore").asBoolean()).isFalse();
    }

    // ── 도우미 ────────────────────────────────────────────────────

    // ── 기준 시점 (006 FR-017 · 009 FR-053) ────────────────────────

    /**
     * <b>기준 시점 이후의 토픽은 결과에 들어오지 않는다.</b> 이 하나가 006 FR-017의 존재 이유다.
     *
     * <p>seed의 토픽 날짜가 {@code current_date - N}이라 21일 전 토픽을 기준으로 삼으면 그보다
     * 최근인 토픽들이 미래가 된다. 날짜를 박지 않고 제목으로 찾는 이유가 그것이다.
     */
    @Test
    @DisplayName("기준 시점 이후의 토픽은 빠진다")
    void asOfExcludesLaterTopics() throws Exception {
        String twentyOneDaysAgo = dateOf(search("반도체", "period", "3m"), "메모리 단가 하락 우려");
        String recent = "반도체 수출 회복세";

        assertThat(titles(search("반도체")))
                .as("기준 시점 없이는 최근 토픽이 보인다 — 이 전제가 깨지면 아래 단언이 무의미하다")
                .contains(recent);

        JsonNode result = search("반도체", "asOf", twentyOneDaysAgo);

        assertThat(titles(result))
                .as("기준 시점 이후 토픽이 남아 있으면 상한이 안 걸린 것이다")
                .doesNotContain(recent);
        assertThat(titles(result)).contains("메모리 단가 하락 우려");
    }

    /** 경계일은 <b>포함</b>이다 — {@code occurred_on <= asOf}. 그날 토픽이 사라지면 안 된다. */
    @Test
    @DisplayName("기준 시점 당일의 토픽은 포함된다")
    void asOfBoundaryIsInclusive() throws Exception {
        String day = dateOf(search("반도체", "period", "3m"), "메모리 단가 하락 우려");

        assertThat(items(search("반도체", "asOf", day)))
                .as("기준 시점 당일이 빠지면 사용자는 그 주차 기사를 못 본다")
                .anySatisfy(item -> assertThat(item.get("date").asText()).isEqualTo(day));
    }

    /**
     * <b>{@code total}과 {@code items}가 같은 조건을 본다.</b> 상한을 {@code MATCH_WHERE} 한 곳에
     * 넣은 것이 그 근거인데, 한쪽에만 들어가면 화면이 건수와 목록으로 다른 말을 한다.
     */
    @Test
    @DisplayName("기준 시점이 건수와 목록에 똑같이 걸린다")
    void asOfAppliesToTotalAndItems() throws Exception {
        String day = dateOf(search("반도체", "period", "3m"), "메모리 단가 하락 우려");

        JsonNode capped = search("반도체", "asOf", day);

        assertThat(total(capped)).isLessThan(total(search("반도체")));
        assertThat(items(capped))
                .allSatisfy(item -> assertThat(item.get("date").asText()).isLessThanOrEqualTo(day));
    }

    /**
     * <b>기간은 기준 시점에서 거꾸로 센다.</b> 오늘에서 세면 2020년 주차에서 {@code 1w}를 골랐을 때
     * 0건이 나온다 — 창과 상한이 서로 만나지 않기 때문이다.
     */
    @Test
    @DisplayName("기간이 기준 시점에서 거꾸로 센다")
    void periodCountsBackFromAsOf() throws Exception {
        String day = dateOf(search("반도체", "period", "3m"), "메모리 단가 하락 우려");

        JsonNode window = search("반도체", "asOf", day, "period", "1w");

        assertThat(total(window))
                .as("오늘에서 거꾸로 세면 그 창이 상한 밖이라 0건이 된다")
                .isPositive();
        assertThat(items(window))
                .allSatisfy(item -> assertThat(item.get("date").asText()).isLessThanOrEqualTo(day));
    }

    /**
     * 기준 시점이 없으면 지금 그대로다 — 세션 밖 검색이 달라지지 않는다(009 FR-050).
     *
     * <p>오늘을 기준으로 삼은 것과 같은 결과라야 한다. 갈리면 상한이 경계에서 하루를 먹었다는
     * 뜻이고, 그건 목록을 보고는 알 수 없다.
     */
    @Test
    @DisplayName("오늘을 기준으로 삼는 것은 기준 시점이 없는 것과 같다")
    void todayAsOfEqualsNoAsOf() throws Exception {
        long plain = total(search("반도체", "period", "1m"));

        assertThat(plain).isPositive();
        assertThat(total(search("반도체", "period", "1m", "asOf", LocalDate.now().toString())))
                .isEqualTo(plain);
    }

    /**
     * 미래를 기준으로 삼으면 <b>400</b>이다. 조용히 오늘로 당기면 화면이 미래 시점을 말하면서
     * 오늘 결과를 그린다.
     */
    @Test
    @DisplayName("미래 기준 시점은 400이다")
    void futureAsOfIsRejected() throws Exception {
        mvc.perform(get("/api/search").param("q", "반도체")
                        .param("asOf", LocalDate.now().plusYears(1).toString()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION"));
    }

    /**
     * 기준 시점보다 뒤인 {@code date}도 <b>400</b>이다. 막대는 기준 시점까지만 그려지므로 화면에서는
     * 나올 수 없지만 <b>주소는 사람이 고칠 수 있고</b>, 그대로 두면 0건이 되어 이유를 말하지 않는다.
     */
    @Test
    @DisplayName("기준 시점보다 뒤인 날짜는 400이다")
    void dateAfterAsOfIsRejected() throws Exception {
        String day = dateOf(search("반도체", "period", "3m"), "메모리 단가 하락 우려");

        mvc.perform(get("/api/search").param("q", "반도체")
                        .param("asOf", day)
                        .param("date", LocalDate.parse(day).plusDays(1).toString()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION"));
    }

    /** {@code companyId}는 seed가 시퀀스로 넣으므로 코드로 찾는다 — 숫자를 박으면 seed에 묶인다. */
    private long companyId(String industry, String market, String code) {
        return companyRepository.findByIndustryAndMarketOrderByCode(industry, market).stream()
                .filter(company -> code.equals(company.getCode()))
                .map(Company::getId)
                .findFirst()
                .orElseThrow(() -> new AssertionError("seed에 " + market + " " + code + "가 없다"));
    }

    /** 제목으로 그 토픽의 날짜를 찾는다 — 날짜를 박으면 {@code current_date} 기준 seed와 어긋난다. */
    private static String dateOf(JsonNode result, String title) {
        for (JsonNode item : items(result)) {
            if (title.equals(item.get("title").asText())) {
                return item.get("date").asText();
            }
        }
        throw new AssertionError("결과에 `" + title + "`이 없다 — seed 확인");
    }

    private static long total(JsonNode result) {
        return result.get("total").asLong();
    }

    private static List<JsonNode> items(JsonNode result) {
        List<JsonNode> items = new ArrayList<>();
        result.get("items").forEach(items::add);
        return items;
    }

    private static List<String> titles(JsonNode result) {
        return items(result).stream().map(item -> item.get("title").asText()).toList();
    }

    /** @param params 이름·값 쌍 */
    private JsonNode search(String q, String... params) throws Exception {
        MockHttpServletRequestBuilder request = get("/api/search").param("q", q);
        for (int i = 0; i < params.length; i += 2) {
            request = request.param(params[i], params[i + 1]);
        }
        return JSON.readTree(mvc.perform(request)
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8));
    }
}
