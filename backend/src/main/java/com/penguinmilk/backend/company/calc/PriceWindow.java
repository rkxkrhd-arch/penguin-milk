package com.penguinmilk.backend.company.calc;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Objects;

/**
 * 차트 한 화면을 만든다 — 002 FR-009·FR-010·FR-011, {@code specs/002-stock-page/data-model.md §1}.
 *
 * <p><b>표시 구간만 읽으면 파생 값이 앞부분에서 끊긴다.</b> 이동평균과 거래량 기준선은 앞선 날들이
 * 있어야 나오므로, {@code 3M}(62봉)을 그리려면 {@link #fetchSize}만큼(122봉) 읽어 계산한 뒤
 * 뒤 62봉만 남긴다.
 *
 * <p><b>순서를 틀릴 수 없게 하나로 묶었다.</b> {@link #build}가 정렬 → 계산 → 잘라내기를 안에서
 * 다 한다. 예전에는 {@code trim}과 {@code VolumeRatio.compute}를 호출자가 직접 순서대로 불러야 했는데,
 * 두 가지가 조용히 틀릴 수 있었다 —
 * <ul>
 *   <li>{@code DailyPriceRepository.findRecent}가 <b>내림차순</b>이라 그대로 넘기면 가장 오래된
 *       구간이 화면에 나온다. 예외도 안 나고 화면만 틀린다</li>
 *   <li>자르고 나서 계산하면 표시 첫 20봉의 급증 표시가 통째로 사라진다(한 달치)</li>
 * </ul>
 * 이제 어떤 순서로 받아도 결과가 같다.
 *
 * <p>DB·스프링에 의존하지 않는 순수 함수다 — 입력이 JPA 엔티티가 아니라 {@link Candle}이라
 * 단위 테스트가 컨테이너 없이 돈다(헌법 IX).
 */
public final class PriceWindow {

    /**
     * 선행 거래일 수. 가장 긴 파생 값(MA60)이 표시 첫 봉부터 나오려면 이만큼이 앞에 있어야 한다.
     * 이동평균 장기 구간이 바뀌면 여기도 같이 바뀐다 — 어긋나면 선이 앞부분에서 끊긴다.
     */
    public static final int LOOKBACK = 60;

    /** 조회한 일봉 한 줄. JPA 엔티티를 그대로 받지 않는다 — 서비스가 매핑해서 넘긴다. */
    public record Candle(LocalDate date, BigDecimal close, long volume) {
    }

    /** 화면에 그릴 한 봉. 001 계약 {@code Bar} 스키마와 1:1이다. */
    public record Bar(LocalDate date, BigDecimal close, long volume,
                      Double ma20, Double ma60,
                      Double volumeAvg20, Double volumeRatio, boolean spike) {
    }

    /**
     * 기간 탭 — 001 계약 {@code ChartRange} enum({@code 2W/1M/3M/6M/1Y})과 1:1.
     *
     * <p>선언 순서가 화면의 탭 순서이자 400 응답의 {@code allowed: …} 순서다
     * ({@code ChartRangeParam}이 이 순서를 유지한다). 짧은 것부터 적는다.
     */
    public enum Range {
        /**
         * 두 주 — 거래일 10일. <b>봉이 열 개뿐이라 MA60이 표시 구간을 덮는지 먼저 본다</b>:
         * {@link #fetchSize}가 70봉을 읽으므로 표시 10봉은 전부 선행 60봉을 갖는다. 즉
         * 이동평균선이 끊기지 않는다 — 짧은 구간이라고 파생 값이 사라지지 않는 것은 이 덕이다.
         *
         * <p>가장 짧은 칸을 <b>한 주(5봉)가 아니라 두 주</b>로 둔 것은 그림이 너무 성겨지기
         * 때문이다. 봉이 다섯이면 거래량 막대 폭이 논리 폭의 14%까지 벌어져 추세가 아니라
         * 블록으로 읽힌다(2026-09-22, 화면으로 확인하고 되돌렸다).
         */
        W2("2W", 10, 14),
        M1("1M", 21, 30),
        M3("3M", 62, 91),
        M6("6M", 124, 182),
        Y1("1Y", 250, 365);

