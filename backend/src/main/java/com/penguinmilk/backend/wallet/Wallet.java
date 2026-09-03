package com.penguinmilk.backend.wallet;

import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;

/** wallet — kind('live'|'replay')·run_id는 1차부터 둔다(헌법 VI). live는 사용자당 1개(DB UNIQUE). */
@Entity
@Table(name = "wallet")
public class Wallet {

    public static final String KIND_LIVE = "live";

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_id", nullable = false)
    private Long userId;

    @Column(nullable = false)
    private String kind = KIND_LIVE;

    @Column(name = "run_id")
    private String runId;

    @Column(name = "cash_krw", nullable = false)
    private long cashKrw;

    @Column(name = "seeded_at", nullable = false, insertable = false, updatable = false)
    private OffsetDateTime seededAt;

    protected Wallet() {
    }

    public Wallet(Long userId, long cashKrw) {
        this.userId = userId;
        this.cashKrw = cashKrw;
    }

    public Long getId() {
        return id;
    }

    public Long getUserId() {
        return userId;
    }

    public String getKind() {
        return kind;
    }

    public String getRunId() {
        return runId;
    }

    public long getCashKrw() {
        return cashKrw;
    }

    public OffsetDateTime getSeededAt() {
        return seededAt;
    }

    /**
     * 003 매수 총 출금액(체결금액 + 위탁수수료) 차감(FR-006·025). settleKrw > 가용현금이면
     * 거부하고 잔고를 바꾸지 않는다. DB {@code CHECK (cash_krw >= 0)}이 최후 방어선.
     */
    public void applyBuy(long settleKrw) {
        if (settleKrw > cashKrw) {
            throw new CustomError(ErrorCode.INSUFFICIENT_CASH);
        }
        cashKrw -= settleKrw;
    }

    /** 003 매도 총 입금액(체결금액 − 위탁수수료 − 세금) 가산(FR-025). */
    public void applySell(long settleKrw) {
        cashKrw += settleKrw;
    }
}
