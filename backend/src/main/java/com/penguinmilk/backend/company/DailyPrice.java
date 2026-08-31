package com.penguinmilk.backend.company;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.time.LocalDate;

/** daily_price(001 PriceBar) — 007 수집기가 채운다. 001에서는 SeedRunner가 현재가 목을 만들 때 읽는다. */
@Entity
@Table(name = "daily_price")
@IdClass(DailyPriceId.class)
public class DailyPrice {

    @Id
    @Column(name = "company_id")
    private Long companyId;

    @Id
    @Column(name = "trade_date")
    private LocalDate tradeDate;

    @Column(name = "close_local", nullable = false)
    private BigDecimal closeLocal;

    @Column(nullable = false)
    private long volume;

    protected DailyPrice() {
    }

    public Long getCompanyId() {
        return companyId;
    }

    public LocalDate getTradeDate() {
        return tradeDate;
    }

    public BigDecimal getCloseLocal() {
        return closeLocal;
    }

    public long getVolume() {
        return volume;
    }
}
