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

    /** 009 플레이 지갑. 회차({@code run_id})마다 하나씩 새로 만들고 시드로 시작한다(FR-023). */
    public static final String KIND_REPLAY = "replay";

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

    /**
     * 009 S37 — 회차 지갑. {@code kind='replay'}와 {@code run_id}를 함께 받는다.
     *
     * <p>live 생성자에 {@code kind}만 덧붙이지 않은 이유: {@code run_id} 없는 replay 지갑은
     * 어느 회차의 것인지 말할 수 없고, {@code UNIQUE NULLS NOT DISTINCT (user_id, kind, run_id)}가
     * 그런 지갑을 사용자당 하나로 묶어 두 번째 회차 시작이 DB에서 막힌다. 둘을 한 생성자로
     * 받아야 그 조합이 빠지지 않는다.
     */
    public Wallet(Long userId, String kind, String runId, long cashKrw) {
        this.userId = userId;
        this.kind = kind;
        this.runId = runId;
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
