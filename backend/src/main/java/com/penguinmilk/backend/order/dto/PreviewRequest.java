package com.penguinmilk.backend.order.dto;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;

/**
 * {@code POST /api/orders/preview} 요청 바디 — openapi {@code OrderRequestBase}.
 * {@code qty}는 정수만(소수점은 Jackson 바인딩 실패 → {@code 400 VALIDATION}, spec Edge Case).
 */
public record PreviewRequest(
        @NotNull Long companyId,
        @NotNull @Pattern(regexp = "buy|sell") String side,
        @NotNull @Min(1) Integer qty) {
}
