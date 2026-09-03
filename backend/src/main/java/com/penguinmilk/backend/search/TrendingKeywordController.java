package com.penguinmilk.backend.search;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.penguinmilk.backend.company.CompanyTopicService;

/**
 * {@code GET /api/keywords/trending} — 최근 7일 급증 키워드 (005 T070 · FR-025).
 *
 * <p>⚠️ <b>이 경로는 006 소유다</b>({@code tags: [search]}). 005는 <b>화면만</b> 갖고
 * 데이터·쿼리는 006이 소유한다 — 005가 {@code topic/} 안에 숨겨 두면 006이 못 찾아
 * 같은 쿼리를 다시 짠다.
 *
 * <p>⚠️ <b>{@code contracts/README.md}는 {@code keyword/} 패키지를 새로 만들라고 했지만
 * {@code search/}에 넣었다.</b> 그 문서를 쓸 때는 006이 착수 전이었는데, 지금은
 * {@link SearchRepository}·{@link SearchService}가 이미 {@code keyword_daily}를 읽고 있다.
 * 패키지를 새로 파면 006의 소유가 둘로 갈린다.
 *
 * <p>006이 {@code /api/search}의 {@code suggestions}를 채울 때 <b>이 쿼리를 함께 쓴다</b> —
 * 같은 산출이어야 첫 화면의 칩과 검색 제안이 어긋나지 않는다(005 SC-010).
 */
@RestController
@Tag(name = "search")
public class TrendingKeywordController {

    private final TrendingKeywordService service;

    public TrendingKeywordController(TrendingKeywordService service) {
        this.service = service;
    }

    @GetMapping("/api/keywords/trending")
    @Operation(summary = "최근 7일 급증 키워드")
    public List<CompanyTopicService.KeywordChip> trending(
            @RequestParam(name = "limit", defaultValue = "5") int limit) {
        return service.trending(limit);
    }
}
