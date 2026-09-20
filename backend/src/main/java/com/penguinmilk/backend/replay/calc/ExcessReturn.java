package com.penguinmilk.backend.replay.calc;

import java.math.BigDecimal;
import java.math.RoundingMode;
import org.springframework.lang.Nullable;

/**
 * 초과수익률 = 내 수익률 − 벤치마크 수익률(009 FR-043 · S73).
 *
 * <p>벤치마크가 없으면 {@code null}이다. 0으로 두면 "지수와 같았다"로 읽히는데 그건 사실이 아니라
 * 자료 결손이다(헌법 II — 모르는 값에 0을 쓰지 않는다).
 */
public final class ExcessReturn {

    private static final int PCT_SCALE = 2;

    private ExcessReturn() {
    }

    @Nullable
    public static BigDecimal of(BigDecimal returnPct, @Nullable BigDecimal benchmarkPct) {
        if (benchmarkPct == null) {
            return null;
        }
        return returnPct.subtract(benchmarkPct).setScale(PCT_SCALE, RoundingMode.HALF_UP);
    }
}
