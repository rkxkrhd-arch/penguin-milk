package com.penguinmilk.backend.replay.dto;

import java.math.BigDecimal;
import org.springframework.lang.Nullable;

/**
 * 계약 {@code ReplayMetricValues} — 지표 7종(009 FR-033 ③ · FR-038). 결손은 {@code null}, 0 금지(007 FR-021).
 *
 * @param ocfSign {@code -1} 또는 {@code 1}. 부호 지표
 */
public record ReplayMetricValues(@Nullable BigDecimal per, @Nullable BigDecimal pbr, @Nullable BigDecimal revenueYoy,
        @Nullable BigDecimal opYoy, @Nullable BigDecimal opMargin, @Nullable BigDecimal debtRatio,
        @Nullable Integer ocfSign) {
}
