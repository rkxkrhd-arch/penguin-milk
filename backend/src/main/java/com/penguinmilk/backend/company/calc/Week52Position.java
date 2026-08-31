package com.penguinmilk.backend.company.calc;

import java.math.BigDecimal;
import java.math.MathContext;
import java.math.RoundingMode;
import java.util.Objects;

/**
 * 52주 위치 — 002 FR-012 (ST-18), {@code specs/002-stock-page/data-model.md §2-3}.
 *
 * <p>헤더에 {@code 52주 최고 대비 -8.2%}를 작게 붙인다. 1급 정보(현재가·차트) 옆의 2급이다.
 *
 * <p><b>종가 기준이다.</b> {@code daily_price}에 장중 고가·저가가 없다(001 스키마).
 *
 * <p><b>거래일이 {@value #MIN_TRADING_DAYS}일 미만이면 표시하지 않는다.</b> spec.md Edge Case가
 * "52주 데이터가 없음(신규 상장)"이면 표시하지 말라고 하는데 "없음"의 기준을 정하지 않았다.
 * 하루치로 낸 "52주 최고 대비 0.0%"는 숫자는 맞지만 뜻이 없으므로, 한 달치(약 20거래일)를
 * 최소로 잡았다. 002 오너 판단이며 바꾸려면 이 상수 하나다.
 *
 * <p>DB·스프링에 의존하지 않는 순수 함수다(헌법 IX).
 */
public final class Week52Position {

    /** 표시 최소 거래일 — 약 한 달. 이보다 적으면 "52주 최고 대비"가 뜻을 갖지 못한다. */
    public static final int MIN_TRADING_DAYS = 20;

    /**
     * @param high 구간 최고 종가
     * @param low 구간 최저 종가
     * @param fromHighPct 최고 대비 현재가 위치(%). 최고보다 낮으면 음수, 신고가면 양수
     */
    public record Result(BigDecimal high, BigDecimal low, double fromHighPct) {
    }

    private Week52Position() {
    }

    /**
     * @param high 52주 구간 최고 종가. 구간에 거래일이 없으면 {@code null}
     * @param low 52주 구간 최저 종가
     * @param tradingDays 구간 거래일 수
     * @param current 현재가(종목 통화). 오늘 시세라 구간 집계에 아직 없을 수 있다
     * @return 거래일이 {@value #MIN_TRADING_DAYS} 미만이거나 최고가 0 이하면 {@code null} —
     *     화면은 52주 위치를 표시하지 않는다
     */
    public static Result of(BigDecimal high, BigDecimal low, long tradingDays, BigDecimal current) {
        Objects.requireNonNull(current, "current");

        if (high == null || low == null || tradingDays < MIN_TRADING_DAYS) {
            return null;
        }
        // 0으로 나누지 않는다. 최고가 0이면 "최고 대비 몇 %"가 성립하지 않는다.
        if (high.signum() <= 0) {
            return null;
        }

        double pct = current.subtract(high)
                .divide(high, MathContext.DECIMAL64)
                .multiply(BigDecimal.valueOf(100))
                .setScale(4, RoundingMode.HALF_UP)
                .doubleValue();

        return new Result(high, low, pct);
    }
}
