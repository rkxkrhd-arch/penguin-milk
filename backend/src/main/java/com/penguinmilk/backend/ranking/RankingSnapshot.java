package com.penguinmilk.backend.ranking;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.time.OffsetDateTime;

/**
 * {@code ranking_snapshot} — 001이 004를 위해 만들어 둔 테이블(001 data-model §3 "랭킹").
 * 스키마 변경 0.
 *
 * <p>두 가지 일을 한다(FR-009·FR-022):
 * <ul>
 *   <li><b>복원</b> — Redis가 비면 마지막 배치로 순위를 되살린다. 재계산이 아니라 스냅샷인 이유는
 *       Redis가 비었다는 건 {@code price:*}(TTL 60s)도 사라졌다는 뜻이고, 그때
 *       {@code valuate()}는 현재가를 못 읽어 던진다. 스냅샷은 DB에만 의존해 그 상황에서 유일하게 동작한다.</li>
 *   <li><b>MDD</b> — 성적표의 최대 낙폭은 "일별 총 평가자산 스냅샷 기준"으로 정의됐다(FR-022).
 *       {@code idx_ranksnap_user}가 이 조회를 받는다.</li>
 * </ul>
 *
 * <p>한 번의 잡 실행은 모든 사용자 행에 <b>같은 {@code capturedAt}</b>을 쓴다 — 그 값이 배치 식별자다.
 */
@Entity
@Table(name = "ranking_snapshot")
public class RankingSnapshot {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_id", nullable = false)
    private Long userId;

    /** 1부터. 동점도 순위는 갈린다(FR-001 닉네임 규칙). */
    @Column(name = "rank", nullable = false)
    private int rank;

    @Column(name = "total_asset_krw", nullable = false)
    private long totalAssetKrw;

    /** 주문 0건이면 NULL — 화면 `—`. 0%(아무것도 확인하지 않음)와 다르다. */
    @Column(name = "check_rate")
    private BigDecimal checkRate;

    @Column(name = "captured_at", nullable = false)
    private OffsetDateTime capturedAt;

    protected RankingSnapshot() {
    }

    public RankingSnapshot(Long userId, int rank, long totalAssetKrw, BigDecimal checkRate,
            OffsetDateTime capturedAt) {
        this.userId = userId;
        this.rank = rank;
        this.totalAssetKrw = totalAssetKrw;
        this.checkRate = checkRate;
        this.capturedAt = capturedAt;
    }

    public Long getId() {
        return id;
    }

    public Long getUserId() {
        return userId;
    }

    public int getRank() {
        return rank;
    }

    public long getTotalAssetKrw() {
        return totalAssetKrw;
    }

    public BigDecimal getCheckRate() {
        return checkRate;
    }

    public OffsetDateTime getCapturedAt() {
        return capturedAt;
    }
}
