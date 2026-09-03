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

    @GetMapping("/api/quotes/{companyId}")
    public QuoteService.Quote quote(@PathVariable long companyId) {
        return quoteService.getQuote(companyId);
    }
}
