package com.penguinmilk.backend.order.dto;

import com.penguinmilk.backend.fx.FxQuote;
import com.penguinmilk.backend.quote.QuoteService;

/**
 * {@code GET /api/companies/{companyId}/order-panel} — openapi {@code OrderPanel}.
 * 비로그인은 {@code market}(+ {@code quote}·{@code fx})만, 나머지는 {@code null}(FR-001·003·004).
 *
 * @param maxBuyQty  {@code floor(가용현금 / (현재가 × (1 + 위탁수수료율) × 환율))} (R-05). 0이면 "잔고가 부족합니다"
 * @param priceBasis {@code quote}가 현재가인가 종가인가 — {@code live} | {@code close} (FR-004).
 *                   {@code market.open}과 같은 판정에서 나오지만 뜻이 다르다 — 그쪽은 "지금 장이
 *                   열렸나"이고 이쪽은 "이 값으로 체결된다"이다. 화면이 개폐에서 체결 기준을
 *                   <b>다시 유도하지 않게</b> 따로 내린다
 */
public record OrderPanelResponse(
        MarketState market,
        QuoteService.Quote quote,
        FxQuote fx,
        Long cashKrw,
        Integer holdingQty,
        Integer maxBuyQty,
        String priceBasis) {
}
