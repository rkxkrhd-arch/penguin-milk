package com.penguinmilk.backend.order;

import com.penguinmilk.backend.common.config.MarketInfoText;
import com.penguinmilk.backend.common.config.TradingCostRates;
import com.penguinmilk.backend.order.dto.CapitalGainsView;
import java.math.BigDecimal;
import java.math.RoundingMode;

/**
 * 해외주식 양도소득세 — 미국 매도 확인 다이얼로그 <b>표시 전용</b>(FR-026, research.md R-09, T060).
 * 잔고·평단·평균 체결 환율·손익·총 평가자산 어디에도 반영하지 않는다 — 화면에만 뜬다.
 *
 * <ul>
 *   <li>양도차익 {@code gainKrw = settleKrw(총 입금액) − 매입원가}, 매입원가 =
 *       {@code avgPriceLocal × qty × avgFxRate} → {@code HALF_UP} 원 단위(data-model.md §4)</li>
 *   <li>세액 {@code taxKrw = gainKrw × 22%} → {@code HALF_UP}. {@code gainKrw ≤ 0}이면 {@code null}
 *       → 화면 "해당 없음 (손실 매도)"</li>
 * </ul>
 *
 * 세율은 {@link TradingCostRates#US_CAPITAL_GAINS_TAX}, 안내 3줄은
 * {@link MarketInfoText#US_SELL_CAPITAL_GAINS} 하나만 읽는다(FR-027, T069 정적 검사).
 */
public final class CapitalGains {

    /**
     * @param settleKrw     매도 총 입금액(체결금액 − 위탁수수료 − SEC 수수료)
     * @param qty           매도 수량
     * @param avgPriceLocal 포지션 평단(USD) — 매도로 변하지 않는다(R-08)
     * @param avgFxRate     포지션 평균 체결 환율
     */
    public static CapitalGainsView of(long settleKrw, int qty, BigDecimal avgPriceLocal, BigDecimal avgFxRate) {
        long costKrw = avgPriceLocal.multiply(BigDecimal.valueOf(qty)).multiply(avgFxRate)
                .setScale(0, RoundingMode.HALF_UP)
                .longValueExact();
        long gainKrw = settleKrw - costKrw;

        Long taxKrw = null;
        if (gainKrw > 0) {
            taxKrw = BigDecimal.valueOf(gainKrw)
                    .multiply(TradingCostRates.US_CAPITAL_GAINS_TAX)
                    .setScale(0, RoundingMode.HALF_UP)
                    .longValueExact();
        }
        return new CapitalGainsView(gainKrw, taxKrw, MarketInfoText.US_SELL_CAPITAL_GAINS);
    }

    private CapitalGains() {
    }
}
