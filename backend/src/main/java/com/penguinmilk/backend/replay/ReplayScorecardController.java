package com.penguinmilk.backend.replay;

import com.penguinmilk.backend.auth.PenguinPrincipal;
import com.penguinmilk.backend.replay.dto.ReplayScorecard;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

/**
 * {@code GET /api/replay/runs/{runId}/scorecard} (009 FR-043~FR-049-A · S80).
 *
 * <p>본인 회차만(헌법 VII) — 남의 것과 없는 것은 같은 404다. 진행 중이면 409(채점은 종료 뒤에만).
 * 응답에 순위·등수는 없다(FR-048) — {@code ReplayContractTest}가 스키마 이름으로 본다.
 */
@RestController
@Tag(name = "replay")
public class ReplayScorecardController {

    private final ReplayScoringService service;

    public ReplayScorecardController(ReplayScoringService service) {
        this.service = service;
    }

    @GetMapping("/api/replay/runs/{runId}/scorecard")
    @Operation(summary = "회차 채점표 — 초과수익률·최대 낙폭·기여도·환율 효과·확인율·벤치마크·판단 이력·해설")
    public ReplayScorecard scorecard(@PathVariable("runId") String runId,
            @AuthenticationPrincipal PenguinPrincipal principal) {
        return service.scorecard(principal.userId(), runId);
    }
}
