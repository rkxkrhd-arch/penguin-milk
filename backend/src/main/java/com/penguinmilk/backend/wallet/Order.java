package com.penguinmilk.backend.wallet;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.UUID;
import org.hibernate.annotations.Immutable;

/**
 * orders — 001에서는 읽기 전용 매핑. 쓰기(체결)는 003이 한다({@link #record}).
 *
 * <p>{@code @Immutable}은 Hibernate에서 UPDATE만 막는다 — INSERT는 허용되므로 append-only 체결에 맞는다.
 * 004의 T+1 채점({@code scored_*})은 그때 이 매핑에서 {@code @Immutable}을 걷어내거나 별도 경로로 채운다.
 */
@Entity
@Immutable
@Table(name = "orders")
public class Order {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "client_order_id", nullable = false, unique = true)
    private UUID clientOrderId;

    @Column(name = "user_id", nullable = false)
    private Long userId;

    @Column(name = "wallet_id", nullable = false)
    private Long walletId;

    @Column(name = "company_id", nullable = false)
    private Long companyId;

    @Column(nullable = false)
    private String side;

    @Column(nullable = false)
    private int qty;

    @Column(name = "price_local", nullable = false)
    private BigDecimal priceLocal;

    @Column(name = "fx_rate", nullable = false)
    private BigDecimal fxRate;

    @Column(name = "amount_krw", nullable = false)
    private long amountKrw;

    @Column(name = "fee_krw", nullable = false)
    private long feeKrw;

    @Column(name = "tax_krw", nullable = false)
    private long taxKrw;

    @Column(name = "executed_at", nullable = false)
    private OffsetDateTime executedAt;

    @Column(name = "saw_news", nullable = false)
    private boolean sawNews;

    @Column(name = "saw_chart", nullable = false)
    private boolean sawChart;

    @Column(name = "saw_volume", nullable = false)
    private boolean sawVolume;

    @Column(name = "saw_fin", nullable = false)
    private boolean sawFin;

    @Column(name = "scored_at")
    private OffsetDateTime scoredAt;

    @Column(name = "score_close_local")
    private BigDecimal scoreCloseLocal;

    @Column(name = "score_return")
    private BigDecimal scoreReturn;

    protected Order() {
    }

    /**
     * 003 체결 1건(FR-002·005·007·008, research.md R-03·R-04).
     * {@code id}·{@code executed_at}은 DB가, {@code scored_*}는 004가 채운다.
     */
    public static Order record(Long userId, Long walletId, Long companyId, String side, int qty,
            BigDecimal priceLocal, BigDecimal fxRate, long amountKrw, long feeKrw, long taxKrw,
            boolean sawNews, boolean sawChart, boolean sawVolume, boolean sawFin, UUID clientOrderId) {
        Order o = new Order();
        o.userId = userId;
        o.walletId = walletId;
        o.companyId = companyId;
        o.side = side;
        o.qty = qty;
        o.priceLocal = priceLocal;
        o.fxRate = fxRate;
        o.amountKrw = amountKrw;
        o.feeKrw = feeKrw;
        o.taxKrw = taxKrw;
        o.sawNews = sawNews;
        o.sawChart = sawChart;
        o.sawVolume = sawVolume;
        o.sawFin = sawFin;
        o.clientOrderId = clientOrderId;
        o.executedAt = OffsetDateTime.now();
        return o;
    }

    public Long getId() {
        return id;
    }

    public UUID getClientOrderId() {
        return clientOrderId;
    }

    public Long getUserId() {
        return userId;
    }

    public Long getWalletId() {
        return walletId;
    }

    public Long getCompanyId() {
        return companyId;
    }

    public String getSide() {
        return side;
    }

    public int getQty() {
        return qty;
    }

    public BigDecimal getPriceLocal() {
        return priceLocal;
    }

    public BigDecimal getFxRate() {
        return fxRate;
    }

    public long getAmountKrw() {
        return amountKrw;
    }

    public long getFeeKrw() {
        return feeKrw;
    }

    public long getTaxKrw() {
        return taxKrw;
    }

    public OffsetDateTime getExecutedAt() {
        return executedAt;
    }

    public boolean isSawNews() {
        return sawNews;
    }

    public boolean isSawChart() {
        return sawChart;
    }

    public boolean isSawVolume() {
        return sawVolume;
    }

    public boolean isSawFin() {
        return sawFin;
    }

    // ── 004 T+1 채점 결과 (FR-019) ─────────────────────────────────
    // 쓰기는 OrderRepository.scoreT1() 네이티브 UPDATE가 한다(@Immutable이 엔티티 UPDATE를 막는다).
    // 읽기는 성적표 목록과 채점 대기 판정이 쓴다.

    /** 채점 시각. {@code null}이면 아직 T+1 종가가 없다 — 화면 `채점 대기`. */
    public OffsetDateTime getScoredAt() {
        return scoredAt;
    }

    /** T+1 종가(종목 통화). 미채점이면 {@code null}. */
    public BigDecimal getScoreCloseLocal() {
        return scoreCloseLocal;
    }

    /** T+1 성과율 — <b>소수</b>다(0.02 = 2%). 계약의 {@code returnPct}는 이 값 ×100. */
    public BigDecimal getScoreReturn() {
        return scoreReturn;
    }
}
