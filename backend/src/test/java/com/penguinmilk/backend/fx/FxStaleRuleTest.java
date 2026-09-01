package com.penguinmilk.backend.fx;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZonedDateTime;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

/**
 * T049 (R-04) — stale은 나이가 아니라 "직전 영업일 고시인가"로 판정한다.
 * 날짜 경계가 전부라 시계를 고정해 검사한다. 캘린더 조회는 호출자 몫이라 여기서는 인자로 준다.
 *
 * <p>기준 달력(seed 2026): 8/28 금 거래일 · 8/29 토 · 8/30 일 · 8/31 월 거래일 · 9/1 화 거래일.
 */
class FxStaleRuleTest {

    private static ZonedDateTime kst(String isoLocal) {
        return java.time.LocalDateTime.parse(isoLocal).atZone(FxStaleRule.KST);
    }

    private static OffsetDateTime quotation(String isoDate) {
        return FxStaleRule.expectedQuotation(LocalDate.parse(isoDate));
    }

    /** 거래일 11:00 이전에는 아직 오늘 고시를 기대하지 않는다 — 기대값은 직전 거래일. */
    @ParameterizedTest
    @CsvSource({
            "2026-09-01T10:59:59, true,  false",
            "2026-09-01T11:00:00, true,  true",
            "2026-09-01T14:30:00, true,  true",
            "2026-09-01T00:00:00, true,  false",
            "2026-08-29T14:30:00, false, false",   // 토요일 — 거래일이 아니라 시각과 무관
            "2026-08-29T11:00:00, false, false",
    })
    void quotedToday_needsTradingDayAndPastElevenKst(String nowKst, boolean todayIsTradingDay,
            boolean expected) {
        assertThat(FxStaleRule.quotedToday(kst(nowKst), todayIsTradingDay)).isEqualTo(expected);
    }

    /** 주말: 금요일 11:00 고시가 기대값이므로 stale이 아니다(FR-020). */
    @Test
    void fridayQuotationIsNotStaleOnWeekend() {
        OffsetDateTime friday = quotation("2026-08-28");

        assertThat(FxStaleRule.quotedToday(kst("2026-08-29T14:30:00"), false)).isFalse();
        assertThat(FxStaleRule.isStale(friday, quotation("2026-08-28"))).isFalse();
    }

    /** 거래일 11:00 이후인데 고시가 어제 것이면 지연이다. */
    @Test
    void yesterdayQuotationIsStaleAfterElevenOnTradingDay() {
        assertThat(FxStaleRule.quotedToday(kst("2026-09-01T11:30:00"), true)).isTrue();

        assertThat(FxStaleRule.isStale(quotation("2026-08-31"), quotation("2026-09-01"))).isTrue();
    }

    /** 같은 시각은 정상 — 방금 고시된 값이 지연으로 보이면 안 된다. */
    @Test
    void quotationExactlyAtExpectedTimeIsNotStale() {
        assertThat(FxStaleRule.isStale(quotation("2026-09-01"), quotation("2026-09-01"))).isFalse();
    }

    /** 기대보다 나중 고시(원천이 앞당겨 냄)도 정상. */
    @Test
    void quotationLaterThanExpectedIsNotStale() {
        assertThat(FxStaleRule.isStale(quotation("2026-09-01").plusHours(3), quotation("2026-09-01")))
                .isFalse();
    }

    /** 연휴로 며칠 묵은 값이어도 그 사이 거래일이 없었으면 정상이다 — 나이 기준이 아니다. */
    @Test
    void longHolidayGapIsNotStaleWhenNoTradingDayPassed() {
        OffsetDateTime beforeHoliday = quotation("2026-09-23");   // 추석 9/24·9/25 직전 거래일

        assertThat(FxStaleRule.isStale(beforeHoliday, quotation("2026-09-23"))).isFalse();
    }

    @Test
    void expectedQuotationIsElevenKst() {
        OffsetDateTime expected = quotation("2026-09-01");

        assertThat(expected.atZoneSameInstant(FxStaleRule.KST).toLocalTime())
                .isEqualTo(FxStaleRule.QUOTATION_TIME);
        assertThat(expected.atZoneSameInstant(FxStaleRule.KST).toLocalDate())
                .isEqualTo(LocalDate.parse("2026-09-01"));
    }
}
