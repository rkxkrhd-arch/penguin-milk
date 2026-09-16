package com.penguinmilk.backend.replay;

import static org.assertj.core.api.Assertions.assertThat;

import com.penguinmilk.backend.replay.dto.NewsCoverage;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 009 S20 — 날짜 목록을 연속 구간으로 접는다(FR-014). 창 사이의 구멍은 그대로 구멍이다. */
class NewsCoverageServiceTest {

    private static NewsCoverage.Day day(String date) {
        return new NewsCoverage.Day(LocalDate.parse(date), 1);
    }

    @Test
    @DisplayName("연속 3일 + 구멍 + 연속 2일 → 구간 둘")
    void foldsConsecutiveRuns() {
        List<NewsCoverage.Range> ranges = NewsCoverageService.ranges(List.of(
                day("2020-02-24"), day("2020-02-25"), day("2020-02-26"),
                day("2020-03-02"), day("2020-03-03")));

        assertThat(ranges).containsExactly(
                new NewsCoverage.Range(LocalDate.parse("2020-02-24"), LocalDate.parse("2020-02-26"), 3),
                new NewsCoverage.Range(LocalDate.parse("2020-03-02"), LocalDate.parse("2020-03-03"), 2));
    }

    @Test
    @DisplayName("하루짜리 구간도 구간이다 — days = 1")
    void singleDayRange() {
        assertThat(NewsCoverageService.ranges(List.of(day("2020-02-24"))))
                .containsExactly(new NewsCoverage.Range(LocalDate.parse("2020-02-24"), LocalDate.parse("2020-02-24"), 1));
    }

    @Test
    @DisplayName("백필된 날이 없으면 두 배열이 비어 있다")
    void emptyStaysEmpty() {
        assertThat(NewsCoverageService.ranges(List.of())).isEmpty();
    }
}
