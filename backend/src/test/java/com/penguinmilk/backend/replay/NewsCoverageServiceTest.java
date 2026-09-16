package com.penguinmilk.backend.replay;

import static org.assertj.core.api.Assertions.assertThat;

import com.penguinmilk.backend.replay.dto.NewsCoverage;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 009 S20 — 날짜 목록을 연속 구간으로 접는다(FR-014).
 *
 * <p><b>끊는 기준이 거래일이라는 것이 이 테스트의 요점이다.</b> 기사는 거래일에 귀속되므로
 * (007 FR-004) 주말에는 {@code news_day_status} 행이 생길 수 없다. 달력일로 끊으면 12주를 온전히
 * 채운 창도 닷새짜리 조각 열둘이 되어 화면이 읽을 수 없는 목록을 그린다.
 */
class NewsCoverageServiceTest {

    private static NewsCoverage.Day day(String date) {
        return new NewsCoverage.Day(LocalDate.parse(date), 1);
    }

    private static LocalDate d(String date) {
        return LocalDate.parse(date);
    }

    /** 그 구간의 평일 전부를 거래일로 본다 — 공휴일이 필요한 테스트는 목록을 직접 적는다. */
    private static List<LocalDate> weekdays(String from, String to) {
        List<LocalDate> out = new ArrayList<>();
        for (LocalDate x = d(from); !x.isAfter(d(to)); x = x.plusDays(1)) {
            if (x.getDayOfWeek() != DayOfWeek.SATURDAY && x.getDayOfWeek() != DayOfWeek.SUNDAY) {
                out.add(x);
            }
        }
        return out;
    }

    /**
     * ★ 2026-09-16 pm 실측으로 찾은 것이다. 2020-03-02~06과 03-09~13은 평일만 채워진 열흘인데,
     * 달력일로 접으면 닷새짜리 구간 둘이 되어 화면이 "두 시기"라고 말한다. 실제로는 끊긴 적이 없다.
     */
    @Test
    @DisplayName("★ 주말은 구간을 끊지 않는다 — 평일만 채워진 2주가 구간 하나다")
    void weekendsDoNotBreakARange() {
        List<NewsCoverage.Day> days = List.of(
                day("2020-03-02"), day("2020-03-03"), day("2020-03-04"), day("2020-03-05"), day("2020-03-06"),
                day("2020-03-09"), day("2020-03-10"), day("2020-03-11"), day("2020-03-12"), day("2020-03-13"));

        List<NewsCoverage.Range> ranges =
                NewsCoverageService.ranges(days, weekdays("2020-03-02", "2020-03-13"));

        assertThat(ranges).containsExactly(
                new NewsCoverage.Range(d("2020-03-02"), d("2020-03-13"), 10));
    }

    /** {@code days}는 <b>열람 가능한 날 수</b>다. 주말이 낀 구간에서 달력 길이와 다르다. */
    @Test
    @DisplayName("days는 달력 길이가 아니라 실제로 채워진 날 수다")
    void daysCountsCoveredDaysNotTheCalendarSpan() {
        List<NewsCoverage.Range> ranges = NewsCoverageService.ranges(
                List.of(day("2020-03-06"), day("2020-03-09")), weekdays("2020-03-06", "2020-03-09"));

        assertThat(ranges).hasSize(1);
        assertThat(ranges.get(0).days()).as("금·월 이틀이다 — 달력으로는 나흘이지만 주말은 열 수 없다").isEqualTo(2);
    }

    /** ★ 거래일이 비면 끊는다. 관용을 두면 채우지 않은 날이 열람 가능한 것처럼 보인다. */
    @Test
    @DisplayName("★ 거래일 하루가 비면 구간이 끊긴다")
    void aMissingTradingDayBreaksTheRange() {
        // 03-04(수)를 빼 둔다. 나머지는 그 주의 평일 전부다.
        List<NewsCoverage.Day> days = List.of(
                day("2020-03-02"), day("2020-03-03"), day("2020-03-05"), day("2020-03-06"));

        List<NewsCoverage.Range> ranges =
                NewsCoverageService.ranges(days, weekdays("2020-03-02", "2020-03-06"));

        assertThat(ranges).containsExactly(
                new NewsCoverage.Range(d("2020-03-02"), d("2020-03-03"), 2),
                new NewsCoverage.Range(d("2020-03-05"), d("2020-03-06"), 2));
    }

    /** 공휴일도 주말과 같다 — 시장이 닫힌 날에는 토픽이 귀속되지 않는다. */
    @Test
    @DisplayName("양국이 함께 쉰 날은 구간을 끊지 않는다")
    void aHolidayDoesNotBreakARange() {
        // 2020-03-04(수)가 양국 동시 휴장이라고 가정한다 — 거래일 목록에서 뺀다.
        List<LocalDate> trading = List.of(d("2020-03-03"), d("2020-03-05"));

        List<NewsCoverage.Range> ranges =
                NewsCoverageService.ranges(List.of(day("2020-03-03"), day("2020-03-05")), trading);

        assertThat(ranges).containsExactly(new NewsCoverage.Range(d("2020-03-03"), d("2020-03-05"), 2));
    }

    /** 창 사이의 진짜 구멍은 그대로 구멍이다(FR-005-A — 창은 서로 떨어져 있다). */
    @Test
    @DisplayName("창 사이가 비어 있으면 구간이 둘이다")
    void separateWindowsStaySeparate() {
        List<NewsCoverage.Day> days = List.of(
                day("2020-03-02"), day("2020-03-03"),
                day("2022-02-07"), day("2022-02-08"));

        List<NewsCoverage.Range> ranges = NewsCoverageService.ranges(days, weekdays("2020-03-02", "2022-02-08"));

        assertThat(ranges).containsExactly(
                new NewsCoverage.Range(d("2020-03-02"), d("2020-03-03"), 2),
                new NewsCoverage.Range(d("2022-02-07"), d("2022-02-08"), 2));
    }

    @Test
    @DisplayName("하루짜리 구간도 구간이다 — days = 1")
    void singleDayRange() {
        assertThat(NewsCoverageService.ranges(List.of(day("2020-02-24")), weekdays("2020-02-24", "2020-02-24")))
                .containsExactly(new NewsCoverage.Range(d("2020-02-24"), d("2020-02-24"), 1));
    }

    @Test
    @DisplayName("백필된 날이 없으면 두 배열이 비어 있다")
    void emptyStaysEmpty() {
        assertThat(NewsCoverageService.ranges(List.of(), List.of())).isEmpty();
    }
}
