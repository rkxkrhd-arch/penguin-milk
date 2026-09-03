package com.penguinmilk.backend.order;

import com.penguinmilk.backend.common.config.TradingCostRates;
import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import java.math.BigDecimal;
import java.math.RoundingMode;

/**
 * 매매 비용 정산(FR-025, research.md R-04, data-model.md §3). 전부 {@link BigDecimal},
 * <b>원화 체결금액에 요율 적용</b>(달러로 계산 후 환산하지 않는다 — 헌법 III), 항목별
 * {@code setScale(0, HALF_UP)} 원 단위. 최소 수수료·우대 구간 없음.
 *
 * <p>요율은 {@link TradingCostRates} 하나만 읽는다(FR-027, T069 정적 검사).
 *
 * <table>
 *   <caption>data-model.md §3</caption>
 *   <tr><th>값</th><th>식</th></tr>
 *   <tr><td>{@code amountKrw}</td><td>국내 {@code price×qty} / 미국 {@code price×qty×fx} → HALF_UP</td></tr>
 *   <tr><td>{@code feeKrw}</td><td>{@code amountKrw × 위탁수수료율} → HALF_UP (매수·매도)</td></tr>
 *   <tr><td>{@code taxKrw}</td><td>매도만 — 국내 {@code amountKrw × 증권거래세} / 미국 {@code amountKrw × SEC} → HALF_UP</td></tr>
 *   <tr><td>{@code settleKrw}</td><td>매수 {@code amount+fee}(총 출금액) / 매도 {@code amount−fee−tax}(총 입금액)</td></tr>
 * </table>
 */
public final class TradingCost {

    /** 정산 결과 — 전부 원 단위 정수. */
    public record Result(long amountKrw, long feeKrw, long taxKrw, long settleKrw) {
    }

    /**
     * @param side     {@code "buy"} | {@code "sell"}
     * @param currency {@code "KRW"} | {@code "USD"}
     * @param priceLocal 체결가(종목 통화)
     * @param qty      수량(정수, 하한 1)
     * @param fxRate   미국 = 확정 시점 환율, 국내 = {@link BigDecimal#ONE}
     */
    public static Result of(String side, String currency, BigDecimal priceLocal, int qty, BigDecimal fxRate) {
        boolean us = "USD".equals(currency);
        boolean sell = "sell".equals(side);

        BigDecimal amount = priceLocal.multiply(BigDecimal.valueOf(qty));
        if (us) {
            amount = amount.multiply(fxRate);
        }
        long amountKrw = amount.setScale(0, RoundingMode.HALF_UP).longValueExact();
        BigDecimal amountKrwBd = BigDecimal.valueOf(amountKrw);

        BigDecimal commissionRate = us ? TradingCostRates.US_COMMISSION : TradingCostRates.KR_COMMISSION;
        long feeKrw = amountKrwBd.multiply(commissionRate).setScale(0, RoundingMode.HALF_UP).longValueExact();

        long taxKrw = 0L;
        if (sell) {
            BigDecimal taxRate = us ? TradingCostRates.US_SEC_FEE : TradingCostRates.KR_TRANSFER_TAX;
            taxKrw = amountKrwBd.multiply(taxRate).setScale(0, RoundingMode.HALF_UP).longValueExact();
        }

        long settleKrw = sell ? amountKrw - feeKrw - taxKrw : amountKrw + feeKrw;
        if (sell && settleKrw <= 0) {
            // 체결금액이 비용 합보다 작다 — 저가주 소량 매도 또는 현재가 결측(0). 체결하지 않는다.
            throw new CustomError(ErrorCode.VALIDATION, "매도 금액이 비용보다 작아 체결할 수 없습니다");
        }
        return new Result(amountKrw, feeKrw, taxKrw, settleKrw);
    }

    private TradingCost() {
    }
}
