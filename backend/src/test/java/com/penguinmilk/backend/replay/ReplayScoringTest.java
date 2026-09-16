package com.penguinmilk.backend.replay;

import static org.assertj.core.api.Assertions.assertThat;

import com.penguinmilk.backend.replay.calc.WeekTime;
import com.penguinmilk.backend.scoring.Scorecard;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 009 S77 — 채점표가 1차 순수 함수({@code Scorecard})를 <b>주차 시계열</b>에 그대로 쓴다(FR-045).
 *
 * <p>산식을 다시 쓰지 않았다는 것을 손계산으로 확인한다. 주차 종가 평가값을 {@code Point}로 넘기면
 * 일별로 접는 MDD가 그대로 나오고(주차 종료일은 서로 다른 날이라 접히지 않는다), 기여도도 같은
 * 함수가 낸다.
 */
class ReplayScoringTest {

    private static Scorecard.Point week(int k, long value) {
        return new Scorecard.Point(WeekTime.executedAt(LocalDate.of(2020, 2, 23).plusDays(7L * k)), value);
    }

    @Test
    @DisplayName("MDD — 10,000,000 → 11,000,000 → 8,800,000 → 9,500,000의 최대 낙폭은 고점 대비 20.00%")
    void mddOfWeeklySeries() {
        List<Scorecard.Point> series = List.of(
                week(1, 10_000_000L), week(2, 11_000_000L), week(3, 8_800_000L), week(4, 9_500_000L));

        // 고점 11,000,000 → 저점 8,800,000 = −2,200,000 / 11,000,000 = 20%
        assertThat(Scorecard.mddPct(series)).isEqualByComparingTo("20.00");
    }

    @Test
    @DisplayName("단조 증가면 0 — 한 번도 고점 아래로 내려간 적이 없다")
    void mddZeroWhenMonotonic() {
        assertThat(Scorecard.mddPct(List.of(week(1, 10_000_000L), week(2, 10_500_000L), week(3, 11_000_000L))))
                .isEqualByComparingTo("0.00");
    }

    @Test
    @DisplayName("한 주차만 진행했으면 0 — 점 하나로는 낙폭을 말할 수 없다")
    void mddZeroWithSinglePoint() {
        assertThat(Scorecard.mddPct(List.of(week(1, 9_000_000L)))).isEqualByComparingTo("0.00");
    }

    @Test
    @DisplayName("기여도 — (매도 − 매수 + 평가액) ÷ 시드 × 100, 내림차순")
    void contributions() {
        Map<Long, long[]> traded = Map.of(
                7L, new long[] {1_000_000L, 1_100_000L},   // 팔아서 +100,000
                8L, new long[] {500_000L, 0L});             // 들고 있음
        Map<Long, Long> value = Map.of(8L, 450_000L);        // 평가액 450,000 → −50,000

        List<Scorecard.Contribution> rows = Scorecard.contributions(traded, value, 10_000_000L);

        assertThat(rows).extracting(Scorecard.Contribution::companyId).containsExactly(7L, 8L);
        assertThat(rows.get(0).pctPoints()).isEqualByComparingTo("1.00");
        assertThat(rows.get(1).pctPoints()).isEqualByComparingTo("-0.50");
    }

    @Test
    @DisplayName("누적 수익률 — (최종 − 시드) ÷ 시드 × 100")
    void cumulativeReturn() {
        assertThat(Scorecard.cumulativeReturnPct(10_350_000L, 10_000_000L)).isEqualByComparingTo(new BigDecimal("3.50"));
    }
}