        /** 002 spec.md Assumptions — 미니 백필 3개월과 일치시킨다. 계약의 default와 같다. */
        public static final Range DEFAULT = M3;

        private final String code;
        private final int displayDays;
        private final int calendarDays;

        Range(String code, int displayDays, int calendarDays) {
            this.code = code;
            this.displayDays = displayDays;
            this.calendarDays = calendarDays;
        }

        /** 계약의 query 값 그대로 — {@code 2W}·{@code 1M}·{@code 3M}·{@code 6M}·{@code 1Y}. */
        public String code() {
            return code;
        }

        /** 화면에 그릴 거래일 수(달력 기간의 거래일 근사). */
        public int displayDays() {
            return displayDays;
        }

        /**
         * 같은 기간의 달력 일수. 시세가 없어 거래일로 구간을 정할 수 없을 때 쓴다 —
         * 시세 결손이 관련 뉴스 목록까지 지우지 않게 하는 폴백(002 T032).
         */
        public int calendarDays() {
            return calendarDays;
        }

        /**
         * 계약의 {@code range} query 파라미터를 해석한다. 계약이 {@code required: false}에
         * {@code default: 3M}이므로 <b>없거나 비면 {@link #DEFAULT}</b>다.
         *
         * @throws IllegalArgumentException 계약 enum에 없는 값. 컨트롤러(T020)가 400으로 옮긴다
         */
        public static Range from(String code) {
            if (code == null || code.isBlank()) {
                return DEFAULT;
            }
            String normalized = code.trim().toUpperCase(Locale.ROOT);
            for (Range r : values()) {
                if (r.code.equals(normalized)) {
                    return r;
                }
            }
            throw new IllegalArgumentException("지원하지 않는 기간: " + code);
        }
    }

    private PriceWindow() {
    }

    /** 파생 값을 채우려면 표시 구간보다 {@value #LOOKBACK}거래일 더 읽어야 한다. */
    public static int fetchSize(Range range) {
        Objects.requireNonNull(range, "range");
        return range.displayDays() + LOOKBACK;
    }

    /**
     * 조회한 일봉으로 화면 한 판을 만든다 — <b>정렬 → 파생 값 계산 → 표시 구간만 남기기</b>.
     *
     * @param fetched {@link #fetchSize}만큼 조회한 일봉. <b>순서는 상관없다</b> — 안에서 거래일
     *     오름차순으로 세운다. 리포지터리가 내림차순이어도 그대로 넘기면 된다
     * @param range 기간 탭
     * @return 거래일 오름차순, 최대 {@code range.displayDays()}개. 자료가 그보다 적으면 있는 것 전부
     *     (신규 상장·짧은 seed). 선행이 모자란 봉은 파생 값이 {@code null}이고 화면은 그 선을
     *     그리지 않는다(FR-010)
     */
    public static List<Bar> build(Collection<Candle> fetched, Range range) {
        Objects.requireNonNull(fetched, "fetched");
        Objects.requireNonNull(range, "range");

        List<Candle> asc = new ArrayList<>(fetched);
        asc.sort(Comparator.comparing(Candle::date));

        long[] volumes = new long[asc.size()];
        BigDecimal[] closes = new BigDecimal[asc.size()];
        for (int i = 0; i < asc.size(); i++) {
            volumes[i] = asc.get(i).volume();
            closes[i] = asc.get(i).close();
        }
        List<VolumeRatio.Stat> stats = VolumeRatio.compute(volumes);
        List<Double> ma20 = MovingAverage.compute(closes, MovingAverage.SHORT);
        List<Double> ma60 = MovingAverage.compute(closes, MovingAverage.LONG);

        // 계산이 끝난 뒤에 자른다. 반대로 하면 표시 첫 20봉의 기준선이 사라진다.
        int keep = Math.min(range.displayDays(), asc.size());
        int from = asc.size() - keep;

        List<Bar> bars = new ArrayList<>(keep);
        for (int i = from; i < asc.size(); i++) {
            Candle c = asc.get(i);
            VolumeRatio.Stat s = stats.get(i);
            bars.add(new Bar(c.date(), c.close(), c.volume(),
                    ma20.get(i), ma60.get(i), s.avg20(), s.ratio(), s.spike()));
        }
        return List.copyOf(bars);
    }
}
