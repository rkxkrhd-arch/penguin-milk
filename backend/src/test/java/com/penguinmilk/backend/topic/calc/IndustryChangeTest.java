package com.penguinmilk.backend.topic.calc;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

import com.penguinmilk.backend.topic.calc.IndustryChange.Close;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * {@link IndustryChange} — 005 T036 ({@code data-model.md §2}).
 *
 * <p>순수 함수이고 <b>틀려도 화면은 그럴듯하다</b> — 카드에 숫자가 뜨긴 뜨는데 값이 다르다.
 * 게다가 이 값은 002 스크리너 머리글과 <b>같은 수치여야 한다</b>. 그래서 테스트가 먼저다.
 */
class IndustryChangeTest {

    private static final LocalDate D = LocalDate.of(2026, 8, 28);

    private static Close close(String ticker, LocalDate on, double value) {
        return new Close(ticker, on, BigDecimal.valueOf(value));
    }

    @Test
    @DisplayName("등락률은 종가 두 행에서 계산한다 — daily_price에 change_pct 컬럼이 없다")
    void computesFromTwoCloses() {
        List<Close> closes = List.of(
                close("A", D.minusDays(1), 100),
                close("A", D, 110)); // +10%

        IndustryChange.Result r = IndustryChange.of(closes, D, 5);

        assertThat(r.changePct()).isCloseTo(10.0, within(0.001));
    }

    @Test
    @DisplayName("모집단의 단순평균이다 — 시가총액 가중이 아니다")
    void simpleAverage() {
        List<Close> closes = List.of(
                close("A", D.minusDays(1), 100), close("A", D, 110), // +10%
                close("B", D.minusDays(1), 100), close("B", D, 102)); // +2%

        assertThat(IndustryChange.of(closes, D, 5).changePct()).isCloseTo(6.0, within(0.001));
    }

    @Test
    @DisplayName("그날 행이 없는 종목은 그날 평균에서 뺀다 — 0으로 치지 않는다")
    void skipsCompaniesWithoutBarThatDay() {
        List<Close> closes = List.of(
                close("A", D.minusDays(1), 100), close("A", D, 110), // +10%
                close("B", D.minusDays(1), 100));                    // 당일 행 없음

        // B를 0%로 치면 평균이 5%가 된다. 거래가 없던 것을 "안 움직였다"로 읽으면 안 된다.
        assertThat(IndustryChange.of(closes, D, 5).changePct()).isCloseTo(10.0, within(0.001));
    }

    @Test
    @DisplayName("표본이 0이면 changePct와 sparkline 둘 다 null — 0이나 -가 아니다")
    void nullWhenNoSample() {
        IndustryChange.Result r = IndustryChange.of(List.of(), D, 5);

        assertThat(r.changePct()).isNull();
        assertThat(r.sparkline()).isNull();
    }

    @Test
    @DisplayName("전일 종가가 없으면 그 종목은 표본이 아니다 — 상장 첫날")
    void needsPreviousClose() {
        List<Close> closes = List.of(close("A", D, 110)); // 전일 없음

        assertThat(IndustryChange.of(closes, D, 5).changePct()).isNull();
    }

    @Test
    @DisplayName("스파크라인은 최근 5거래일, 오래된 것 → 최신 순")
    void sparklineIsOldestFirst() {
        // 행이 있는 날이 곧 거래일이다 — market_calendar를 보지 않는다.
        List<Close> closes = List.of(
                close("A", D.minusDays(6), 100),
                close("A", D.minusDays(5), 101), // +1%
                close("A", D.minusDays(4), 103), // +1.980%
                close("A", D.minusDays(3), 100), // -2.913%
                close("A", D.minusDays(2), 105), // +5%
                close("A", D.minusDays(1), 105), //  0%
                close("A", D, 110));             // +4.762% ← date 당일

        IndustryChange.Result r = IndustryChange.of(closes, D, 5);

        assertThat(r.sparkline()).hasSize(5);
        // date 이전 5거래일: -5..-1
        assertThat(r.sparkline().get(0)).isCloseTo(1.0, within(0.01));   // 가장 오래된
        assertThat(r.sparkline().get(4)).isCloseTo(0.0, within(0.01));   // 가장 최신(D-1)
        assertThat(r.changePct()).isCloseTo(4.762, within(0.01));        // D 당일은 changePct
    }

    @Test
    @DisplayName("거래일이 5일보다 적으면 있는 만큼만 — 빈칸을 0으로 채우지 않는다")
    void shorterHistory() {
        List<Close> closes = List.of(
                close("A", D.minusDays(2), 100),
                close("A", D.minusDays(1), 110),
                close("A", D, 110));

        assertThat(IndustryChange.of(closes, D, 5).sparkline()).hasSize(1);
    }

    @Test
    @DisplayName("통화가 달라도 같은 평균에 섞인다 — 등락률은 비율이라 통화가 약분된다")
    void mixesCurrenciesWithoutFx() {
        // 열람 전용국(cn·jp·de)은 US+KR 합산이다. 환율을 부르지 않는 근거가 이것이다(헌법 III).
        List<Close> closes = List.of(
                close("KR_STOCK", D.minusDays(1), 71_000), close("KR_STOCK", D, 71_710), // +1%
                close("US_STOCK", D.minusDays(1), 412.30), close("US_STOCK", D, 424.669)); // +3%

        assertThat(IndustryChange.of(closes, D, 5).changePct()).isCloseTo(2.0, within(0.01));
    }
}
