package com.penguinmilk.backend.company.calc;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.Collection;
import java.util.Objects;

/**
 * 업종 평균 등락률 — 002 FR-001, {@code specs/002-stock-page/data-model.md §2-4}.
 *
 * <pre>
 * 같은 (industry, market) 종목 등락률의 단순평균
 * → 요약 줄 `반도체 · 4종목 · 업종 평균 +1.8%`
 * </pre>
 *
 * <p><b>시총 가중이 아니다.</b> 업종당 종목이 3~5개라 가중의 의미가 없고,
 * {@code spec/plan.md §14}가 시총을 확정 상수로 두지 않는다.
 *
 * <p><b>여기서 필터링하지 않는다.</b> 어떤 종목이 평균에 드는지는 호출자(스크리너)가 이미
 * 업종·시장으로 걸러 놓은 결과다. 이 함수가 다시 조건을 갖게 되면 화면에 보이는 목록과
 * 평균의 모집단이 갈릴 수 있다 — 사용자는 "이 4종목의 평균"으로 읽는다.
 *
 * <p>지표 평균({@code industryAvg}, §2-5)과 다른 계산이다. 그쪽은 업종만 기준이고
 * 결손 종목을 분모에서 제외하며 DB 뷰 {@code industry_metric_avg}가 만든다.
 */
public final class IndustryChangeAverage {

    private IndustryChangeAverage() {
    }

    /**
     * 단순평균, 소수 2자리 사사오입.
     *
     * @param changePcts 목록에 든 종목들의 등락률. 비어 있으면 {@code null}
     * @return 평균 등락률. <b>종목이 없으면 {@code null}</b> — {@code 0.00}은 "평균이 0"이라는
     *     거짓이고 FR-023이 <i>"0이나 `-`로 표시하지 않는다"</i>를 요구한다
     */
    public static BigDecimal of(Collection<BigDecimal> changePcts) {
        Objects.requireNonNull(changePcts, "changePcts");
        if (changePcts.isEmpty()) {
            return null;
        }

        BigDecimal sum = BigDecimal.ZERO;
        for (BigDecimal pct : changePcts) {
            sum = sum.add(Objects.requireNonNull(pct, "changePct"));
        }
        return sum.divide(BigDecimal.valueOf(changePcts.size()), 2, RoundingMode.HALF_UP);
    }
}
