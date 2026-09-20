package com.penguinmilk.backend.replay.dto;

import java.time.OffsetDateTime;
import java.util.List;
import org.springframework.lang.Nullable;

/**
 * 계약 {@code ReplayRun} — 지난 회차 한 줄(009 FR-023·FR-025).
 *
 * @param weeksPlayed 실제로 진행한 주차 수. {@code skip}이면 총 주 수보다 작다
 */
public record ReplayRun(String runId, long sessionId, ScenarioPresetView preset, String status,
        OffsetDateTime startedAt, @Nullable OffsetDateTime endedAt, int weeksPlayed, int totalWeeks) {

    /** {@code GET /api/replay/runs} 200 — {@code {items}}. */
    public record Items(List<ReplayRun> items) {
    }
}
