package com.penguinmilk.backend.search;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.Arrays;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/**
 * T025 — 필터 해소와 검증(006 FR-005·FR-007·FR-014, 계약 {@code search-matching.md} §7).
 *
 * <p><b>Testcontainers를 쓰지 않는다.</b> 여기서 검증하는 것은 "무엇을 SQL에 넘길지"를 정하는
 * 규칙이고, 그 규칙이 DB를 몰라야 케이스를 많이 굴려 볼 수 있다.
 */
class SearchFiltersTest {

    private static final LocalDate TODAY = LocalDate.of(2026, 9, 2);

    /** 기본 전체(FR-005) — 파라미터가 하나도 없으면 조건이 하나도 붙지 않는다. */
    @Test
    void noParamsMeansNoFilters() {
        SearchFilters filters = SearchFilters.of(null, null, null, null, null, null, TODAY);

        assertThat(filters.any()).isFalse();
        assertThat(filters.country()).isNull();
        assertThat(filters.industry()).isNull();
        assertThat(filters.companyId()).isNull();
        assertThat(filters.from()).isNull();
        assertThat(filters.on()).isNull();
        assertThat(filters.until()).isNull();
        // anchor는 필터가 아니라 추이 창의 기준일이라 "필터 없음"에도 채워져 있다(계약 §10)
        assertThat(filters.anchor()).isEqualTo(TODAY);
    }

    @Test
    void periodBecomesAStartDate() {
        SearchFilters filters = SearchFilters.of("1w", null, null, null, null, null, TODAY);

        assertThat(filters.from()).isEqualTo(LocalDate.of(2026, 8, 26));
        assertThat(filters.on()).isNull();
        assertThat(filters.any()).isTrue();
    }

    /**
     * <b>{@code date}가 {@code period}를 이긴다</b>(계약 §7). 그리고 둘이 <b>동시에 채워지지
     * 않는다</b> — 그게 이 테스트의 핵심이다.
     *
     * <p>합치면(그 하루 <i>그리고</i> 최근 1주) 1주 밖의 막대를 눌렀을 때 0건이 나온다. 사용자는
     * 방금 그 막대에 건수가 있는 것을 보았으므로 버그로 읽는다(FR-007).
     */
    @Test
    void dateBeatsPeriod() {
        LocalDate clicked = LocalDate.of(2026, 5, 1);   // 1주 창 바깥의 막대

        SearchFilters filters = SearchFilters.of("1w", null, null, null, clicked, null, TODAY);

        assertThat(filters.on()).isEqualTo(clicked);
        assertThat(filters.from()).as("period가 함께 걸리면 1주 밖의 막대가 0건이 된다").isNull();
    }

    /** {@code period} 없이 {@code date}만 와도 같다 — 그 하루로 고정. */
    @Test
    void dateAloneFixesOneDay() {
        LocalDate clicked = LocalDate.of(2026, 8, 30);

        SearchFilters filters = SearchFilters.of(null, null, null, null, clicked, null, TODAY);

        assertThat(filters.on()).isEqualTo(clicked);
        assertThat(filters.from()).isNull();
    }

    @Test
    void countryAndIndustryPassThroughWhenValid() {
        SearchFilters filters = SearchFilters.of(null, "kr", "semiconductor", 7L, null, null, TODAY);

        assertThat(filters.country()).isEqualTo("kr");
        assertThat(filters.industry()).isEqualTo("semiconductor");
        assertThat(filters.companyId()).isEqualTo(7L);
    }

    /**
     * 모르는 국가는 <b>400</b>이다. {@code Countries.of()}처럼 관용하면 {@code country=xx}가 조용히
     * 통과해 0건이 되고, 사용자는 "그 나라 뉴스가 없다"로 읽는다.
     */
    @ParameterizedTest
    @ValueSource(strings = {"xx", "KR", "kor", "k", "대한민국"})
    void unknownCountryIsRejected(String country) {
        assertThatThrownBy(() -> SearchFilters.of(null, country, null, null, null, null, TODAY))
                .isInstanceOf(CustomError.class)
                .extracting(error -> ((CustomError) error).code())
                .isEqualTo(ErrorCode.VALIDATION);
    }

