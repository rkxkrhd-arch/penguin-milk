package com.penguinmilk.backend.topic;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;

/**
 * {@code GET /api/topics/{topicId}} (T054 · FR-012~018).
 *
 * <p><b>비로그인도 열린다</b> — 계약이 {@code security: []}다(FR-018 · AU-06).
 *
 * <p><b>주소만으로 열리는 것이 FR-017의 요구</b>다 — 002 차트 핀·관련 뉴스와 006 검색 결과가
 * 이 경로로 들어온다. 브리핑 패널을 거쳐야만 볼 수 있게 만들면 그 진입로가 전부 막힌다.
 *
 * <p>없는 토픽과 <b>업종 라벨 없는 토픽</b>은 둘 다 {@code 404}다. 후자는 저장돼 있지만 열 수
 * 없고(007 FR-014), 존재를 알려 줄 이유가 없다 — {@code 403}으로 구분하면 "있긴 있다"는
 * 정보를 흘리는 셈이고 사용자가 할 수 있는 일도 없다.
 *
 * <p>조회 실패는 전역 처리기가 {@code 503} + {@code retryable}로 바꾼다(001 FR-029).
 * 계약에 {@code 503}이 없어 프론트가 그 분기를 못 받던 문제는 정정 ①로 해소됐다.
 */
@RestController
@Tag(name = "news")
public class TopicReportController {

    private final TopicReportService service;

    public TopicReportController(TopicReportService service) {
        this.service = service;
    }

    @GetMapping("/api/topics/{topicId}")
    @Operation(summary = "토픽 레포트")
    public TopicReportService.ReportView report(@PathVariable("topicId") long topicId) {
        return service.find(topicId)
                .orElseThrow(() -> new CustomError(ErrorCode.NOT_FOUND, "토픽을 찾을 수 없습니다",
                        Map.of("topicId", String.valueOf(topicId))));
    }
}
