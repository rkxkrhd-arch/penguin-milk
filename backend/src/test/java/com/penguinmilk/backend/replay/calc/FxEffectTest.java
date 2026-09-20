package com.penguinmilk.backend.replay.calc;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 009 S75 — 환율 효과 = Σ 수량 × 종가 × (구간 끝 환율 − 평균 체결 환율). 반올림은 합산 뒤 한 번. */
class FxEffectTest {

    @Test
    @DisplayName("10주 × $200 × (1,300 − 1,250) = 100,000원")
    void singleLeg() {
        long krw = FxEffect.krw(List.of(new FxEffect.Leg(10, new BigDecimal("200.0000"), new BigDecimal("1250.0000"))),
                new BigDecimal("1300.0000"));

        assertThat(krw).isEqualTo(100_000L);
    }

    @Test
    @DisplayName("환율이 내리면 음수 — 방향이 보존된다")
    void negativeWhenFxFalls() {
        long krw = FxEffect.krw(List.of(new FxEffect.Leg(10, new BigDecimal("200"), new BigDecimal("1300"))),
                new BigDecimal("1250"));

        assertThat(krw).isEqualTo(-100_000L);
    }

    @Test
    @DisplayName("합산 뒤 한 번만 반올림 — 종목마다 .5가 생겨도 합이 1원 밀리지 않는다")
    void roundsOnceAfterSummation() {
        // 각 다리는 0.5원씩: 1 × 1 × 0.5. 셋이면 1.5 → 2(HALF_UP). 다리마다 반올림하면 1+1+1 = 3이 된다.
        BigDecimal half = new BigDecimal("0.5");
        List<FxEffect.Leg> legs = List.of(
                new FxEffect.Leg(1, BigDecimal.ONE, BigDecimal.ZERO),
                new FxEffect.Leg(1, BigDecimal.ONE, BigDecimal.ZERO),
                new FxEffect.Leg(1, BigDecimal.ONE, BigDecimal.ZERO));

        assertThat(FxEffect.krw(legs, half)).isEqualTo(2L);
    }

    @Test
    @DisplayName("보유가 없으면 0")
    void zeroWithoutLegs() {
        assertThat(FxEffect.krw(List.of(), new BigDecimal("1300"))).isZero();
    }
}
