package com.penguinmilk.backend.replay;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import org.hibernate.annotations.Generated;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/**
 * {@code replay_session} — 회차 + 커서(009 FR-023·FR-027·FR-029·FR-042 · S34).
 *
 * <p><b>커서를 바꾸는 코드가 이 클래스에 없다.</b> {@code current_week}·{@code week_end_on}·{@code status}는
 * {@link ReplaySessionRepository}의 조건부 UPDATE만 바꾼다 — "현재 주차가 기대값이면 +1"을 한 문장으로
 * 해야 같은 전진 요청이 두 번 와도 한 번만 먹는다(FR-042 · S46). 엔티티에 setter를 두면 읽고-더하고-저장하는
 * 경로가 생기고, 그 경로는 경합에서 두 번 전진한다.
 *
 * <p>벽시계 값({@code started_at}·{@code ended_at})은 DB가 찍는다. 이 패키지는 시계를 읽지 않는다
 * ({@code ReplaySourceScanTest}) — 세션의 "지금"은 커서다.
 */
@Entity
@Table(name = "replay_session")
public class ReplaySession {

    public static final String STATUS_ACTIVE = "active";
    public static final String STATUS_ENDED = "ended";

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_id", nullable = false)
    private Long userId;

    @Column(name = "preset_id", nullable = false)
    private Long presetId;

    @Column(name = "wallet_id", nullable = false)
    private Long walletId;

    @Column(name = "run_id", nullable = false)
    private String runId;

    @JdbcTypeCode(SqlTypes.SMALLINT)
    @Column(name = "total_weeks", nullable = false)
    private Integer totalWeeks;

    @JdbcTypeCode(SqlTypes.SMALLINT)
    @Column(name = "current_week", nullable = false)
    private Integer currentWeek;

    @Column(name = "week_end_on", nullable = false)
    private LocalDate weekEndOn;

    @Column(nullable = false)
    private String status;

    /** DB {@code DEFAULT now()}가 찍고 INSERT 뒤 되읽는다 — 응답의 {@code startedAt}이 이 값이다. */
    @Generated
    @Column(name = "started_at", nullable = false)
    private OffsetDateTime startedAt;

    @Column(name = "ended_at")
    private OffsetDateTime endedAt;

    protected ReplaySession() {
    }

    /**
     * 1주차에서 시작한다(FR-023). 커서 초기값은 프리셋의 규칙으로 계산한 1주차 종료일이고, 그 뒤로는
     * {@link ReplaySessionRepository#advance}가 다음 값을 받아 쓴다.
     */
    public static ReplaySession start(Long userId, ScenarioPreset preset, Long walletId, String runId) {
        ReplaySession s = new ReplaySession();
        s.userId = userId;
        s.presetId = preset.getId();
        s.walletId = walletId;
        s.runId = runId;
        s.totalWeeks = preset.getWeeks();
        s.currentWeek = 1;
        s.weekEndOn = preset.weekEndOn(1);
        s.status = STATUS_ACTIVE;
        return s;
    }

    /** 이 세션이 "지금"이라고 부르는 시점 — 이 패키지의 모든 조회가 이 값을 첫 인자로 받는다. */
    public AsOfCursor cursor() {
        return new AsOfCursor(id, runId, walletId, currentWeek, totalWeeks, weekEndOn);
    }

    /**
     * 채점용 커서 — <b>구간 끝</b>이 기준이다(FR-032 · FR-043). {@code skip}으로 3주차에 끝냈어도
     * "지금까지의 매매를 구간 끝 종가로 평가"하므로 게이트 날짜는 {@code end_on}이다. 종료된 세션에만
     * 허용한다 — 진행 중 세션이 이 커서로 조회하면 그것이 곧 누출이다(FR-036).
     */
    public AsOfCursor scoringCursor(ScenarioPreset preset) {
        if (!isEnded()) {
            throw new IllegalStateException("진행 중인 세션은 구간 끝 커서를 가질 수 없다: " + id);
        }
        return new AsOfCursor(id, runId, walletId, totalWeeks, totalWeeks, preset.getEndOn());
    }

    public boolean isEnded() {
        return STATUS_ENDED.equals(status);
    }

    public Long getId() {
        return id;
    }

    public Long getUserId() {
        return userId;
    }

    public Long getPresetId() {
        return presetId;
    }

    public Long getWalletId() {
        return walletId;
    }

    public String getRunId() {
        return runId;
    }

    public int getTotalWeeks() {
        return totalWeeks;
    }

    public int getCurrentWeek() {
        return currentWeek;
    }

    public LocalDate getWeekEndOn() {
        return weekEndOn;
    }

    public String getStatus() {
        return status;
    }

    public OffsetDateTime getStartedAt() {
        return startedAt;
    }

    public OffsetDateTime getEndedAt() {
        return endedAt;
    }
}
