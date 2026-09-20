package com.penguinmilk.backend.topic;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import java.time.LocalDate;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * {@code GET /api/news/globe} (T024 · FR-003·004·005·011·018).
 *
 * <p><b>비로그인도 열린다</b> — 계약이 {@code security: []}다(FR-018 · AU-06).
 * 뉴스는 로그인을 요구하지 않는 것이 이 서비스의 진입 설계다.
 *
 * <p>조회 실패는 전역 예외 처리기가 {@code 503} + {@code retryable: true}로 바꾼다
 * (001 FR-029). 여기서 try/catch로 빈 목록을 돌려주지 않는다 — 실패가 "오늘 0건"으로
 * 보이면 데이터 결손이 정상 상태로 읽힌다.
 */
@RestController
@Tag(name = "news")
public class NewsGlobeController {

    private final NewsGlobeService service;

    public NewsGlobeController(NewsGlobeService service) {
        this.service = service;
    }

    @GetMapping("/api/news/globe")
    @Operation(summary = "지구본 — 5개국 오늘 토픽 건수")
    public NewsGlobeService.GlobeView globe(
            // 009 FR-009 — 생략하면 종전과 같다. 형식이 틀리면 바인딩 실패 → 400 VALIDATION(FR-011).
            @RequestParam(name = "date", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
        return service.view(date);
    }
}
