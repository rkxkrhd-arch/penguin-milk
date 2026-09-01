package com.penguinmilk.backend.company;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * {@code GET /api/companies/{companyId}/topics} — 002 FR-014~FR-017 (T033).
 *
 * <p>차트 핀 · "이 종목 관련 뉴스" 목록 · 겹침 캡션이 <b>이 한 응답</b>에서 나온다.
 * 비로그인도 조회한다(FR-027 · AU-06). 컨트롤러는 리포지터리를 직접 주입받지 않는다(헌법 VI).
 */
@RestController
public class CompanyTopicController {

    private final CompanyTopicService companyTopicService;

    public CompanyTopicController(CompanyTopicService companyTopicService) {
        this.companyTopicService = companyTopicService;
    }

    @GetMapping("/api/companies/{companyId}/topics")
    public CompanyTopicService.Topics topics(
            @PathVariable long companyId,
            @RequestParam(required = false) String range) {
        return companyTopicService.topics(companyId, range);
    }
}
