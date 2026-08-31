package com.penguinmilk.backend.company.calc;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Objects;

/**
 * 가격 이동평균 — 002 FR-010 (ST-13), {@code specs/002-stock-page/data-model.md §2-1}.
 *
 * <p>단순이동평균이다. 가중·지수가 아니다 — {@code spec/screens.md S5}가 {@code MA20}·{@code MA60}만
 * 명시한다.
 *
 * <p><b>자기를 포함한다.</b> {@code ma20[i] = mean(close[i-19 .. i])}. 거래량 기준선
 * ({@link VolumeRatio}, 자기 제외)과 반대이니 헷갈리지 않는다 —
 * <ul>
 *   <li>이동평균은 "오늘까지의 평균 가격"이라 오늘이 들어간다</li>
 *   <li>거래량 기준선은 "평소 대비 오늘"이라 오늘이 빠진다. 급증일이 자기 기준선을 올리면 안 된다</li>
 * </ul>
 *
 * <p>DB·스프링에 의존하지 않는 순수 함수다(헌법 IX). 차트를 그릴 때는
 * {@link PriceWindow#build}가 대신 부른다.
 */
public final class MovingAverage {

    /** 단기선 — 002 FR-010. */
    public static final int SHORT = 20;

    /** 장기선 — {@link PriceWindow#LOOKBACK}과 같은 값이어야 한다. 어긋나면 선이 앞부분에서 끊긴다. */
    public static final int LONG = 60;

    private MovingAverage() {
    }

    /**
     * @param closesAsc 거래일 <b>오름차순</b> 종가
     * @param window 구간 길이 — {@value #SHORT} 또는 {@value #LONG}
     * @return 입력과 같은 길이·같은 순서. 선행이 모자란 앞 {@code window-1}개는 {@code null}이고
     *     화면은 그 구간의 선을 그리지 않는다(FR-010). 값 없음을 0으로 채우지 않는다(FR-023)
     */
    public static List<Double> compute(BigDecimal[] closesAsc, int window) {
        Objects.requireNonNull(closesAsc, "closesAsc");
        if (window <= 0) {
            throw new IllegalArgumentException("구간은 1 이상: " + window);
        }
        // 길이가 window보다 짧으면 아래 루프가 전 구간 null을 만든다 — 상장 60거래일 미만이면
        // ma60이 전부 null인 것이 계약 Bar.ma60 description 그대로다. 특수 분기를 두지 않는다.
        List<Double> out = new ArrayList<>(closesAsc.length);
        BigDecimal running = BigDecimal.ZERO; // closesAsc[i-window+1 .. i]의 합

        for (int i = 0; i < closesAsc.length; i++) {
            running = running.add(closesAsc[i]);
            if (i < window - 1) {
                out.add(null);
                continue;
            }
            out.add(running.doubleValue() / window);
            running = running.subtract(closesAsc[i - window + 1]);
        }

        return Collections.unmodifiableList(out);
    }
}
