package com.penguinmilk.backend.replay.calc;

import java.math.BigDecimal;
import java.math.RoundingMode;
import org.springframework.lang.Nullable;

/**
 * 벤치마크 — 같은 기간 S&P500 매수 후 보유(009 FR-044 · S71).
 *
 * <p>구간 <b>양끝 종가의 비율</b>이다: {@code (끝 ÷ 시작 − 1) × 100}. {@code change_pct}를 누적하지 않는다 —
 * 일별 등락률을 곱해 가면 반올림이 쌓이고, 하루라도 빠지면 그 날 등락이 사라진 채 값이 나온다.
 * 양끝만 보면 중간 구멍은 결과에 영향이 없고, 양끝이 없으면 값이 없다. <b>보간하지 않는다</b> —
 * 지수에 구멍이 있으면 {@code null}과 사유다.
 */
public final class Benchmark {

    private static final int PCT_SCALE = 2;
    private static final BigDecimal HUNDRED = BigDecimal.valueOf(100);

    /** 나눗셈 중간 정밀도. 마지막에 한 번만 2자리로 자른다. */
    private static final int DIVIDE_SCALE = 10;

    private Benchmark() {
    }

    /**
     * @param spxReturnPct      구간 양끝 종가의 비율 − 1(%). 없으면 {@code null}
     * @param cashReturnPct     전액 현금 — 항상 0
     * @param unavailableReason 값이 없는 사유. 값이 있으면 {@code null}
     */
    public record Result(@Nullable BigDecimal spxReturnPct, BigDecimal cashReturnPct,
            @Nullable String unavailableReason) {

        public boolean available() {
            return spxReturnPct != null;
        }
    }

    public static Result of(@Nullable BigDecimal startClose, @Nullable BigDecimal endClose) {
        if (startClose == null || endClose == null) {
            return unavailable("S&P500 지수 자료가 구간 양끝에 없습니다");
        }
        if (startClose.signum() <= 0) {
            return unavailable("S&P500 시작 종가가 0 이하입니다");
        }
        BigDecimal pct = endClose.divide(startClose, DIVIDE_SCALE, RoundingMode.HALF_UP)
                .subtract(BigDecimal.ONE)
                .multiply(HUNDRED)
                .setScale(PCT_SCALE, RoundingMode.HALF_UP);
        return new Result(pct, zero(), null);
    }

    public static Result unavailable(String reason) {
        return new Result(null, zero(), reason);
    }

    private static BigDecimal zero() {
        return BigDecimal.ZERO.setScale(PCT_SCALE);
    }
}
