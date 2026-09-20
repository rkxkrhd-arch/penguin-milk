package com.penguinmilk.backend.topic;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import java.time.LocalDate;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * {@code GET /api/news/overlaps} (T069 · FR-024 · FR-018).
 *
 * <p><b>비로그인도 열린다</b> — 계약이 {@code security: []}다.
 * 겹침이 없으면 빈 배열이고 화면이 카드를 통째로 숨긴다(FR-026).
 */
@RestController
@Tag(name = "news")
public class NewsOverlapController {

    private final NewsOverlapService service;

    public NewsOverlapController(NewsOverlapService service) {
        this.service = service;
    }

    @GetMapping("/api/news/overlaps")
    @Operation(summary = "오늘의 겹침 — 뉴스와 거래량이 같이 튄 종목")
    public NewsOverlapService.OverlapView overlaps(
            @RequestParam(name = "date", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
        return service.view(date);
    }
}
