package com.penguinmilk.backend.company;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * {@code GET /api/companies/{companyId}/chart} — 002 FR-009·FR-010·FR-011 (T020).
 *
 * <p>비로그인도 조회한다(FR-027 · AU-06). 컨트롤러는 리포지터리를 직접 주입받지 않는다(헌법 VI).
 */
@RestController
public class ChartController {

    private final ChartService chartService;

    public ChartController(ChartService chartService) {
        this.chartService = chartService;
    }

    @GetMapping("/api/companies/{companyId}/chart")
    public ChartService.Chart chart(
            @PathVariable long companyId,
            @RequestParam(required = false) String range) {
        return chartService.chart(companyId, range);
    }
}