    /** 업종도 같다. 한국어 업종명은 <b>검색어</b>일 때만 유효하고(FR-002 ③) 필터 값은 코드다. */
    @ParameterizedTest
    @ValueSource(strings = {"bio", "SEMICONDUCTOR", "반도체", "semi"})
    void unknownIndustryIsRejected(String industry) {
        assertThatThrownBy(() -> SearchFilters.of(null, null, industry, null, null, null, TODAY))
                .isInstanceOf(CustomError.class)
                .extracting(error -> ((CustomError) error).code())
                .isEqualTo(ErrorCode.VALIDATION);
    }

    /** 종목 스코프만 걸려 있어도 "필터가 있다" — 0건일 때 제안을 주지 않는 판단에 쓰인다(FR-009). */
    @Test
    void companyScopeCountsAsAFilter() {
        assertThat(SearchFilters.of(null, null, null, 7L, null, null, TODAY).any()).isTrue();
    }

    // ────────────────────────────────────────────────────────────────────────
    // 기준 시점(006 FR-017 · 009 FR-053) — 과거 모의투자 세션에서 들어올 때
    // ────────────────────────────────────────────────────────────────────────

    /** 2020-06-20 주차. 게임 한 판이 4주라 1개월 창이 판 전체를 덮는다(009 FR-053). */
    private static final LocalDate AS_OF = LocalDate.of(2020, 6, 20);

    /**
     * <b>기준 시점은 창의 출발점을 옮긴다.</b> 같은 {@code 1m}인데 오늘이 아니라 그 주차에서
     * 거꾸로 센다 — 이 하나가 006 FR-017의 전부다.
     */
    @Test
    void asOfMovesTheWindowBackwards() {
        SearchFilters filters = SearchFilters.of("1m", null, null, null, null, AS_OF, TODAY);

        assertThat(filters.from()).isEqualTo(LocalDate.of(2020, 5, 20));
        assertThat(filters.anchor()).as("추이 그래프도 그 주차에서 끝나야 한다").isEqualTo(AS_OF);
    }

    /**
     * <b>그리고 상한이 된다.</b> 이것이 없으면 {@code asOf}가 창의 시작만 옮겨
     * <b>2020년 주차에서 검색했는데 2026년 기사가 맨 위에 온다</b> — 파라미터의 존재 이유와
     * 정면으로 어긋난다.
     */
    @Test
    void asOfCapsTheFuture() {
        SearchFilters filters = SearchFilters.of("1m", null, null, null, null, AS_OF, TODAY);

        assertThat(filters.until()).isEqualTo(AS_OF);
    }

    /**
     * {@code all}은 시작이 없으므로 <b>상한만 남는다</b> — "그 시점 이전 전부".
     *
     * <p>기간이 {@code all}이어도 {@link SearchFilters#any()}가 참인 것이 요점이다. 거짓이면
     * 0건일 때 "요즘 급증한 키워드"가 뜬다 — 2020년을 보는 사람에게 2026년을 권하는 셈이다.
     */
    @Test
    void asOfAloneLeavesOnlyTheUpperBound() {
        SearchFilters filters = SearchFilters.of(null, null, null, null, null, AS_OF, TODAY);

        assertThat(filters.from()).isNull();
        assertThat(filters.until()).isEqualTo(AS_OF);
        assertThat(filters.any()).as("기준 시점도 필터로 센다(FR-009)").isTrue();
    }

    /**
     * <b>우선순위 표를 다시 쓰지 않는다.</b> {@code date}는 여전히 {@code period}를 이기고,
     * {@code asOf}는 그 위에 상한으로 얹힌다 — 셋이 겨루는 것이 아니다.
     */
    @Test
    void asOfRidesOnTopOfTheExistingPriority() {
        LocalDate clicked = LocalDate.of(2020, 6, 18);

        SearchFilters filters = SearchFilters.of("1w", null, null, null, clicked, AS_OF, TODAY);

        assertThat(filters.on()).isEqualTo(clicked);
        assertThat(filters.from()).as("date가 period를 이기는 규칙은 그대로다").isNull();
        assertThat(filters.until()).as("상한은 그래도 걸린다").isEqualTo(AS_OF);
    }

