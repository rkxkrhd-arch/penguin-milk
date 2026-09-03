package com.penguinmilk.backend.wallet;

/**
 * 종목·방향별 체결금액 합 — 성적표의 종목별 기여도 입력(004 FR-022).
 *
 * <p>기여도를 <b>현금흐름 기준</b>으로 계산하기 때문에 이 집계로 충분하다:
 * {@code (Σ매도 − Σ매수 + 현재 평가액) ÷ 시드}. 매도 시점의 원가를 따로 저장할 필요가 없다 —
 * {@code position.avg_price_local}은 매수마다 덮어써지므로 애초에 과거를 알 수 없고,
 * 저장하지 않는 값을 만들지도 않는다(헌법 V).
 *
 * @param side 체결 방향 {@code buy} | {@code sell}
 */
public record TradedAmount(Long companyId, String side, Long amountKrw) {
}
