package com.penguinmilk.backend.replay;

import com.penguinmilk.backend.replay.dto.NewsCoverage;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * {@code GET /api/news/coverage} (009 FR-008·FR-010·FR-014 · S20).
 *
 * <p>경로는 뉴스({@code /api/news/**})지만 자료는 009의 것({@code news_day_status})이라 이 패키지에
 * 둔다. 계약이 {@code security: []}이고 {@code SecurityConfig.PERMIT_ALL_GET}의 {@code /api/news/**}가
 * 이미 덮는다 — {@code PublicPathContractTest}가 그 사실을 본다.
 */
@RestController
@Tag(name = "news")
public class NewsCoverageController {

    private final NewsCoverageService service;

    public NewsCoverageController(NewsCoverageService service) {
        this.service = service;
    }

    @GetMapping("/api/news/coverage")
    @Operation(summary = "열람 가능한 날짜 — 백필이 실제로 채운 날짜와 그 날 토픽 건수")
    public NewsCoverage coverage() {
        return service.coverage();
    }
}