    /** 기준 시점이 없으면 지금 동작 그대로다 — 세션 밖 검색이 달라지지 않는다(009 FR-050). */
    @Test
    void withoutAsOfNothingChanges() {
        SearchFilters filters = SearchFilters.of("1w", null, null, null, null, null, TODAY);

        assertThat(filters.from()).isEqualTo(LocalDate.of(2026, 8, 26));
        assertThat(filters.until()).isNull();
        assertThat(filters.anchor()).isEqualTo(TODAY);
    }

    /**
     * 미래를 기준으로 삼는 것은 <b>400</b>이다. 조용히 오늘로 당기면 화면이 {@code 2027년 기준}이라
     * 말하면서 오늘 결과를 그린다.
     */
    @Test
    void futureAsOfIsRejected() {
        assertThatThrownBy(() ->
                SearchFilters.of(null, null, null, null, null, TODAY.plusDays(1), TODAY))
                .isInstanceOf(CustomError.class)
                .extracting(error -> ((CustomError) error).code())
                .isEqualTo(ErrorCode.VALIDATION);
    }

    /**
     * 기준 시점보다 뒤인 {@code date}도 <b>400</b>이다. 막대는 기준 시점까지만 그려지므로 화면에서는
     * 나올 수 없는 조합인데, <b>주소는 사람이 고칠 수 있다.</b> 그대로 두면 상한과 부딪쳐 0건이
     * 되고, 빈 목록은 이유를 말하지 않는다.
     */
    @Test
    void dateAfterAsOfIsRejected() {
        assertThatThrownBy(() ->
                SearchFilters.of(null, null, null, null, AS_OF.plusDays(1), AS_OF, TODAY))
                .isInstanceOf(CustomError.class)
                .extracting(error -> ((CustomError) error).code())
                .isEqualTo(ErrorCode.VALIDATION);
    }

    /** 오늘을 기준으로 삼는 것은 미래가 아니다 — 경계는 열려 있다. */
    @Test
    void todayItselfIsAllowed() {
        SearchFilters filters = SearchFilters.of(null, null, null, null, null, TODAY, TODAY);

        assertThat(filters.until()).isEqualTo(TODAY);
    }

    /**
     * <b>스키마가 진실이다.</b> {@code schema.sql}의 {@code country_code} CHECK와 이 목록이 같아야
     * 한다. 국가가 늘었는데 여기를 안 고치면 그 국가는 필터로 영영 고를 수 없고 400만 난다.
     *
     * <p>{@code Industries}에 했던 것과 같은 방식이다 — 목록을 006이 들고 있는 대가로, 스키마와
     * 갈리는 순간 테스트가 먼저 깨진다.
     */
    @Test
    void countryCodesMatchSchemaCheckConstraint() throws IOException {
        Set<String> fromSchema = countryCheckValues();

        assertThat(fromSchema).as("schema.sql에서 country_code CHECK를 못 읽었다 — 정규식 확인").isNotEmpty();
        assertThat(SearchFilters.COUNTRY_CODES)
                .as("SearchFilters의 국가 목록이 schema.sql의 country_code CHECK와 달라졌다")
                .isEqualTo(fromSchema);
    }

    /** {@code country_code CHAR(2) NOT NULL CHECK (country_code IN ('kr', 'us', …))}에서 값만 뽑는다. */
    private static Set<String> countryCheckValues() throws IOException {
        String schema = Files.readString(Path.of("..", "specs", "001-foundation", "schema.sql"));
        Matcher check = Pattern.compile("CHECK\\s*\\(country_code IN \\(([^)]*)\\)").matcher(schema);
        if (!check.find()) {
            return Set.of();
        }
        return Arrays.stream(check.group(1).split(","))
                .map(value -> value.trim().replace("'", ""))
                .filter(value -> !value.isBlank())
                .collect(Collectors.toSet());
    }
}
