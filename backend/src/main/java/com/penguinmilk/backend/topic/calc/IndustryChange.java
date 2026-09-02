package com.penguinmilk.backend.topic.calc;

import java.math.BigDecimal;
import java.math.MathContext;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

import com.penguinmilk.backend.company.calc.IndustryChangeAverage;

/**
 * 업종 평균 등락률과 스파크라인 (T038 · {@code data-model.md §2}).
 *
 * <p><b>환율을 부르지 않는다.</b> 등락률은 비율이라 통화가 약분되고, 그래서 열람 전용국의
 * {@code {US, KR}} 합산이 환산 없이 성립한다(헌법 III · research.md R-05).
 * 005에 원화 환산 지점이 없다 — {@code fx} 패키지를 의존하지 않는 것이 설계다.
 *
 * <p>⚠️ <b>평균 산식은 002 {@link IndustryChangeAverage}를 그대로 부른다.</b>
 * 002 스크리너 머리글({@code 반도체 · 4종목 · 업종 평균 +1.8%})이 이미 그 함수를 쓰고 있어서,
 * 여기서 따로 평균을 내면 같은 날 첫 화면과 스크리너가 다른 숫자를 말한다.
 * <b>이 클래스가 더하는 것은 두 가지뿐이다</b> — ① {@code daily_price} 종가에서 종목별 등락률을
 * 뽑는 것({@code change_pct} 컬럼이 없다) ② 그 평균을 최근 거래일에 반복해 스파크라인을 만드는 것.
 *
 * <p>모집단이 002와 다른 점이 하나 있다. 002는 {@code (업종, 시장)} 하나를 보고, 005는
 * 열람 전용국(cn·jp·de) 토픽에서 {@code {US, KR}}을 합산한다 — 그 나라 종목을 우리가 갖고 있지
 * 않기 때문이다. 겹치는 경우(us·kr 토픽)에는 두 모집단이 같다.
 *
 * <p>순수 함수다. DB도 시계도 보지 않는다 — 입력은 {@code daily_price} 행 묶음뿐이다.
 */
public final class IndustryChange {

    private static final MathContext MC = new MathContext(12, RoundingMode.HALF_UP);

    private IndustryChange() {
    }

    /** {@code daily_price} 한 행 — 종목·날짜·종가(종목 통화 그대로). */
    public record Close(String ticker, LocalDate on, BigDecimal close) {
    }

    /**
     * @param changePct {@code date} 당일 단순평균 등락률(%). <b>표본이 0이면 {@code null}</b>
     * @param sparkline {@code date} 이전 거래일들의 같은 평균, 오래된 것 → 최신.
     *                  <b>표본이 0이면 {@code null}</b>
     */
    public record Result(Double changePct, List<Double> sparkline) {
    }

    /**
     * @param closes 모집단 종목들의 종가 행. 호출자가 업종·시장 범위를 이미 좁혀서 넘긴다
     * @param date   "오늘"({@code NewsDateResolver}가 정한 날)
     * @param span   스파크라인 길이(최근 5거래일)
     */
    public static Result of(Collection<Close> closes, LocalDate date, int span) {
        // 종목별 날짜→종가. TreeMap이라 "행이 있는 날"이 자동으로 정렬된 거래일 목록이 된다 —
        // market_calendar를 보지 않는 근거다(data-model.md §0).
        Map<String, TreeMap<LocalDate, BigDecimal>> byTicker = new LinkedHashMap<>();
        for (Close c : closes) {
            byTicker.computeIfAbsent(c.ticker(), k -> new TreeMap<>()).put(c.on(), c.close());
        }

        Double today = average(byTicker, date);

        // 스파크라인은 date **이전**의 거래일만 본다. 당일은 changePct가 이미 말한다.
        List<LocalDate> tradingDays = new ArrayList<>(
                byTicker.values().stream()
                        .flatMap(m -> m.keySet().stream())
                        .filter(d -> d.isBefore(date))
                        .distinct()
                        .sorted()
                        .toList());
        // 뒤에서 span개 — 오래된 것 → 최신 순서를 유지한다.
        List<LocalDate> window = tradingDays.size() <= span
                ? tradingDays
                : tradingDays.subList(tradingDays.size() - span, tradingDays.size());

        List<Double> spark = new ArrayList<>();
        for (LocalDate d : window) {
            Double v = average(byTicker, d);
            // 그 날 표본이 하나도 없으면 점을 만들지 않는다. **0으로 채우지 않는다** —
            // 거래가 없던 날을 "안 움직인 날"로 그리면 선이 거짓말을 한다.
            if (v != null) spark.add(v);
        }

        // 표본이 0이면 둘 다 null이고 화면은 그 요소를 생략한다(screens.md §7).
        return new Result(today, spark.isEmpty() ? null : List.copyOf(spark));
    }

    /**
     * 그 날의 단순평균 등락률(%). 표본이 없으면 {@code null}.
     *
     * <p>종목별 등락률까지만 여기서 만들고 <b>평균은 002 {@link IndustryChangeAverage}에 넘긴다</b> —
     * 반올림 자리수까지 스크리너와 같아야 한다.
     */
    private static Double average(Map<String, TreeMap<LocalDate, BigDecimal>> byTicker, LocalDate day) {
        List<BigDecimal> changePcts = new ArrayList<>();
        for (TreeMap<LocalDate, BigDecimal> series : byTicker.values()) {
            BigDecimal close = series.get(day);
            if (close == null) continue; // 그날 행이 없는 종목은 뺀다
            Map.Entry<LocalDate, BigDecimal> prev = series.lowerEntry(day);
            if (prev == null) continue; // 전일 종가가 없으면 등락률을 만들 수 없다(상장 첫날)
            BigDecimal before = prev.getValue();
            if (before.signum() == 0) continue;
            changePcts.add(close.subtract(before).divide(before, MC).movePointRight(2));
        }
        BigDecimal avg = IndustryChangeAverage.of(changePcts);
        return avg == null ? null : avg.doubleValue();
    }
}
