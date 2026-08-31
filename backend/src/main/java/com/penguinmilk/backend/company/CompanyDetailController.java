package com.penguinmilk.backend.company;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

/**
 * {@code GET /api/companies/{companyId}} — 002 FR-008·FR-012·FR-013 (T022).
 *
 * <p>비로그인도 조회한다(FR-027 · AU-06). 컨트롤러는 리포지터리를 직접 주입받지 않는다(헌법 VI).
 *
 * <p>{@code GET /api/companies}(목록)는 001 {@code CompanyController}가 갖고 있다 —
 * 002는 T043에서 그쪽을 FR-001~007로 확장한다.
 */
@RestController
public class CompanyDetailController {

    private final CompanyDetailService companyDetailService;

    public CompanyDetailController(CompanyDetailService companyDetailService) {
        this.companyDetailService = companyDetailService;
    }

    @GetMapping("/api/companies/{companyId}")
    public CompanyDetailService.CompanyDetail detail(@PathVariable long companyId) {
        return companyDetailService.detail(companyId);
    }
}
