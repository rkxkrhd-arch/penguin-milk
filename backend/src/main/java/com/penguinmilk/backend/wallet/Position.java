package com.penguinmilk.backend.wallet;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.math.RoundingMode;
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

    /** 003 신규 매수 포지션(FR-014). avg = 체결가, avgFx = 체결 환율(국내 1). */
    public static Position open(long walletId, long companyId, int qty, BigDecimal priceLocal,
            BigDecimal fxRate) {
        Position p = new Position();
        p.walletId = walletId;
        p.companyId = companyId;
        p.qty = qty;
        p.avgPriceLocal = priceLocal;
        p.avgFxRate = fxRate;
        return p;
    }

    /**
     * 003 추가 매수 — 수량 가중 평균으로 평단·평균 체결 환율 갱신(FR-014, research.md R-08).
     * 매수 위탁수수료는 반영하지 않는다. scale은 컬럼 정의(평단·환율 모두 4)를 따른다.
     */
    public void addBuy(int buyQty, BigDecimal buyPriceLocal, BigDecimal buyFxRate) {
        BigDecimal oldQty = BigDecimal.valueOf(qty);
        BigDecimal addQty = BigDecimal.valueOf(buyQty);
        BigDecimal newQty = oldQty.add(addQty);
        avgPriceLocal = oldQty.multiply(avgPriceLocal).add(addQty.multiply(buyPriceLocal))
                .divide(newQty, 4, RoundingMode.HALF_UP);
        avgFxRate = oldQty.multiply(avgFxRate).add(addQty.multiply(buyFxRate))
                .divide(newQty, 4, RoundingMode.HALF_UP);
        qty += buyQty;
    }

    /** 003 매도 — 수량만 감소. 평단·평균 환율 불변(FR-014). qty가 0이 되면 호출부가 행을 삭제한다. */
    public void reduce(int sellQty) {
        qty -= sellQty;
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
