package com.penguinmilk.backend.order;

import java.math.BigDecimal;
import java.math.RoundingMode;

/**
 * 최대 매수 수량(FR-001, research.md R-05, SC-007). <b>위탁수수료를 포함</b>해야 체결 후 현금이
 * 음수가 되지 않는다.
 *
 * <pre>maxBuyQty = floor(가용현금 / (현재가_local × (1 + 위탁수수료율) × 환율))</pre>
 *
 * 국내는 환율 {@code 1}. 1주 + 수수료도 안 되면 {@code 0} → 주문 패널 버튼 비활성("잔고가 부족합니다").
 */
public final class MaxQuantity {

    public static int forBuy(long cashKrw, BigDecimal priceLocal, BigDecimal commissionRate, BigDecimal fxRate) {
        BigDecimal unitCost = priceLocal
                .multiply(BigDecimal.ONE.add(commissionRate))
                .multiply(fxRate);
        if (unitCost.signum() <= 0 || cashKrw <= 0) {
            return 0;
        }
        return BigDecimal.valueOf(cashKrw)
                .divide(unitCost, 0, RoundingMode.FLOOR)
                .intValueExact();
    }

    private MaxQuantity() {
    }
}
