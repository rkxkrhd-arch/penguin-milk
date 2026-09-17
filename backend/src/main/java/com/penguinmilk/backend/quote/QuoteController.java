package com.penguinmilk.backend.quote;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

/** 공유 계약 ③ — GET /api/quotes/{companyId}. 404 NOT_FOUND(종목 없음) · 503 QUOTE_UNAVAILABLE. */
@RestController
public class QuoteController {

    private final QuoteService quoteService;

    public QuoteController(QuoteService quoteService) {
        this.quoteService = quoteService;
    }

    /**
     * <b>{@code d+}가 붙어 있어야 한다.</b> 011의 시세 통로가 {@code /api/quotes/stream}인데,
     * 패턴을 열어 두면 그 경로가 <b>여기에 먼저 잡힌다.</b>
     *
     * <p>스프링의 REST 매핑은 order 0이고 웹소켓 매핑은 order 1이다. 낮은 쪽이 먼저이므로
     * {@code companyId="stream"}으로 잡혀 변환에 실패하고 400이 나간다 — <b>웹소켓 핸들러에는
     * 영영 닿지 못한다.</b> 배포된 서버를 찔러 보고 찾았다(`S15P21E103-271`). 핸들러를 직접
     * 부르는 단위 테스트는 매핑 계층을 건너뛰므로 이것을 잡지 못한다.
     *
     * <p>덤으로 숫자가 아닌 값이 404가 된다. 400보다 맞다 — 그런 종목은 없는 것이다.
     */
    @GetMapping("/api/quotes/{companyId:\\d+}")
    public QuoteService.Quote quote(@PathVariable long companyId) {
        return quoteService.getQuote(companyId);
    }
}
