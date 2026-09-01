package com.penguinmilk.backend.order;

import static org.assertj.core.api.Assertions.assertThat;

import com.penguinmilk.backend.support.FixedTradingClockConfig;
import com.penguinmilk.backend.support.MutableClock;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

/**
 * 장 개폐 판정(T045, US3) — FR-003·004, SC-003. {@code seed/R__002_calendar_fx.sql}의 2026 KR·US
 * 캘린더 + {@link MutableClock}. 반개구간(마감 정각부터 불가)·공휴일·서머타임 흡수·다음 거래일·요일 폴백.
 * {@code MarketHours}는 시간대를 계산하지 않는다 — {@code market_calendar.open_at}({@code timestamptz})이 흡수.
 */
@SpringBootTest
@ActiveProfiles("seed")
@Import(FixedTradingClockConfig.class)
@Transactional
class MarketHoursTest extends PostgresRedisContainers {

    private static final ZoneOffset KST = ZoneOffset.ofHours(9);

    @Autowired private MarketHours marketHours;
    @Autowired private MutableClock clock;

    @BeforeEach
    void reset() {
        clock.set(FixedTradingClockConfig.KR_TRADING_11AM);
    }

    // ── 반개구간: open_at ≤ 지금 < close_at ──────────────────────────

    @Test
    void kr_open_boundary_is_inclusive_close_boundary_is_exclusive() {
        // 2026-08-31(월) 국내 거래일, 09:00~15:30 KST
        clock.set("2026-08-31T08:59:59+09:00");
        assertThat(marketHours.isOpen("KR")).isFalse();      // 개장 전
        clock.set("2026-08-31T09:00:00+09:00");
        assertThat(marketHours.isOpen("KR")).isTrue();       // 개장 정각 포함
        clock.set("2026-08-31T15:29:59+09:00");
        assertThat(marketHours.isOpen("KR")).isTrue();
        clock.set("2026-08-31T15:30:00+09:00");
        assertThat(marketHours.isOpen("KR")).isFalse();      // 마감 정각부터 불가 (spec Edge Case "15:30:00")
    }

    // ── 공휴일: 종일 비활성 ─────────────────────────────────────────

    @Test
    void market_is_closed_all_day_on_a_holiday() {
        // 2026-09-24 추석(KR), 2026-09-07 Labor Day(US) — seed 휴장일
        for (String hhmm : new String[] {"07:00", "11:00", "14:00"}) {
            clock.set("2026-09-24T" + hhmm + ":00+09:00");
            assertThat(marketHours.isOpen("KR")).as("KR 추석 %s", hhmm).isFalse();
        }
        clock.set("2026-09-07T12:00:00-04:00");
        assertThat(marketHours.isOpen("US")).isFalse();
    }

    // ── 서머타임: 캘린더 open_at이 흡수 ─────────────────────────────

    @Test
    void us_open_instant_shifts_one_hour_between_edt_and_est() {
        clock.set("2026-07-01T08:00:00-04:00");              // 여름(EDT) 거래일 개장 전
        OffsetDateTime summerOpen = marketHours.nextOpenAt("US");
        clock.set("2026-12-01T08:00:00-05:00");              // 겨울(EST) 거래일 개장 전
        OffsetDateTime winterOpen = marketHours.nextOpenAt("US");

        // 둘 다 뉴욕 현지 09:30, UTC로는 서머타임만큼(1시간) 차이
        assertThat(summerOpen.toInstant().atOffset(ZoneOffset.UTC).getHour()).isEqualTo(13); // 09:30 EDT
        assertThat(summerOpen.toInstant().atOffset(ZoneOffset.UTC).getMinute()).isEqualTo(30);
        assertThat(winterOpen.toInstant().atOffset(ZoneOffset.UTC).getHour()).isEqualTo(14); // 09:30 EST
    }

    // ── 다음 개장: 다음 is_trading_day의 open_at ───────────────────

    @Test
    void next_open_after_friday_close_is_the_following_monday() {
        // 2026-09-04(금) 마감 후 → 다음 거래일 2026-09-07(월)
        clock.set("2026-09-04T16:00:00+09:00");
        OffsetDateTime next = marketHours.nextOpenAt("KR");

        LocalDate nextDate = next.atZoneSameInstant(KST).toLocalDate();
        assertThat(nextDate).isEqualTo(LocalDate.of(2026, 9, 7));
        assertThat(nextDate.getDayOfWeek()).isEqualTo(DayOfWeek.MONDAY);
        assertThat(next.atZoneSameInstant(KST).toLocalTime()).hasToString("09:00");
    }

    @Test
    void next_open_is_today_when_market_not_yet_open() {
        clock.set("2026-08-31T07:00:00+09:00");              // 오늘 거래일, 개장 전
        assertThat(marketHours.nextOpenAt("KR").atZoneSameInstant(KST).toLocalDate())
                .isEqualTo(LocalDate.of(2026, 8, 31));
    }

    // ── closesAt: 열려 있을 때 오늘 마감 ───────────────────────────

    @Test
    void closes_at_returns_todays_close_while_open() {
        clock.set("2026-08-31T11:00:00+09:00");
        assertThat(marketHours.closesAt("KR").atZoneSameInstant(KST).toLocalTime()).hasToString("15:30");
    }

    // ── 캘린더 결측: 요일 폴백 (주말 휴장) ─────────────────────────

    @Test
    void falls_back_to_weekday_check_when_calendar_row_missing() {
        // seed 캘린더는 2026만 — 2027은 결측
        assertThat(LocalDate.of(2027, 3, 10).getDayOfWeek()).isEqualTo(DayOfWeek.WEDNESDAY);
        clock.set("2027-03-10T11:00:00+09:00");
        assertThat(marketHours.isOpen("KR")).isTrue();       // 평일 → 폴백 개장

        assertThat(LocalDate.of(2027, 3, 13).getDayOfWeek()).isEqualTo(DayOfWeek.SATURDAY);
        clock.set("2027-03-13T11:00:00+09:00");
        assertThat(marketHours.isOpen("KR")).isFalse();      // 주말 → 폴백 휴장
    }
}
