package com.penguinmilk.backend.replay;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.LocalDate;
import org.hibernate.annotations.Immutable;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/**
 * {@code scenario_preset} — 문제 하나(009 FR-020·FR-021·FR-049-A · S33).
 *
 * <p><b>서빙은 읽기만 한다</b>({@code @Immutable}). 프리셋은 확정 창 안에서 파이프라인이 만들고 사람이
 * 검수해 확정한다 — 서버에 만들거나 고치는 경로가 없다(계약에도 없다). 주차 규칙은 여기 한 곳에만
 * 있다({@link #weekEndOn}) — Python 쪽({@code ai/backfill/week_metrics.py})과 글자까지 같아야 한다.
 */
@Entity
@Immutable
@Table(name = "scenario_preset")
public class ScenarioPreset {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    private String title;

    @Column(nullable = false)
    private String blurb;

    @Column(name = "start_on", nullable = false)
    private LocalDate startOn;

    @Column(name = "end_on", nullable = false)
    private LocalDate endOn;

    /** 컬럼은 SMALLINT(4~26). {@code ddl-auto=validate}가 JDBC 타입까지 대조하므로 int2로 못 박는다. */
    @JdbcTypeCode(SqlTypes.SMALLINT)
    @Column(nullable = false)
    private Integer weeks;

    /** 해설(FR-049-A). 채점 화면에서만 보인다 — 주차 화면 DTO에는 이 값을 싣는 자리가 없다. */
    @Column
    private String commentary;

    @Column(nullable = false)
    private boolean reviewed;

    @Column(name = "reviewed_on")
    private LocalDate reviewedOn;

    protected ScenarioPreset() {
    }

    public Long getId() {
        return id;
    }

    public String getTitle() {
        return title;
    }

    public String getBlurb() {
        return blurb;
    }

    public LocalDate getStartOn() {
        return startOn;
    }

    public LocalDate getEndOn() {
        return endOn;
    }

    public int getWeeks() {
        return weeks;
    }

    public String getCommentary() {
        return commentary;
    }

    public boolean isReviewed() {
        return reviewed;
    }

    public LocalDate getReviewedOn() {
        return reviewedOn;
    }

    /**
     * 주차 {@code k}(1부터)의 첫날 = {@code start_on + 7(k−1)}.
     */
    public LocalDate weekStartOn(int weekNo) {
        requireWeek(weekNo);
        return startOn.plusDays(7L * (weekNo - 1));
    }

    /**
     * 주차 {@code k}의 종료일 = {@code min(start_on + 7k − 1, end_on)} — 커서가 이 값을 나른다(FR-035).
     *
     * <p>마지막 주차만 짧을 수 있다. 구간 길이가 7의 배수가 아니면 마지막 주차가 {@code end_on}에서
     * 잘린다 — 잘린 주차에도 거래일이 하루라도 있으면 매매가 열린다(FR-030).
     */
    public LocalDate weekEndOn(int weekNo) {
        requireWeek(weekNo);
        LocalDate natural = startOn.plusDays(7L * weekNo - 1);
        return natural.isAfter(endOn) ? endOn : natural;
    }

    private void requireWeek(int weekNo) {
        if (weekNo < 1 || weekNo > weeks) {
            throw new IllegalArgumentException("주차가 범위 밖이다: " + weekNo + "/" + weeks);
        }
    }
}
