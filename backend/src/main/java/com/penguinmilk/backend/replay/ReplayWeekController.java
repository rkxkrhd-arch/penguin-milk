package com.penguinmilk.backend.replay;

import com.penguinmilk.backend.auth.PenguinPrincipal;
import com.penguinmilk.backend.replay.dto.ReplayWeek;
import com.penguinmilk.backend.replay.dto.Requests;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * 주차 화면과 열람 기록(009 FR-031·FR-033·FR-040·FR-047 · S56).
 *
 * <p>{@code /week}에 주차 번호가 없다 — 보이는 주차는 언제나 서버 커서다. {@code /week/{n}} 같은 경로를
 * 만들지 않는 것이 SC-012의 절반이다(나머지 절반은 되돌리는 경로가 없는 것).
 */
@RestController
@Tag(name = "replay")
public class ReplayWeekController {

    private final ReplayWeekService service;

    public ReplayWeekController(ReplayWeekService service) {
        this.service = service;
    }

    @GetMapping("/api/replay/sessions/{sessionId}/week")
    @Operation(summary = "주차 화면 — 네 가지(주가 변화·토픽·최신 공시 재무·포트폴리오 변화) + as-of 배지")
    public ReplayWeek week(@PathVariable("sessionId") long sessionId,
            @AuthenticationPrincipal PenguinPrincipal principal) {
        return service.week(principal.userId(), sessionId);
    }

    @PostMapping("/api/replay/sessions/{sessionId}/views")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(summary = "그 주차에 연 토픽을 남긴다 — 주차별 판단 이력의 열람 쪽 원천")
    public void view(@PathVariable("sessionId") long sessionId, @Valid @RequestBody Requests.View req,
            @AuthenticationPrincipal PenguinPrincipal principal) {
        service.recordView(principal.userId(), sessionId, req.topicId());
    }
}
