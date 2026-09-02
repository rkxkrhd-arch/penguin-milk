package com.penguinmilk.backend.scoring;

import java.math.BigDecimal;
import java.math.RoundingMode;
import org.springframework.lang.Nullable;

/**
 * 확인율 — Σ(주문별 확인 항목 수) ÷ (주문 수 × 4) (FR-021, SC-05).
 *
 * <p>랭킹 행·포트폴리오·성적표 세 곳이 이 값을 보여 주고, 랭킹은 동점을 가르는 데도 쓴다.
 * 세 곳이 각자 계산하면 같은 사용자에게 다른 확인율이 보인다 — 그래서 산식은 이 함수 하나다.
 *
 * <p><b>저장하지 않는다.</b> 원천은 {@code orders.saw_news/saw_chart/saw_volume/saw_fin}
 * 4컬럼이고 집계는 SQL이 한다(헌법 V — 확인율을 위한 새 테이블·컬럼·캐시 금지).
 * 스냅샷의 {@code check_rate}는 그 시각의 사본이지 읽기 원천이 아니다.
 *
 * <p><b>주문 0건은 0%가 아니라 값이 없는 것이다.</b> 아무것도 확인하지 않고 세 번 산 사람(0%)과
 * 아직 사지 않은 사람(`—`)은 다르게 보여야 한다. 그래서 {@code null}을 돌려준다.
 */
public final class CheckRate {

    /** 주문 하나에 달리는 확인 항목 수 — 뉴스·차트·거래량·재무. */
    private static final int ITEMS_PER_ORDER = 4;

    /** {@code check_rate NUMERIC(5,4)}에 그대로 들어가는 소수 자리. */
    private static final int RATE_SCALE = 4;

    /** 계약 {@code checkRatePct}의 소수 자리. */
    private static final int PCT_SCALE = 2;

    private CheckRate() {
    }

    /**
     * 확인율(소수). 주문이 없으면 {@code null}.
     *
     * @param sawSum     그 사용자 전 주문의 {@code saw_*} 참 개수 합
     * @param orderCount 그 사용자 주문 수. 전 기간 누적이며 기간 필터는 없다(spec Assumptions)
     */
    @Nullable
    public static BigDecimal of(long sawSum, long orderCount) {
        if (orderCount <= 0) {
            return null;
        }
        return BigDecimal.valueOf(sawSum)
                .divide(BigDecimal.valueOf(orderCount * ITEMS_PER_ORDER), RATE_SCALE, RoundingMode.HALF_UP);
    }

    /** 소수 → 계약의 % 단위. {@code null}은 그대로 흘린다(화면 `—`). */
    @Nullable
    public static BigDecimal toPct(@Nullable BigDecimal rate) {
        if (rate == null) {
            return null;
        }
        return rate.multiply(BigDecimal.valueOf(100)).setScale(PCT_SCALE, RoundingMode.HALF_UP);
    }
}
