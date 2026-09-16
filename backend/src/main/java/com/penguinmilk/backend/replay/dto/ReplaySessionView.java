package com.penguinmilk.backend.replay.dto;

import com.penguinmilk.backend.replay.ReplaySession;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import org.springframework.lang.Nullable;

/**
 * 계약 {@code ReplaySession} — 회차 + 커서(009 FR-023·FR-027·FR-029·FR-042).
 *
 * <p>{@code weekEndOn}이 커서다. 화면은 이 값을 배지에 그대로 쓰고 계산하지 않는다(FR-040).
 */
public record ReplaySessionView(long id, long presetId, String runId, int totalWeeks, int currentWeek,
        LocalDate weekEndOn, String status, OffsetDateTime startedAt, @Nullable OffsetDateTime endedAt) {

    public static ReplaySessionView of(ReplaySession s) {
        return new ReplaySessionView(s.getId(), s.getPresetId(), s.getRunId(), s.getTotalWeeks(),
                s.getCurrentWeek(), s.getWeekEndOn(), s.getStatus(), s.getStartedAt(), s.getEndedAt());
    }
}
