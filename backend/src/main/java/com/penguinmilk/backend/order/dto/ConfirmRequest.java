package com.penguinmilk.backend.order.dto;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import java.util.UUID;

/**
 * {@code POST /api/orders} 요청 바디 — openapi {@code OrderConfirm}(allOf {@code OrderRequestBase}).
 * {@code clientOrderId}는 {@code /preview}가 발급한 값(FR-008). {@code saw}는 확정 시점 확인 정보 4항목(FR-007).
 */
public record ConfirmRequest(
        @NotNull Long companyId,
        @NotNull @Pattern(regexp = "buy|sell") String side,
        @NotNull @Min(1) Integer qty,
        @NotNull UUID clientOrderId,
        @NotNull Saw saw) {
}
