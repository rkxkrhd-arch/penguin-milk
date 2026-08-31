package com.penguinmilk.backend.order.dto;

import com.penguinmilk.backend.fx.FxQuote;
import com.penguinmilk.backend.quote.QuoteService;

/**
 * {@code GET /api/companies/{companyId}/order-panel} — openapi {@code OrderPanel}.
 * 비로그인은 {@code market}(+ {@code quote}·{@code fx})만, 나머지는 {@code null}(FR-001·003·004).
 *
 * @param maxBuyQty {@code floor(가용현금 / (현재가 × (1 + 위탁수수료율) × 환율))} (R-05). 0이면 "잔고가 부족합니다"
 */
public record OrderPanelResponse(
        MarketState market,
        QuoteService.Quote quote,
        FxQuote fx,
        Long cashKrw,
        Integer holdingQty,
        Integer maxBuyQty) {
}
