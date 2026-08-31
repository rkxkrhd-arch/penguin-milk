package com.penguinmilk.backend.market;

import java.time.LocalDate;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface MarketCalendarRepository extends JpaRepository<MarketCalendar, MarketCalendarId> {

    /** 기준일 이하의 가장 최근 거래일 — fx stale 판정(R-04)이 쓴다. */
    @Query("""
            select max(m.calDate) from MarketCalendar m
            where m.market = :market and m.calDate <= :date and m.tradingDay = true
            """)
    Optional<LocalDate> findLatestTradingDayOnOrBefore(@Param("market") String market, @Param("date") LocalDate date);
}
