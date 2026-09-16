package com.penguinmilk.backend.topic;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import java.time.LocalDate;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * {@code GET /api/news/headlines} (005 FR-037).
 *
 * <p><b>비로그인도 열린다</b> — 계약이 {@code security: []}다(FR-018 · AU-06).
 * {@code SecurityConfig}의 {@code PERMIT_ALL_GET}에 이미 {@code /api/news/**}가 있어
 * 따로 더할 것이 없다. {@code PublicPathContractTest}가 그 사실을 검사한다.
 *
 * <p><b>{@code NewsTopicController}에 메서드를 더하지 않고 파일을 나눈다.</b> 둘은 답하는 질문이
 * 다르다 — 저쪽은 "이 나라의 오늘"이고 이쪽은 "오늘 제일 큰 뉴스"다. 같은 컨트롤러에 두면
 * {@code country}가 필수인 경로와 아닌 경로가 한 파일에 섞여, 나중에 읽는 사람이 둘을 같은
 * 규칙으로 고치게 된다.
 */
@RestController
@Tag(name = "news")
public class NewsHeadlineController {

    private final TopicCardService service;

    public NewsHeadlineController(TopicCardService service) {
        this.service = service;
    }

    @GetMapping("/api/news/headlines")
    @Operation(summary = "오늘의 헤드라인 — 기사 수가 가장 많은 토픽 (국가 무관)")
    public TopicCardService.HeadlinesView headlines(
            @RequestParam(name = "limit", defaultValue = "3") int limit,
            @RequestParam(name = "date", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
        return service.headlines(limit, date);
    }
}
