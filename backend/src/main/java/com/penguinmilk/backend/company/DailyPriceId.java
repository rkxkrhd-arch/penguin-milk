package com.penguinmilk.backend.company;

import java.io.Serializable;
import java.time.LocalDate;
import java.util.Objects;

public class DailyPriceId implements Serializable {

    private Long companyId;
    private LocalDate tradeDate;

    public DailyPriceId() {
    }

    public DailyPriceId(Long companyId, LocalDate tradeDate) {
        this.companyId = companyId;
        this.tradeDate = tradeDate;
    }

    @Override
    public boolean equals(Object o) {
        return o instanceof DailyPriceId other
                && Objects.equals(companyId, other.companyId)
                && Objects.equals(tradeDate, other.tradeDate);
    }

    @Override
    public int hashCode() {
        return Objects.hash(companyId, tradeDate);
    }
}
