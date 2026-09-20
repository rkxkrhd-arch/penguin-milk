package com.penguinmilk.backend.order.dto;

import com.penguinmilk.backend.fx.FxQuote;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;

/**
 * {@code POST /api/orders} — openapi {@code OrderResult} (allOf {@code Costs}). 실제 체결값.
 * 신규 체결은 {@code 201}, 같은 {@code clientOrderId} 재도착은 {@code 200}(research.md R-02).
 *
 * @param fx    실제 체결 환율(주문에 저장된 값). 국내 {@code null}
 * @param cutIn 체결 직후 판정(①②④⑧) 중 우선순위 최상 1개, 또는 {@code null}(FR-016·018). 이미지 없어도 매매 정상
 *
 * <p>통화 필드가 따로 없다 — 계약 {@code OrderResult}(allOf {@code Costs})에 없고 화면은 {@code company.currency}를
 * 읽는다({@code OrderPreviewResponse}와 같은 사유).
 */
public record OrderResultResponse(
        long orderId,
        OffsetDateTime executedAt,
        CompanyRef company,
        String side,
        int qty,
        BigDecimal priceLocal,
        long amountKrw,
        List<FeeLine> fees,
        long feeKrw,
        long taxKrw,
        long settleKrw,
        long cashAfterKrw,
        FxQuote fx,
        int qtyBefore,
        int qtyAfter,
        Saw saw,
        CutIn cutIn) {

    /** openapi {@code OrderResult.cutIn} — {@code {key}} 또는 {@code null}. */
    public record CutIn(String key) {
    }
}
