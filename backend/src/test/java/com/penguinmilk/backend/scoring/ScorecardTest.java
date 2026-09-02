package com.penguinmilk.backend.scoring;

import static org.assertj.core.api.Assertions.assertThat;

import com.penguinmilk.backend.scoring.Scorecard.Contribution;
import com.penguinmilk.backend.scoring.Scorecard.Point;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;

/**
 * 누적 성적표 산식 (FR-022, R-09, `quickstart.md` 시나리오 5 검산식).
 *
 * <p>세 값 모두 <b>화면에 숫자로 찍히는 것</b>이라 검산식을 그대로 테스트로 옮겼다.
 */
class ScorecardTest {

    private static final long SEED = 10_000_000L;

    private static Point at(String kstDate, String kstTime, long value) {
        return new Point(OffsetDateTime.parse(kstDate + "T" + kstTime + "+09:00"), value);
    }

    @Nested
    @DisplayName("누적 수익률")
    class CumulativeReturn {

        @Test
        @DisplayName("(총 평가자산 − 시드) ÷ 시드 — 10,240,000이면 2.40%")
        void computes_against_the_seed() {
            assertThat(Scorecard.cumulativeReturnPct(10_240_000L, SEED)).isEqualByComparingTo("2.40");
        }

        @Test
        @DisplayName("시드 그대로면 0% — 거래가 없는 계정")
        void seed_untouched_is_zero() {
            assertThat(Scorecard.cumulativeReturnPct(SEED, SEED)).isEqualByComparingTo("0.00");
        }

        @Test
        @DisplayName("잃으면 음수다")
        void loss_is_negative() {
            assertThat(Scorecard.cumulativeReturnPct(6_754_520L, SEED)).isEqualByComparingTo("-32.45");
        }
    }

    @Nested
    @DisplayName("최대 낙폭(MDD)")
    class Mdd {

        /** 10.5M 고점 → 9.8M 저점: (10.5 − 9.8) ÷ 10.5 = 6.666…% → 6.67 */
        @Test
        @DisplayName("고점 이후 저점까지의 최대 하락 — 10.0·10.5·9.8·10.2M이면 6.67%")
        void finds_the_worst_drawdown() {
            List<Point> series = List.of(
                    at("2026-09-01", "15:00", 10_000_000L),
                    at("2026-09-02", "15:00", 10_500_000L),
                    at("2026-09-03", "15:00", 9_800_000L),
                    at("2026-09-04", "15:00", 10_200_000L));

            assertThat(Scorecard.mddPct(series)).isEqualByComparingTo("6.67");
        }

        @Test
        @DisplayName("표본이 하루면 0이다 — 떨어진 적이 있는지 말할 수 없다")
        void single_day_is_zero() {
            assertThat(Scorecard.mddPct(List.of(at("2026-09-01", "15:00", 10_000_000L))))
                    .isEqualByComparingTo("0.00");
            assertThat(Scorecard.mddPct(List.of())).isEqualByComparingTo("0.00");
        }

        @Test
        @DisplayName("계속 오르기만 했으면 0이다")
        void monotonic_rise_is_zero() {
            List<Point> series = List.of(
                    at("2026-09-01", "15:00", 10_000_000L),
                    at("2026-09-02", "15:00", 10_100_000L),
                    at("2026-09-03", "15:00", 10_900_000L));

            assertThat(Scorecard.mddPct(series)).isEqualByComparingTo("0.00");
        }

        /**
         * 스냅샷은 매시간 쌓인다(FR-009). 그것을 그대로 세면 하루 안의 장중 흔들림까지 낙폭이
         * 되어 MDD가 부풀려진다 — 성적표는 "일별 스냅샷 기준"이라 하루의 마지막 값만 쓴다.
         */
        @Test
        @DisplayName("같은 날 여러 스냅샷은 마지막 값만 쓴다 — 장중 흔들림은 낙폭이 아니다")
        void folds_each_day_to_its_last_value() {
            List<Point> intraday = List.of(
                    at("2026-09-01", "10:00", 10_000_000L),
                    at("2026-09-01", "11:00", 8_000_000L),    // 장중 급락 — 세지 않는다
                    at("2026-09-01", "15:00", 10_000_000L),   // 그날의 마지막
                    at("2026-09-02", "15:00", 9_500_000L));

            assertThat(Scorecard.mddPct(intraday))
                    .as("일별로 접으면 10.0 → 9.5, 즉 5%다")
                    .isEqualByComparingTo("5.00");
        }

