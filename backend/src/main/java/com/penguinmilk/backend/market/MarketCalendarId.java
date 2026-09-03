package com.penguinmilk.backend.market;

import java.io.Serializable;
import java.time.LocalDate;
import java.util.Objects;

public class MarketCalendarId implements Serializable {

    private String market;
    private LocalDate calDate;

    public MarketCalendarId() {
    }

    public MarketCalendarId(String market, LocalDate calDate) {
        this.market = market;
        this.calDate = calDate;
    }

    @Override
    public boolean equals(Object o) {
        return o instanceof MarketCalendarId other
                && Objects.equals(market, other.market)
                && Objects.equals(calDate, other.calDate);
    }

    @Override
    public int hashCode() {
        return Objects.hash(market, calDate);
    }
}
