package com.penguinmilk.backend.fx;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

/** 공유 계약 ② getUsdKrwRate() 결과 — 모든 원화 환산 지점이 이 값 하나를 본다(헌법 III). */
public record FxQuote(BigDecimal rate, OffsetDateTime asOf, boolean stale) {
}
