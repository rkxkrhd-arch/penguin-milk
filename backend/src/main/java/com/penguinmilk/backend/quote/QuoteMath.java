package com.penguinmilk.backend.quote;

import java.math.BigDecimal;
import java.math.RoundingMode;

/**
 * 현재가에서 파생되는 값을 만드는 곳 — <b>경로마다 다시 쓰지 않는다.</b>
 *
 * <p>같은 종목의 현재가가 두 경로로 화면에 닿는다. {@code GET /api/quotes/{id}}가 한쪽이고
 * 011의 시세 통로가 다른 쪽이다. 등락률을 각자 계산하면 <b>반올림 자리나 방식이 한쪽만 바뀌는
 * 날</b> 같은 값에 다른 등락률이 붙는다. 화면은 두 경로를 구분하지 않으므로 그 순간 숫자가
 * 깜빡이는 것으로 보인다.
 *
 * <p>돈 자체는 아니지만 헌법 III·NF-01이 환율과 평가액에 거는 것과 같은 성질이다. 값을 만드는
 * 자리를 하나로 좁혀 둔다.
 */
public final class QuoteMath {

    private QuoteMath() {
    }

    /**
     * 전일 종가 대비 등락률(%).
     *
     * <p><b>소수 둘째 자리에서 반올림한다.</b> 화면이 그대로 그리는 값이라 자릿수가 계약이다.
     *
     * <p>전일 종가가 0이면 0을 돌려준다. 나눌 수 없는 값이고, 예외로 끊으면 시세 한 건 때문에
     * 통로 전체가 멈춘다. 상장 첫날처럼 기준가가 없는 경우가 실제로 있다.
     */
    public static BigDecimal changePct(BigDecimal price, BigDecimal prevClose) {
        if (prevClose == null || prevClose.signum() == 0) {
            return BigDecimal.ZERO;
        }
        return price.subtract(prevClose)
                .multiply(BigDecimal.valueOf(100))
                .divide(prevClose, 2, RoundingMode.HALF_UP);
    }

    /**
     * 이 시장의 시세가 몇 분 늦는가 (001 FR-016의 "15분 지연" 배지).
     *
     * <p>미국은 무료 시세가 15분 지연이다. 그 사실은 <b>종목의 성질이지 시세 한 건의 성질이
     * 아니다</b> — 그래서 값이 아니라 시장으로 정한다.
     */
    public static int delayedMinutes(String market) {
        return "US".equals(market) ? 15 : 0;
    }
}
