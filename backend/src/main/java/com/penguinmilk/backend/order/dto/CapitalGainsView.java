package com.penguinmilk.backend.order.dto;

import java.util.List;

/**
 * openapi {@code OrderPreview.capitalGains} — 미국 매도만. <b>표시 전용</b>(FR-026):
 * 잔고·평단·평균 체결 환율·손익·총 평가자산 어디에도 반영하지 않는다.
 *
 * @param gainKrw 양도차익 = 총 입금액 − (평단 × 수량 × 평균 체결 환율)
 * @param taxKrw  양도차익 × 22%(HALF_UP). 양도차익 ≤ 0이면 {@code null} → 화면 "해당 없음 (손실 매도)"
 * @param notes   안내 3줄({@code MarketInfoText.US_SELL_CAPITAL_GAINS})
 */
public record CapitalGainsView(long gainKrw, Long taxKrw, List<String> notes) {
}
