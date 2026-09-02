package com.penguinmilk.backend.company;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * {@code GET /api/companies} — 스크리너 (계약 {@code Screener}/{@code CompanyCard}).
 *
 * <p>001 {@code T036}이 최소 구현(등락률 정렬만)을 세웠고 <b>002 {@code T043}이 여기를
 * {@link ScreenerService}로 옮겼다</b> — 거래량 배수·뉴스 칩·정렬 4종·정렬 뱃지가 002 소관이다
 * (FR-001~007). 001 {@code CompanyService}의 docblock이 그 확장을 예고해 두었다.
 *
 * <p>파라미터 검증·기본값은 서비스가 갖는다 — 컨트롤러는 계약의 쿼리 파라미터를 그대로 넘기는
 * 일만 한다. {@code sort}의 기본값 {@code change}도 서비스에 있다(계약 {@code default}와
 * 한 곳에서 만나야 한다).
 */
@RestController
public class CompanyController {

    private final ScreenerService screenerService;

    public CompanyController(ScreenerService screenerService) {
        this.screenerService = screenerService;
    }

    @GetMapping("/api/companies")
    public ScreenerService.Screener companies(
            @RequestParam(required = false) String industry,
            @RequestParam(required = false) String market,
            @RequestParam(required = false) String sort) {
        return screenerService.screen(industry, market, sort);
    }
}
