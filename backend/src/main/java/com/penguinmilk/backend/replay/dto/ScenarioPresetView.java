package com.penguinmilk.backend.replay.dto;

import com.penguinmilk.backend.replay.ScenarioPreset;
import java.time.LocalDate;
import java.util.List;

/**
 * 계약 {@code ScenarioPreset} — 카드 한 장(009 FR-019·FR-020·FR-021).
 *
 * <p><b>해설이 없다.</b> 엔티티에는 {@code commentary}가 있지만 이 record에는 그 자리가 없어서
 * 실수로도 실리지 않는다(FR-049-A · {@code ReplayContractTest.commentaryLivesOnlyInTheScorecard}).
 */
public record ScenarioPresetView(long id, String title, String blurb, LocalDate startOn, LocalDate endOn, int weeks) {

    public static ScenarioPresetView of(ScenarioPreset p) {
        return new ScenarioPresetView(p.getId(), p.getTitle(), p.getBlurb(), p.getStartOn(), p.getEndOn(),
                p.getWeeks());
    }

    /** {@code GET /api/replay/presets} 200 — {@code {items}}. */
    public record Items(List<ScenarioPresetView> items) {
    }
}
