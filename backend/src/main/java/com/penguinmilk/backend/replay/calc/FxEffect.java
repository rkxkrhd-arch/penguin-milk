package com.penguinmilk.backend.replay.calc;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.List;

/**
 * 환율 효과 = Σ 수량 × 종가 × (구간 끝 환율 − 평균 체결 환율)(009 FR-045 정정 · S75).
 *
 * <p>1차 총 평가자산 함수의 손익 분해와 같은 식이지만, 그 함수는 현재 환율을 안에서 읽으므로 세션이
 * 부를 수 없다(FR-037). 그래서 <b>환율을 인자로 받는 순수 함수</b>로 따로 둔다 — 산식은 같고 값이
 * 어디서 오는지만 다르다.
 *
 * <p><b>합산 뒤 한 번만 원 단위로 내린다</b>(Money 규약). 종목마다 반올림하면 합이 1원씩 밀린다.
 */
public final class FxEffect {

    private FxEffect() {
    }

    /**
     * 보유 한 줄. 국내 종목은 없다 — 세션은 미국 종목만 거래한다(FR-022).
     *
     * @param qty        보유 수량
     * @param closeLocal 구간 끝 종가(USD)
     * @param avgFxRate  포지션 평균 체결 환율
     */
    public record Leg(int qty, BigDecimal closeLocal, BigDecimal avgFxRate) {
    }

    public static long krw(List<Leg> legs, BigDecimal endFxRate) {
        BigDecimal sum = BigDecimal.ZERO;
        for (Leg leg : legs) {
            sum = sum.add(leg.closeLocal()
                    .multiply(BigDecimal.valueOf(leg.qty()))
                    .multiply(endFxRate.subtract(leg.avgFxRate())));
        }
        return sum.setScale(0, RoundingMode.HALF_UP).longValueExact();
    }
}
