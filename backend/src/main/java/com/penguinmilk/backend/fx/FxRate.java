package com.penguinmilk.backend.fx;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.time.OffsetDateTime;

/** fx_rate — 고시 이력. stale은 컬럼이 아니라 읽는 시점에 판정한다(R-04). */
@Entity
@Table(name = "fx_rate")
public class FxRate {

    @Id
    @Column(name = "as_of")
    private OffsetDateTime asOf;

    @Column(nullable = false)
    private BigDecimal rate;

    @Column(nullable = false)
    private String source;

    protected FxRate() {
    }

    public OffsetDateTime getAsOf() {
        return asOf;
    }

    public BigDecimal getRate() {
        return rate;
    }

    public String getSource() {
        return source;
    }
}
