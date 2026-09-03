package com.penguinmilk.backend.order.dto;

/**
 * 확인·결과 다이얼로그의 비용 한 줄(SC-011, contracts/README.md §②). {@code label}은 요율 표기를 포함해
 * 화면에 그대로 — 예: {@code "위탁수수료 0.015%"}. 라벨 문자열은 {@code TradingCostRates} 값에서 조립한다.
 * key: {@code commission} | {@code transferTax} | {@code secFee}.
 */
public record FeeLine(String key, String label, long amountKrw) {
}
