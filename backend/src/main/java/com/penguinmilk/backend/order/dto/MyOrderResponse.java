package com.penguinmilk.backend.order.dto;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

/**
 * {@code GET /api/users/me/orders} 항목 — openapi {@code MyOrder} (성적표). 본인만(헌법 VII).
 * {@code t1}은 004가 채운다 — 003은 {@code status: "pending"}, 나머지 {@code null}.
 */
public record MyOrderResponse(
        long orderId,
        OffsetDateTime executedAt,
        CompanyRef company,
        String side,
        int qty,
        BigDecimal priceLocal,
        BigDecimal fxRate,
        long amountKrw,
        long feeKrw,
        long taxKrw,
        Saw saw,
        T1 t1) {

    /** openapi {@code MyOrder.t1} — T+1 채점(004 FR-019). */
    public record T1(String status, BigDecimal closeLocal, BigDecimal returnPct) {

        public static T1 pending() {
            return new T1("pending", null, null);
        }
    }
}
