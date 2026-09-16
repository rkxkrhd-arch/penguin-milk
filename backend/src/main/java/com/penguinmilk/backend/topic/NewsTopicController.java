package com.penguinmilk.backend.topic;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import java.time.LocalDate;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * {@code GET /api/news/topics?country=} (T041 · FR-008·009·010·018).
 *
 * <p><b>비로그인도 열린다</b> — 계약이 {@code security: []}다(FR-018 · AU-06).
 */
@RestController
@Tag(name = "news")
public class NewsTopicController {

    private final TopicCardService service;

    public NewsTopicController(TopicCardService service) {
        this.service = service;
    }

    @GetMapping("/api/news/topics")
    @Operation(summary = "브리핑 패널 — 국가의 오늘 토픽 카드 (업종당 1건, 최대 6장)")
    public TopicCardService.CountryTopicsView topics(@RequestParam("country") String country,
            @RequestParam(name = "date", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
        return service.view(country, date);
    }
}