        @Test
        @DisplayName("스냅샷 순서가 뒤섞여 들어와도 날짜순으로 본다")
        void order_of_input_does_not_matter() {
            List<Point> shuffled = List.of(
                    at("2026-09-03", "15:00", 9_800_000L),
                    at("2026-09-01", "15:00", 10_000_000L),
                    at("2026-09-02", "15:00", 10_500_000L));

            assertThat(Scorecard.mddPct(shuffled)).isEqualByComparingTo("6.67");
        }
    }

    @Nested
    @DisplayName("종목별 기여도")
    class Contributions {

        /** seed penguin1 삼성전자: 매수 1,420,000 · 매도 367,500 · 현재 평가액 1,424,000 */
        @Test
        @DisplayName("(매도 − 매수 + 평가액) ÷ 시드 — 실현과 미실현을 한 수에 담는다")
        void combines_realized_and_unrealized() {
            List<Contribution> rows = Scorecard.contributions(
                    Map.of(1L, new long[] {1_420_000L, 367_500L}),
                    Map.of(1L, 1_424_000L),
                    SEED);

            // (367,500 − 1,420,000 + 1,424,000) ÷ 10,000,000 × 100 = 3.715 → 3.72
            assertThat(rows).singleElement()
                    .extracting(Contribution::pctPoints, org.assertj.core.api.InstanceOfAssertFactories.BIG_DECIMAL)
                    .isEqualByComparingTo("3.72");
        }

        /**
         * 전량 매도한 종목이 사라지면 "판 것은 없던 일"이 된다 — 벌었든 잃었든 그 사실이 성적표에
         * 남아야 한다.
         */
        @Test
        @DisplayName("전량 매도해 보유가 0인 종목도 남는다 — 실현 손익만으로 계산된다")
        void fully_sold_positions_still_count() {
            List<Contribution> rows = Scorecard.contributions(
                    Map.of(7L, new long[] {1_000_000L, 1_300_000L}),
                    Map.of(),   // 보유 없음
                    SEED);

            assertThat(rows).singleElement()
                    .extracting(Contribution::companyId, Contribution::pctPoints)
                    .containsExactly(7L, new java.math.BigDecimal("3.00"));
        }

        @Test
        @DisplayName("기여도 내림차순이다 — 성적표가 잘한 종목부터 보여 준다")
        void sorted_by_contribution_desc() {
            List<Contribution> rows = Scorecard.contributions(
                    Map.of(
                            1L, new long[] {1_000_000L, 0L},          // −10.00
                            2L, new long[] {1_000_000L, 1_500_000L},  // +5.00
                            3L, new long[] {1_000_000L, 1_100_000L}), // +1.00
                    Map.of(),
                    SEED);

            assertThat(rows).extracting(Contribution::companyId).containsExactly(2L, 3L, 1L);
        }

        @Test
        @DisplayName("매매 기록이 없고 보유만 있어도 계산된다")
        void holdings_without_trades_are_included() {
            List<Contribution> rows = Scorecard.contributions(Map.of(), Map.of(9L, 500_000L), SEED);

            assertThat(rows).singleElement()
                    .extracting(Contribution::pctPoints, org.assertj.core.api.InstanceOfAssertFactories.BIG_DECIMAL)
                    .isEqualByComparingTo("5.00");
        }

        @Test
        @DisplayName("아무것도 없으면 빈 목록이다 — 0으로 채운 행을 만들지 않는다")
        void nothing_traded_is_empty() {
            assertThat(Scorecard.contributions(Map.of(), Map.of(), SEED)).isEmpty();
        }
    }
}
