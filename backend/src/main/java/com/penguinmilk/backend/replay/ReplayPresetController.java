package com.penguinmilk.backend.replay;

import com.penguinmilk.backend.replay.dto.ScenarioPresetView;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * {@code GET /api/replay/presets} (009 FR-019·FR-020·FR-021 · S38).
 *
 * <p>로그인·닉네임 확정이 필요하다 — 계약에 {@code security: []}가 없고 {@code SecurityConfig}의
 * 기본값(ROLE_USER)이 그대로 적용된다.
 */
@RestController
@Tag(name = "replay")
public class ReplayPresetController {

    private final ReplaySessionService service;

    public ReplayPresetController(ReplaySessionService service) {
        this.service = service;
    }

    @GetMapping("/api/replay/presets")
    @Operation(summary = "시나리오 프리셋 카드 목록 — 검수 통과 + 구간 전체가 백필된 것만")
    public ScenarioPresetView.Items presets() {
        return service.presets();
    }
}
