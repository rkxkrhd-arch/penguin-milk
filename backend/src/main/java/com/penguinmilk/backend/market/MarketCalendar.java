package com.penguinmilk.backend.market;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.Table;
import java.time.LocalDate;
import java.time.OffsetDateTime;

/** market_calendar — fx stale 판정(R-04)·003 장 개폐·004 T+1이 공유한다. 007이 채운다. */
@Entity
@Table(name = "market_calendar")
@IdClass(MarketCalendarId.class)
public class MarketCalendar {

    @Id
    private String market;

    @Id
    @Column(name = "cal_date")
    private LocalDate calDate;

    @Column(name = "is_trading_day", nullable = false)
    private boolean tradingDay;

    @Column(name = "open_at")
    private OffsetDateTime openAt;

    @Column(name = "close_at")
    private OffsetDateTime closeAt;

    protected MarketCalendar() {
    }

    public String getMarket() {
        return market;
    }

    public LocalDate getCalDate() {
        return calDate;
    }

    public boolean isTradingDay() {
        return tradingDay;
    }

    public OffsetDateTime getOpenAt() {
        return openAt;
    }

    public OffsetDateTime getCloseAt() {
        return closeAt;
    }
}
