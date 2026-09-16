package com.penguinmilk.backend.replay;

import com.penguinmilk.backend.auth.PenguinPrincipal;
import com.penguinmilk.backend.replay.dto.ReplayRun;
import com.penguinmilk.backend.replay.dto.ReplaySessionView;
import com.penguinmilk.backend.replay.dto.Requests;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * 회차의 생애 경로(009 FR-023·FR-025·FR-027·FR-028·FR-032·FR-042 · S38).
 *
 * <p><b>되돌리는 경로가 없다</b>(SC-012). 전진은 몸통에 현재 주차를 싣는 POST 하나뿐이고 경로에 주차
 * 번호가 없다 — 주소로 목적지를 정할 수 없다. {@code ReplayContractTest.noRewindPathExists}가 계약과
 * 구현 양쪽에서 그 사실을 본다.
 */
@RestController
@Tag(name = "replay")
public class ReplaySessionController {

    private final ReplaySessionService service;

    public ReplaySessionController(ReplaySessionService service) {
        this.service = service;
    }

    @GetMapping("/api/replay/sessions/current")
    @Operation(summary = "진행 중인 내 세션 — 없으면 204")
    public ResponseEntity<ReplaySessionView> current(@AuthenticationPrincipal PenguinPrincipal principal) {
        return service.current(principal.userId())
                .map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.noContent().build());
    }

    @PostMapping("/api/replay/sessions")
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(summary = "세션 시작 — 프리셋 하나를 골라 플레이 지갑 ₩10,000,000을 새로 받는다")
    public ReplaySessionView start(@Valid @RequestBody Requests.Start req,
            @AuthenticationPrincipal PenguinPrincipal principal) {
        return service.start(principal.userId(), req.presetId());
    }

    @PostMapping("/api/replay/sessions/{sessionId}/advance")
    @Operation(summary = "한 주 전진 — 화면이 아는 현재 주차를 함께 보내고, 서버 커서와 다르면 409")
    public ReplaySessionView advance(@PathVariable("sessionId") long sessionId,
            @Valid @RequestBody Requests.Advance req, @AuthenticationPrincipal PenguinPrincipal principal) {
        return service.advance(principal.userId(), sessionId, req.currentWeek());
    }

    @PostMapping("/api/replay/sessions/{sessionId}/finish")
    @Operation(summary = "세션 종료 — skip은 남은 기간을 건너뛰고 채점으로, quit은 일반 화면으로")
    public ReplaySessionView finish(@PathVariable("sessionId") long sessionId,
            @Valid @RequestBody Requests.Finish req, @AuthenticationPrincipal PenguinPrincipal principal) {
        return service.finish(principal.userId(), sessionId, req.reason());
    }

    @GetMapping("/api/replay/runs")
    @Operation(summary = "지난 회차 — 본인 것만")
    public ReplayRun.Items runs(@AuthenticationPrincipal PenguinPrincipal principal) {
        return service.runs(principal.userId());
    }
}
