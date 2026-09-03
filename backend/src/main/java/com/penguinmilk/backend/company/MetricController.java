package com.penguinmilk.backend.company;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

/**
 * {@code GET /api/companies/{companyId}/metrics} — 참고 지표 7종 (T052 · 002 FR-019~023).
 *
 * <p>계약 응답은 {@code {items: [...]}}이고 <b>항상 일곱 개</b>다. 값이 없거나 업종 평균이
 * 없어도 항목은 온다 — 감추는 것은 화면의 일이다(FR-023a).
 *
 * <p>존재하지 않는 종목은 404다(계약 {@code CompanyId}). 서비스가 판단하고 컨트롤러는
 * 경로 파라미터만 넘긴다 — {@code CompanyDetailController}와 같은 모양이다.
 */
@RestController
public class MetricController {

    private final MetricService metricService;

    public MetricController(MetricService metricService) {
        this.metricService = metricService;
    }

    @GetMapping("/api/companies/{companyId}/metrics")
    public MetricService.Metrics metrics(@PathVariable long companyId) {
        return metricService.metrics(companyId);
    }
}
