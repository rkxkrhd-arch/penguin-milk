package com.penguinmilk.backend.company.calc;

import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

/**
 * 거래량 배수와 급증 판정 — 002 FR-013·FR-011, {@code specs/002-stock-page/data-model.md §2-2}.
 *
 * <p>US1 차트 급증 강조 · US2 겹침 캡션 판정 · US3 스크리너 카드 배수가 전부 이 계산을 쓴다.
 * 세 곳이 어긋나지 않도록 여기 하나에 둔다.
 *
 * <p><b>자기를 제외한다.</b> {@code avg20[i] = mean(volume[i-20 .. i-1])} — FR-013이
 * "직전 20거래일 평균"이라고 못박았고, 급증일이 자기 기준선을 희석하면 판정이 무뎌지기 때문이다.
 * 자기를 포함하는 가격 이동평균과 정의가 다르다.
 *
 * <p><b>차트를 그릴 때는 이걸 직접 부르지 않는다.</b> {@link PriceWindow#build}가 정렬·계산·잘라내기를
 * 한 번에 하며, 순서를 틀릴 수 없게 한다. 여기를 직접 쓰는 곳은 스크리너 카드 배수(US3)처럼
 * 한 종목의 마지막 값만 필요한 경우다.
 */
public final class VolumeRatio {

    /** 기준선 구간 — 직전 20거래일 (002 FR-013). */
    public static final int WINDOW = 20;

    /** 급증 판정 배수 — 20일 평균의 2배 이상 (002 FR-011). 경계값 포함. */
    public static final int SPIKE_MULTIPLE = 2;

    /**
     * 하루치 결과. 001 계약 {@code Bar}의 {@code volumeAvg20}·{@code volumeRatio}·{@code spike}와 1:1.
     *
     * @param avg20 직전 20거래일 평균 거래량. 선행 구간이 모자라면 {@code null}.
     *     20일 내내 거래가 없었으면 {@code 0.0}이다 — 이건 "모름"이 아니라 실제로 0이다(거래 정지)
     * @param ratio 당일 거래량 ÷ {@code avg20}. 선행이 모자라거나 기준선이 0이면 {@code null}
     * @param spike 당일 거래량이 기준선의 {@value #SPIKE_MULTIPLE}배 이상인가
     */
    public record Stat(Double avg20, Double ratio, boolean spike) {
    }

    /** 선행 구간이 모자란 날 — 값 없음을 0으로 채우지 않는다(002 FR-023). */
    private static final Stat NONE = new Stat(null, null, false);

    private VolumeRatio() {
    }

    /**
     * @param volumesAsc 거래일 <b>오름차순</b> 거래량. 순서가 뒤집히면 기준선이 미래를 본다
     * @return 입력과 같은 길이·같은 순서. 앞 {@value #WINDOW}개는 항상 값이 없다
     */
    public static List<Stat> compute(long[] volumesAsc) {
        Objects.requireNonNull(volumesAsc, "volumesAsc");

        List<Stat> out = new ArrayList<>(volumesAsc.length);
        long running = 0; // volumesAsc[i-WINDOW .. i-1]의 합

        for (int i = 0; i < volumesAsc.length; i++) {
            if (i < WINDOW) {
                out.add(NONE);
                running += volumesAsc[i];
                continue;
            }

            long volume = volumesAsc[i];
            double avg = (double) running / WINDOW;
            // 기준선이 0이면(거래 정지 등) 배수를 정의할 수 없다 — 0으로 나누지 않고 값 없음으로 둔다.
            Double ratio = running > 0 ? volume / avg : null;
            // 판정은 정수로 한다. volume/avg >= 2 ⟺ volume * 20 >= 2 * running.
            // 부동소수점 나눗셈을 거치면 경계(정확히 2배)에서 반올림에 좌우될 수 있다 —
            // FR-011이 "2배 이상"을 포함으로 정했으므로 경계가 흔들리면 안 된다.
            boolean spike = running > 0 && volume * WINDOW >= (long) SPIKE_MULTIPLE * running;
            out.add(new Stat(avg, ratio, spike));

            running += volume - volumesAsc[i - WINDOW];
        }

        return out;
    }
}
