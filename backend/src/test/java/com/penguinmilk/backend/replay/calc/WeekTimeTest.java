package com.penguinmilk.backend.replay.calc;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 009 S5 — 주차 종료일에서 만드는 시각 둘과 그 역함수. 시계는 없다. */
class WeekTimeTest {

    private static final LocalDate WEEK_END = LocalDate.of(2020, 3, 13);

    @Test
    @DisplayName("체결 시각은 종료일 16:00 뉴욕(3월은 EDT, −04:00)")
    void executedAtIsUsClose() {
        OffsetDateTime at = WeekTime.executedAt(WEEK_END);

        assertThat(at).isEqualTo(OffsetDateTime.parse("2020-03-13T16:00:00-04:00"));
    }

    @Test
    @DisplayName("환율 기준 시점은 종료일 23:59 KST — 당일 11:00 고시가 들어온다")
    void fxAsOfIsEndOfDayKst() {
        Instant at = WeekTime.fxAsOf(WEEK_END);

        assertThat(at).isEqualTo(OffsetDateTime.parse("2020-03-13T23:59:00+09:00").toInstant());
        assertThat(at).isAfter(OffsetDateTime.parse("2020-03-13T11:00:00+09:00").toInstant());
    }

    @Test
    @DisplayName("체결 시각에서 종료일을 되찾는다 — 뉴욕 16:00은 KST로는 다음 날이지만 뉴욕 날짜가 답이다")
    void weekEndOfInvertsExecutedAt() {
        assertThat(WeekTime.weekEndOf(WeekTime.executedAt(WEEK_END))).isEqualTo(WEEK_END);
    }
}
