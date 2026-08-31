package com.penguinmilk.backend.company;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** GET /api/companies 최소 구현(T036) — 002가 확장한다. openapi.yaml Screener/CompanyCard 스키마 준수. */
@RestController
public class CompanyController {

    private final CompanyService companyService;

    public CompanyController(CompanyService companyService) {
        this.companyService = companyService;
    }

    @GetMapping("/api/companies")
    public CompanyService.Screener companies(
            @RequestParam(required = false) String industry,
            @RequestParam(required = false) String market,
            @RequestParam(required = false) String sort) {
        return companyService.screen(industry, market, sort);
    }
}
