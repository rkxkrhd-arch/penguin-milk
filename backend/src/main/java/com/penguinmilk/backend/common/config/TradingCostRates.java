package com.penguinmilk.backend.common.config;

import java.math.BigDecimal;

/**
 * 매매 비용 요율 — 값의 진실은 Cushion {@code spec/plan.md §14} 확정 상수(헌법 추가 제약, FR-027).
 * 이 클래스가 코드 안 유일한 정의 지점이다. §14 밖의 요율 리터럴은 두지 않는다(T069 정적 검사).
 *
 * <p>2026-08 기준 근사치 — 3주차에 팀이 실제 값을 확정한다(`spec/plan.md §14` 경고 3).
 * 특히 미국 SEC 수수료율은 매년, 미국 위탁수수료는 증권사·우대에 따라 크게 바뀐다.
 *
 * <p>계산 규약: 원화 체결금액 × 요율 → 항목별 {@code setScale(0, HALF_UP)} 원 단위.
 * 최소 수수료·우대 구간 없음. 달러로 계산해 환산하지 않는다(헌법 III, research.md R-04).
 */
public final class TradingCostRates {

    /** 국내 위탁수수료 0.015% — 매수·매도. */
    public static final BigDecimal KR_COMMISSION = new BigDecimal("0.00015");

    /** 국내 증권거래세 0.15% — 매도만. */
    public static final BigDecimal KR_TRANSFER_TAX = new BigDecimal("0.0015");

    /** 미국 위탁수수료 0.1% — 매수·매도. */
    public static final BigDecimal US_COMMISSION = new BigDecimal("0.001");

    /** 미국 SEC 수수료 0.00278% — 매도만. */
    public static final BigDecimal US_SEC_FEE = new BigDecimal("0.0000278");

    /** 해외주식 양도소득세 22% — 매도, 표시 전용(FR-026). 잔고에 반영하지 않는다. */
    public static final BigDecimal US_CAPITAL_GAINS_TAX = new BigDecimal("0.22");

    private TradingCostRates() {
    }
}
