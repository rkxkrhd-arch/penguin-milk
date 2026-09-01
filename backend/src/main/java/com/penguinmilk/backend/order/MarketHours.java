package com.penguinmilk.backend.order;

import com.penguinmilk.backend.market.MarketCalendar;
import com.penguinmilk.backend.market.MarketCalendarRepository;
import java.time.Clock;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * 장 개폐 판정(FR-003·004, research.md R-06). {@code market_calendar}(001, 007이 채운다) +
 * 서버 시각({@link Clock}). <b>Redis 캐시 없음</b> — {@code ConstitutionArchTest} 통과, 48종목·낮은
 * 트래픽이라 매 호출 DB 조회로 충분.
 *
 * <ul>
 *   <li>거래일이면 {@code open_at ≤ 지금 < close_at}(반개구간 — 마감 정각부터 불가, spec Edge Case "15:30:00")</li>
 *   <li>서머타임·공휴일은 {@code market_calendar}의 {@code open_at}/{@code close_at}({@code timestamptz})가 흡수 —
 *       003은 시간대를 계산하지 않는다</li>
 *   <li>캘린더 결측 → 요일 폴백(주말 휴장) + 운영 로그</li>
 * </ul>
 */
@Component
public class MarketHours {

    private static final Logger log = LoggerFactory.getLogger(MarketHours.class);

    private static final ZoneId KR_ZONE = ZoneId.of("Asia/Seoul");
    private static final ZoneId US_ZONE = ZoneId.of("America/New_York");

    private final MarketCalendarRepository calendarRepository;
    private final Clock clock;

    public MarketHours(MarketCalendarRepository calendarRepository, Clock clock) {
        this.calendarRepository = calendarRepository;
        this.clock = clock;
    }

    /** 지금(서버 시각) 이 시장이 열려 있는가. */
    public boolean isOpen(String market) {
        return isOpen(market, OffsetDateTime.now(clock));
    }

    /** 명시 시각 기준 개폐 판정(테스트·확정 시점 재검사). */
    public boolean isOpen(String market, OffsetDateTime at) {
        LocalDate marketDate = at.atZoneSameInstant(zoneOf(market)).toLocalDate();
        var row = calendarRepository.findByMarketAndCalDate(market, marketDate);
        if (row.isEmpty()) {
            DayOfWeek dow = marketDate.getDayOfWeek();
            boolean weekday = dow != DayOfWeek.SATURDAY && dow != DayOfWeek.SUNDAY;
            log.warn("market_calendar 결측: {} {} — 요일 폴백(개장={})", market, marketDate, weekday);
            return weekday;
        }
        MarketCalendar cal = row.get();
        if (!cal.isTradingDay() || cal.getOpenAt() == null || cal.getCloseAt() == null) {
            return false;
        }
        var now = at.toInstant();
        return !now.isBefore(cal.getOpenAt().toInstant()) && now.isBefore(cal.getCloseAt().toInstant());
    }

    /** 열려 있을 때 오늘 마감 시각. 닫혀 있거나 거래일이 아니면 {@code null}. */
    public OffsetDateTime closesAt(String market) {
        LocalDate marketDate = OffsetDateTime.now(clock).atZoneSameInstant(zoneOf(market)).toLocalDate();
        return calendarRepository.findByMarketAndCalDate(market, marketDate)
                .filter(MarketCalendar::isTradingDay)
                .map(MarketCalendar::getCloseAt)
                .orElse(null);
    }

    /**
     * 닫혀 있을 때 다음 거래일 개장 시각(한국시간 표기는 화면). 오늘이 거래일이고 아직 개장 전이면 오늘 개장,
     * 그 외에는 다음 {@code is_trading_day=true}의 {@code open_at}(금요일 마감 후 = 월요일).
     */
    public OffsetDateTime nextOpenAt(String market) {
        OffsetDateTime now = OffsetDateTime.now(clock);
        LocalDate marketDate = now.atZoneSameInstant(zoneOf(market)).toLocalDate();

        var todayRow = calendarRepository.findByMarketAndCalDate(market, marketDate);
        if (todayRow.isPresent()
                && todayRow.get().isTradingDay()
                && todayRow.get().getOpenAt() != null
                && now.toInstant().isBefore(todayRow.get().getOpenAt().toInstant())) {
            return todayRow.get().getOpenAt();
        }
        return calendarRepository
                .findFirstByMarketAndCalDateGreaterThanEqualAndTradingDayTrueOrderByCalDateAsc(
                        market, marketDate.plusDays(1))
                .map(MarketCalendar::getOpenAt)
                .orElse(null);
    }

    private static ZoneId zoneOf(String market) {
        return "US".equals(market) ? US_ZONE : KR_ZONE;
    }
}
