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
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

/**
 * T025 — 기간 필터(006 FR-005, 계약 {@code search-matching.md} §7).
 *
 * <p><b>Testcontainers를 쓰지 않는다.</b> 창 계산과 검증은 DB를 모르는 규칙이다 —
 * {@code SearchPeriod}가 오늘을 인자로 받게 만든 이유가 이것이다.
 *
 * <p>가장 중요한 것은 마지막 테스트다: <b>계약의 {@code period} enum과 같은 네 개인가.</b>
 * 계약에 기간이 늘었는데 여기를 안 고치면 그 값은 400으로 거부되고, 화면은 칩을 그려 둔 채
 * 사용자만 실패를 본다.
 */
class SearchPeriodTest {

    @ParameterizedTest
    @CsvSource({"all, ALL", "1w, ONE_WEEK", "1m, ONE_MONTH", "3m, THREE_MONTHS"})
    void paramMapsToPeriod(String param, SearchPeriod expected) {
        assertThat(SearchPeriod.of(param)).isEqualTo(expected);
        assertThat(expected.param()).isEqualTo(param);
    }

    /** 기본 전체(FR-005). 파라미터가 없으면 기간 조건이 아예 붙지 않는다. */
    @Test
    void missingParamMeansEverything() {
        assertThat(SearchPeriod.of(null)).isEqualTo(SearchPeriod.DEFAULT);
        assertThat(SearchPeriod.DEFAULT.startFrom(LocalDate.of(2026, 9, 2))).isNull();
    }

    /**
     * 모르는 값은 <b>400이고 조용히 기본값으로 떨어지지 않는다.</b> 무시된 필터는 사용자에게
     * "필터가 안 먹는다"가 아니라 "결과가 저렇다"로 보인다 — 그게 이 검증이 있는 이유다.
     */
    @ParameterizedTest
    @ValueSource(strings = {"1d", "6m", "week", "ALL", "", "1W"})
    void unknownParamIsRejected(String param) {
        assertThatThrownBy(() -> SearchPeriod.of(param))
                .isInstanceOf(CustomError.class)
                .extracting(error -> ((CustomError) error).code())
                .isEqualTo(ErrorCode.VALIDATION);
    }

    /** 계약 §7 — {@code occurred_on >= 오늘 - N}. 경계는 포함이므로 시작 날짜 자체가 결과에 든다. */
    @Test
    void windowStartsAtTodayMinusPeriod() {
        LocalDate today = LocalDate.of(2026, 9, 2);

        assertThat(SearchPeriod.ONE_WEEK.startFrom(today)).isEqualTo(LocalDate.of(2026, 8, 26));
        assertThat(SearchPeriod.ONE_MONTH.startFrom(today)).isEqualTo(LocalDate.of(2026, 8, 2));
        assertThat(SearchPeriod.THREE_MONTHS.startFrom(today)).isEqualTo(LocalDate.of(2026, 6, 2));
    }

    /**
     * 창은 넓어지는 순서여야 한다 — {@code 1w} ⊂ {@code 1m} ⊂ {@code 3m} ⊂ 전체.
     * 이것이 깨지면 필터를 넓혔는데 건수가 줄어 사용자가 필터를 신뢰하지 못한다.
     */
    @Test
    void widerPeriodStartsEarlier() {
        LocalDate today = LocalDate.of(2026, 9, 2);

        assertThat(SearchPeriod.ONE_WEEK.startFrom(today))
                .isAfter(SearchPeriod.ONE_MONTH.startFrom(today));
        assertThat(SearchPeriod.ONE_MONTH.startFrom(today))
                .isAfter(SearchPeriod.THREE_MONTHS.startFrom(today));
        assertThat(SearchPeriod.ALL.startFrom(today)).isNull();   // 전체는 조건 없음 = 가장 넓다
    }

    /**
     * 월 경계에서 날짜를 지어내지 않는다. {@code minusMonths}는 3월 31일 - 1개월을 2월 28일로
     * 맞춘다 — {@code minusDays(30)}로 근사하면 달마다 창이 미묘하게 달라진다.
     */
    @Test
    void monthArithmeticClampsShortMonths() {
        assertThat(SearchPeriod.ONE_MONTH.startFrom(LocalDate.of(2026, 3, 31)))
                .isEqualTo(LocalDate.of(2026, 2, 28));
        assertThat(SearchPeriod.THREE_MONTHS.startFrom(LocalDate.of(2026, 5, 31)))
                .isEqualTo(LocalDate.of(2026, 2, 28));
    }

    /**
     * <b>계약이 진실이다.</b> {@code openapi.yaml}의 {@code period} enum과 이 enum의 파라미터
     * 집합이 같아야 한다. 계약에 기간이 늘었는데 여기를 안 고치면 그 값은 400이 되고,
     * 화면은 칩을 그려 둔 채 사용자만 실패를 본다.
     */
    @Test
    void paramsMatchTheContractEnum() throws IOException {
        Set<String> fromContract = contractPeriodEnum();

        assertThat(fromContract).as("openapi.yaml에서 period enum을 못 읽었다 — 정규식 확인").isNotEmpty();
        assertThat(Stream.of(SearchPeriod.values()).map(SearchPeriod::param).collect(Collectors.toSet()))
                .as("SearchPeriod가 계약의 period enum과 달라졌다")
                .isEqualTo(fromContract);
    }

    /** {@code - name: period … enum: [all, 1w, 1m, 3m], default: all}에서 값만 뽑는다. */
    private static Set<String> contractPeriodEnum() throws IOException {
        String contract = Files.readString(
                Path.of("..", "specs", "001-foundation", "contracts", "openapi.yaml"));
        Matcher matcher = Pattern.compile(
                        "name:\\s*period\\b.*?enum:\\s*\\[([^]]*)]", Pattern.DOTALL)
                .matcher(contract);
        if (!matcher.find()) {
            return Set.of();
        }
        return Arrays.stream(matcher.group(1).split(","))
                .map(value -> value.trim().replace("'", "").replace("\"", ""))
                .filter(value -> !value.isBlank())
                .collect(Collectors.toSet());
    }
}
