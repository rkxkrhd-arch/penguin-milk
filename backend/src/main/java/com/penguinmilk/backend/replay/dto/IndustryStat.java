package com.penguinmilk.backend.replay.dto;

import com.penguinmilk.backend.company.calc.IndustryMetricAverage;
import java.math.BigDecimal;
import org.springframework.lang.Nullable;

/**
 * 계약 {@code IndustryStat} — 업종 평균 + 분모(009 FR-033 ③ · S53).
 *
 * <p>1차 {@code IndustryMetricAverage.Stat}과 같은 값이다. 따로 있는 이유는 그 record가 002 계약
 * {@code Metric.industryAvg/industryCount} 모양이고 이쪽 계약은 {@code average/count}라서다 — 산식은
 * 하나고 이름만 옮긴다.
 *
 * @param average 집계에 든 종목이 없으면 {@code null} — 화면은 그 지표를 그리지 않는다
 */
public record IndustryStat(@Nullable BigDecimal average, int count) {

    public static IndustryStat of(IndustryMetricAverage.Stat stat) {
        return new IndustryStat(stat.average(), stat.count());
    }
}
