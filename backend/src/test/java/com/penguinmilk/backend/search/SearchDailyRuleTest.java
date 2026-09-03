package com.penguinmilk.backend.search;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.util.List;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;

/**
 * T029 — 급증 판정(006 계약 {@code search-matching.md} §10).
 *
 * <p><b>Testcontainers를 쓰지 않는다.</b> 이 판정이 US3의 전부인데 DB를 띄워야만 돌아가면
 * 경계 케이스를 굴려 볼 수 없다. 목 사전으로는 "정확히 2배"를 만들 수 없기도 하다 —
 * {@code SearchDailyIT}는 실제 데이터에서 판정이 붙는지를 보고, 여기서는 <b>규칙 자체</b>를 본다.
 */
class SearchDailyRuleTest {

    /** {@code TREND_DAYS}만큼의 창에 값을 채운다. 남는 날은 <b>행이 없는</b> 것으로 둔다. */
    private static List<SearchRepository.DailyCount> window(long... counts) {
        return IntStream.range(0, counts.length)
                .mapToObj(i -> row(LocalDate.of(2026, 1, 1).plusDays(i), counts[i]))
                .map(row -> (SearchRepository.DailyCount) row)
                .toList();
    }

    private static SearchRepository.DailyCount row(LocalDate date, long count) {
        return new SearchRepository.DailyCount() {
            @Override
            public LocalDate getObsDate() {
                return date;
            }

            @Override
            public Long getDocCount() {
                return count;
            }
        };
    }

    private static List<Boolean> spikes(List<SearchRepository.DailyCount> counts) {
        return SearchService.toDaily(counts).stream()
                .map(SearchResponse.DailyPoint::spike)
                .toList();
    }

    @Test
    void emptyWindowProducesNoPoints() {
        assertThat(SearchService.toDaily(List.of())).isEmpty();
    }

    @Test
    void datesAndCountsPassThroughUnchanged() {
        List<SearchResponse.DailyPoint> points = SearchService.toDaily(window(1, 2, 3));

        assertThat(points).extracting(SearchResponse.DailyPoint::count).containsExactly(1L, 2L, 3L);
        assertThat(points).extracting(SearchResponse.DailyPoint::date)
                .containsExactly(LocalDate.of(2026, 1, 1), LocalDate.of(2026, 1, 2),
                        LocalDate.of(2026, 1, 3));
    }

    /**
     * <b>정확히 2배는 급증이다</b> — 계약이 "2배 <i>이상</i>"이라고 적었다(T029가 이 경계를 요구).
     *
     * <p>창 전체({@value SearchService#TREND_DAYS}일)가 분모다. 합이 90이면 평균 1이고 임계는 2다.
     * 그래서 값 2는 급증, 1은 아니다. 합을 90으로 맞추려고 1을 88개 넣고 2를 하나 넣는다.
     */
    @Test
    void exactlyTwiceTheAverageIsASpike() {
        long[] counts = new long[89];
        java.util.Arrays.fill(counts, 1L);
        counts[88] = 2L;                      // 합 = 88 + 2 = 90 → 평균 1.0 → 임계 2.0

        List<Boolean> spikes = spikes(window(counts));

        assertThat(spikes.get(88)).as("평균의 정확히 2배는 급증이다").isTrue();
        assertThat(spikes.subList(0, 88)).containsOnly(false);
    }

    /** 임계 바로 아래는 급증이 아니다 — 위 테스트만 있으면 `>=`를 `>`로 바꿔도 반쪽만 깨진다. */
    @Test
    void justBelowTheThresholdIsNotASpike() {
        long[] counts = new long[91];
        java.util.Arrays.fill(counts, 1L);
        counts[90] = 1L;                      // 합 = 91 → 평균 1.011… → 임계 2.02…

        assertThat(spikes(window(counts))).containsOnly(false);
    }

    /**
     * <b>드문 키워드의 급증이 보여야 한다.</b> 이것이 분모를 창 전체로 잡은 이유다 — 관측된
     * 날로 나누면 평균이 10이 되어 임계가 20이고 <b>아무 날도 급증이 아니게 된다.</b>
     * seed의 `관세`(전엔 없다가 최근에만 뜬 키워드)가 정확히 이 모양이다.
     */
    @Test
    void newKeywordWithOnlyRecentActivityShowsSpikes() {
        List<Boolean> spikes = spikes(window(10, 10, 10, 10, 10, 10, 10));

        assertThat(spikes).as("7일만 하루 10건이면 창 평균은 0.8이라 전부 급증이다")
                .containsOnly(true);
    }

    /**
     * <b>0건인 날은 급증이 아니다.</b> 창이 전부 0이면 평균도 0이고 {@code 0 >= 2 × 0}이 참이라
     * 모든 막대에 불이 켜진다 — 사전에 아직 아무것도 없는 키워드가 그 상황이다.
     */
    @Test
    void zeroIsNeverASpikeEvenWhenTheWindowIsAllZero() {
        assertThat(spikes(window(0, 0, 0))).containsOnly(false);
    }

    /** 0이 섞여 있어도 0만 빠진다 — 위 테스트가 "전부 0"만 보므로 섞인 경우도 본다. */
    @Test
    void zeroStaysUnmarkedNextToASpike() {
        List<Boolean> spikes = spikes(window(0, 50, 0));

        assertThat(spikes).containsExactly(false, true, false);
    }

    /**
     * 평탄하면 급증이 없다 — 하루 1건씩 90일이면 평균이 1이고 임계가 2다.
     * <b>대조군이 없으면 "전부 급증"으로 만들어도 위 테스트들이 통과한다.</b>
     */
    @Test
    void flatWindowHasNoSpike() {
        long[] flat = new long[SearchService.TREND_DAYS];
        java.util.Arrays.fill(flat, 1L);

        assertThat(spikes(window(flat))).containsOnly(false);
    }
}
