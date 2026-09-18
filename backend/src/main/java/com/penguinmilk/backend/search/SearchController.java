package com.penguinmilk.backend.search;

import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import com.penguinmilk.backend.fx.FxStaleRule;
import java.time.LocalDate;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 키워드 검색(006) — 001 계약 {@code GET /api/search}.
 *
 * <p><b>비로그인도 볼 수 있다</b>(FR-013). 계약에 {@code security: []}이고 {@code SecurityConfig}의
 * {@code PERMIT_ALL_GET}에 {@code /api/search}가 이미 들어 있다 — 006이 보안 설정을 건드리지 않는다.
 *
 * <p>컨트롤러는 <b>입력 거부만</b> 한다. 나머지는 서비스가 조립하고, 조회 실패는 전역 핸들러가
 * 503 + {@code retryable}로 낸다(001 R-06 — 에러 출구는 하나).
 */
@RestController
public class SearchController {

    /**
     * 페이지 상한. 토픽이 3개월 누적 수천 건이고 페이지가 20건이니 실제로는 백 페이지도 안 된다.
     * 상한을 두는 이유는 사용자를 막으려는 것이 아니라 {@code page * PAGE_SIZE}의 오버플로를
     * 막는 것이다 — 없으면 큰 값이 음수 OFFSET이 되어 500이 난다.
     */
    static final int MAX_PAGE = 10_000;

    private final SearchService searchService;

    public SearchController(SearchService searchService) {
        this.searchService = searchService;
    }

    /**
     * @param q 2자 이상. 공백만은 거부(FR-001). 계약의 {@code minLength: 2}와 같은 기준이며
     *     <b>공백을 포함한 길이</b>로 잰다 — 단어 하나가 1자인 것은 막지 않는다
     *     ({@code contracts/search-matching.md} §1, `칩 수출 통제` 시나리오)
     * @param page 0부터. 페이지 크기 20 고정(FR-010)
     * @param period 기간 필터(FR-005). 기본 {@code all}
     * @param country 국가 필터(FR-005). 없으면 전체
     * @param industry 업종 필터(FR-005). 없으면 전체
     * @param companyId 002에서 진입한 <b>종목 스코프</b>(FR-014). 검색어가 종목 별칭이라 붙는
     *     바로가기(FR-016)와 <b>다른 것이다</b> — 이건 좁히고 그건 넓힌다({@link SearchFilters})
     * @param date 그 하루로 좁힌다(FR-007 막대 클릭). <b>{@code period}보다 우선</b>. 날짜 형식이
     *     아니면 전역 핸들러가 {@code VALIDATION}으로 낸다
     * @param asOf 기준 시점(FR-017 · 009 FR-053). 과거 모의투자 세션에서 키워드 칩을 눌러 들어올 때
     *     그 주차의 종료일이 실린다. <b>우선순위를 겨루는 셋째 축이 아니다</b> — {@code period}와
     *     {@code date}가 기준으로 삼는 날짜를 바꾸고, 같은 값이 상한으로도 걸린다
     *     ({@link SearchFilters}). 없으면 오늘 기준이라 지금 동작이 그대로다
     */
    @GetMapping("/api/search")
    public SearchResponse search(@RequestParam String q,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(required = false) String period,
            @RequestParam(required = false) String country,
            @RequestParam(required = false) String industry,
            @RequestParam(required = false) Long companyId,
            @RequestParam(required = false) LocalDate date,
            @RequestParam(required = false) LocalDate asOf) {
        if (KeywordMatcher.normalize(q).isEmpty()) {
            throw new CustomError(ErrorCode.VALIDATION, "2자 이상 입력하세요",
                    Map.of("q", "%d~%d자, 공백만은 불가"
                            .formatted(KeywordMatcher.MIN_QUERY_LENGTH, KeywordMatcher.MAX_QUERY_LENGTH)));
        }
        // 상한이 없으면 큰 page가 `page * PAGE_SIZE`에서 int 오버플로로 음수가 되고,
        // postgres가 음수 OFFSET을 거부해 500이 된다. 3개월 누적으로는 닿을 수 없는 깊이다.
        if (page < 0 || page > MAX_PAGE) {
            throw new CustomError(ErrorCode.VALIDATION, "잘못된 페이지입니다",
                    Map.of("page", "0~" + MAX_PAGE));
        }
        // 존을 고정한다 — UTC 컨테이너에서 `LocalDate.now()`는 KST 00~09시에 하루가 밀려
        // `1주` 창이 매일 두 번 흔들린다. 002 ScreenerService가 이미 같은 이유로 이렇게 한다.
        //
        // `asOf`는 그 오늘을 대신하는 것이지 여기서 해소하지 않는다. 미래인지 판정하려면
        // 오늘이 필요하고, 그 판정과 창 계산이 갈리면 둘이 다른 날짜를 보게 된다.
        SearchFilters filters = SearchFilters.of(period, country, industry, companyId, date, asOf,
                LocalDate.now(FxStaleRule.KST));
        return searchService.search(q, page, filters);
    }
}
