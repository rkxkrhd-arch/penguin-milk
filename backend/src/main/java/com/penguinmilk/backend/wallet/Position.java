package com.penguinmilk.backend.wallet;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.time.OffsetDateTime;

/** position — 전량 매도 시 행 삭제(qty > 0). 평단·평균 환율은 비용 미포함 소수 유지. */
@Entity
@Table(name = "position")
@IdClass(PositionId.class)
public class Position {

    @Id
    @Column(name = "wallet_id")
    private Long walletId;

    @Id
    @Column(name = "company_id")
    private Long companyId;

    @Column(nullable = false)
    private int qty;

    @Column(name = "avg_price_local", nullable = false)
    private BigDecimal avgPriceLocal;

    @Column(name = "avg_fx_rate", nullable = false)
    private BigDecimal avgFxRate;

    @Column(name = "updated_at", nullable = false, insertable = false, updatable = false)
    private OffsetDateTime updatedAt;

    protected Position() {
    }

    public Long getWalletId() {
        return walletId;
    }

    public Long getCompanyId() {
        return companyId;
    }

    public int getQty() {
        return qty;
    }

    public BigDecimal getAvgPriceLocal() {
        return avgPriceLocal;
    }

    public BigDecimal getAvgFxRate() {
        return avgFxRate;
    }

    public OffsetDateTime getUpdatedAt() {
        return updatedAt;
    }
}
