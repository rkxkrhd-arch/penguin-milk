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
        SearchFilters filters = SearchFilters.of(null, null, null, null, null, TODAY);

        assertThat(filters.any()).isFalse();
        assertThat(filters.country()).isNull();
        assertThat(filters.industry()).isNull();
        assertThat(filters.companyId()).isNull();
        assertThat(filters.from()).isNull();
        assertThat(filters.on()).isNull();
        // today는 필터가 아니라 추이 창의 기준일이라 "필터 없음"에도 채워져 있다(계약 §10)
        assertThat(filters.today()).isEqualTo(TODAY);
    }

    @Test
    void periodBecomesAStartDate() {
        SearchFilters filters = SearchFilters.of("1w", null, null, null, null, TODAY);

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

        SearchFilters filters = SearchFilters.of("1w", null, null, null, clicked, TODAY);

        assertThat(filters.on()).isEqualTo(clicked);
        assertThat(filters.from()).as("period가 함께 걸리면 1주 밖의 막대가 0건이 된다").isNull();
    }

    /** {@code period} 없이 {@code date}만 와도 같다 — 그 하루로 고정. */
    @Test
    void dateAloneFixesOneDay() {
        LocalDate clicked = LocalDate.of(2026, 8, 30);

        SearchFilters filters = SearchFilters.of(null, null, null, null, clicked, TODAY);

        assertThat(filters.on()).isEqualTo(clicked);
        assertThat(filters.from()).isNull();
    }

    @Test
    void countryAndIndustryPassThroughWhenValid() {
        SearchFilters filters = SearchFilters.of(null, "kr", "semiconductor", 7L, null, TODAY);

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
        assertThatThrownBy(() -> SearchFilters.of(null, country, null, null, null, TODAY))
                .isInstanceOf(CustomError.class)
                .extracting(error -> ((CustomError) error).code())
                .isEqualTo(ErrorCode.VALIDATION);
    }

    /** 업종도 같다. 한국어 업종명은 <b>검색어</b>일 때만 유효하고(FR-002 ③) 필터 값은 코드다. */
    @ParameterizedTest
    @ValueSource(strings = {"bio", "SEMICONDUCTOR", "반도체", "semi"})
    void unknownIndustryIsRejected(String industry) {
        assertThatThrownBy(() -> SearchFilters.of(null, null, industry, null, null, TODAY))
                .isInstanceOf(CustomError.class)
                .extracting(error -> ((CustomError) error).code())
                .isEqualTo(ErrorCode.VALIDATION);
    }

    /** 종목 스코프만 걸려 있어도 "필터가 있다" — 0건일 때 제안을 주지 않는 판단에 쓰인다(FR-009). */
    @Test
    void companyScopeCountsAsAFilter() {
        assertThat(SearchFilters.of(null, null, null, 7L, null, TODAY).any()).isTrue();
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
