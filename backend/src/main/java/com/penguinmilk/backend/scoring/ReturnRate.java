package com.penguinmilk.backend.scoring;

import com.penguinmilk.backend.common.config.Constants;
import java.math.BigDecimal;
import java.math.RoundingMode;

/**
 * 수익률 = (총 평가자산 − 시드) ÷ 시드, % (FR-004·014·022).
 *
 * <p>모든 계정이 같은 시드에서 출발하므로 이 값이 곧 성적이다(`spec/plan.md §8-1`).
 * 그래서 취득원가 대비 손익률({@code Wallet.pnlPct})과는 <b>다른 값</b>이다 — 현금을 많이
 * 남겨 둔 사람은 손익률이 높아도 수익률이 낮을 수 있고, 랭킹이 세우는 줄은 후자다.
 *
 * <p>랭킹 행·포트폴리오 헤더·성적표 누적 수익률 <b>세 곳</b>이 이 값을 보여 준다.
 * {@link CheckRate}와 같은 이유로 산식을 함수 하나에 둔다 — 각자 계산하면 같은 사용자에게
 * 화면마다 다른 수익률이 보이고, 그건 어느 화면도 못 믿게 만든다.
 *
 * <p>시드는 {@code Constants.SEED_KRW} 단일 출처다(`spec/plan.md §14`).
 */
public final class ReturnRate {

    private static final BigDecimal HUNDRED = BigDecimal.valueOf(100);

    /** 계약 {@code returnPct}·{@code cumulativeReturnPct}의 소수 자리. */
    private static final int PCT_SCALE = 2;

    private ReturnRate() {
    }

    /**
     * 시드 대비 수익률(%). 시드가 0이면 0% — 나눌 수 없는 상황을 예외로 만들지 않는다.
     *
     * @param totalAssetKrw 총 평가자산. {@code AssetValuationService.valuate()}가 준 값이어야 한다
     */
    public static BigDecimal pct(long totalAssetKrw) {
        long seed = Constants.SEED_KRW;
        if (seed <= 0) {
            return BigDecimal.ZERO.setScale(PCT_SCALE);
        }
        return BigDecimal.valueOf(totalAssetKrw - seed)
                .multiply(HUNDRED)
                .divide(BigDecimal.valueOf(seed), PCT_SCALE, RoundingMode.HALF_UP);
    }
}
