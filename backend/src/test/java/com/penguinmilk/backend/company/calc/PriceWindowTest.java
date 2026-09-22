package com.penguinmilk.backend.company.calc;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

/**
 * 차트 조회 창 — 002 FR-009·FR-010·FR-011, {@code specs/002-stock-page/data-model.md §1}.
 *
 * <p>표시 구간만 읽으면 파생 값이 앞부분에서 끊긴다. 선행 60거래일을 더 읽고 계산한 뒤
 * 표시 구간만 남긴다. 먼저 실패(헌법 IX).
 */
class PriceWindowTest {

    private static final LocalDate DAY0 = LocalDate.of(2026, 1, 5);

    /** 거래일 오름차순 n일치. 종가는 100 고정, 거래량은 vol 고정. */
    private static List<PriceWindow.Candle> candles(int n, long vol) {
        List<PriceWindow.Candle> out = new ArrayList<>(n);
        for (int i = 0; i < n; i++) {
            out.add(new PriceWindow.Candle(DAY0.plusDays(i), BigDecimal.valueOf(100), vol));
        }
        return out;
    }

    // ── 조회 크기 ──

    @ParameterizedTest(name = "{0} -> 표시 {1}봉, 조회 {2}봉")
    @CsvSource({
            "2W, 10, 70",
            "1M, 21, 81",
            "3M, 62, 122",
            "6M, 124, 184",
            "1Y, 250, 310"
    })
    @DisplayName("조회 크기 = 표시 거래일 + 선행 60")
    void fetchSizeAddsLookback(String code, int display, int fetch) {
        PriceWindow.Range range = PriceWindow.Range.from(code);

        assertThat(range.displayDays()).isEqualTo(display);
        assertThat(PriceWindow.fetchSize(range)).isEqualTo(fetch);
    }

    // ── 기간 파싱 ──

    @Test
    @DisplayName("계약의 range 값을 그대로 받는다 — 대소문자·공백 무시")
    void parsesContractCodes() {
        assertThat(PriceWindow.Range.from("3M")).isEqualTo(PriceWindow.Range.M3);
        assertThat(PriceWindow.Range.from("1y")).isEqualTo(PriceWindow.Range.Y1);
        assertThat(PriceWindow.Range.from(" 6M ")).isEqualTo(PriceWindow.Range.M6);
    }

    @Test
    @DisplayName("★ range가 없으면 3M — 계약이 required:false에 default:3M이다")
    void missingRangeFallsBackToDefault() {
        assertThat(PriceWindow.Range.from(null)).isEqualTo(PriceWindow.Range.M3);
        assertThat(PriceWindow.Range.from("")).isEqualTo(PriceWindow.Range.M3);
        assertThat(PriceWindow.Range.from("  ")).isEqualTo(PriceWindow.Range.M3);
        assertThat(PriceWindow.Range.DEFAULT).isEqualTo(PriceWindow.Range.M3);
    }

    @Test
    @DisplayName("계약 enum에 없는 값은 거절한다 — 컨트롤러가 400으로 옮긴다")
    void rejectsUnknownRange() {
        assertThatThrownBy(() -> PriceWindow.Range.from("3W"))
                .isInstanceOf(IllegalArgumentException.class);
    }

    // ── 화면 만들기 ──

    @Test
    @DisplayName("★ 계산 후 잘라낸다 — 표시 첫 봉에도 거래량 기준선이 있다")
    void derivedValuesSurviveTheTrim() {
        // 122봉을 주면 3M은 뒤 62봉을 보여준다. 자르고 계산했다면 그중 앞 20봉은
        // 선행이 없어 기준선이 null이 된다 — 한 달치 급증 표시가 통째로 사라진다.
        List<PriceWindow.Bar> bars = PriceWindow.build(candles(122, 100), PriceWindow.Range.M3);

        assertThat(bars).hasSize(62);
        assertThat(bars.get(0).volumeAvg20())
                .as("표시 첫 봉의 기준선 — null이면 자르고 계산한 것이다")
                .isEqualTo(100.0);
        assertThat(bars).allSatisfy(b -> assertThat(b.volumeAvg20()).isNotNull());
    }

    @Test
    @DisplayName("★ 2W도 이동평균선이 끊기지 않는다 — 표시 10봉이 전부 선행 60봉 뒤에 있다")
    void twoWeeksStillCarryLongMovingAverage() {
        // 짧은 기간이라고 파생 값이 사라지면 2W 탭만 선 없는 차트가 된다. 그렇게 되지 않는
        // 근거는 fetchSize가 표시 구간과 무관하게 LOOKBACK을 통째로 더한다는 것 하나다 —
        // 70봉을 읽으므로 ma60의 첫 비-null(59번)이 표시 시작(60번)보다 앞선다.
        //
        // ⚠️ 봉 수를 70으로 적지 않고 fetchSize에서 받는다. 숫자를 박아 두면 "짧은 기간에는
        // 선행을 덜 읽자"는 변경이 들어와도 이 테스트가 초록으로 남는다 — 서비스는 그 함수가
        // 정한 만큼만 읽으므로, 여기도 같은 함수를 지나야 같은 것을 재는 것이다.
        int fetched = PriceWindow.fetchSize(PriceWindow.Range.W2);
        List<PriceWindow.Bar> bars = PriceWindow.build(candles(fetched, 100), PriceWindow.Range.W2);

        assertThat(bars).hasSize(10);
        assertThat(bars).allSatisfy(b -> {
            assertThat(b.ma60()).as("MA60 — 이게 null이면 2W에서 장기선이 사라진다").isEqualTo(100.0);
            assertThat(b.ma20()).isEqualTo(100.0);
            assertThat(b.volumeAvg20()).isNotNull();
        });
        assertThat(bars.get(0).date())
                .as("가장 최근 10봉이어야 한다 — 오래된 쪽이 남았으면 자르는 방향이 뒤집힌 것이다")
                .isEqualTo(DAY0.plusDays(fetched - 10));
    }

    @Test
    @DisplayName("★ 내림차순으로 줘도 결과가 같다 — findRecent가 최신순이라 그대로 넘어온다")
    void acceptsAnyInputOrder() {
        List<PriceWindow.Candle> asc = candles(122, 100);
        List<PriceWindow.Candle> desc = new ArrayList<>(asc);
        Collections.reverse(desc);

        List<PriceWindow.Bar> fromAsc = PriceWindow.build(asc, PriceWindow.Range.M3);
        List<PriceWindow.Bar> fromDesc = PriceWindow.build(desc, PriceWindow.Range.M3);

        assertThat(fromDesc).isEqualTo(fromAsc);
        assertThat(fromDesc.get(0).date())
                .as("가장 오래된 구간이 아니라 최근 62봉이어야 한다")
                .isEqualTo(DAY0.plusDays(60));
        assertThat(fromDesc.get(61).date()).isEqualTo(DAY0.plusDays(121));
    }

    @Test
    @DisplayName("급증일이 표시 구간에 그대로 실린다")
    void spikeSurvivesTheTrim() {
        List<PriceWindow.Candle> fetched = new ArrayList<>(candles(121, 100));
        fetched.add(new PriceWindow.Candle(DAY0.plusDays(121), BigDecimal.valueOf(100), 200));

        List<PriceWindow.Bar> bars = PriceWindow.build(fetched, PriceWindow.Range.M3);

        assertThat(bars.get(61).spike()).isTrue();
        assertThat(bars.get(61).volumeRatio()).isEqualTo(2.0);
        assertThat(bars.get(60).spike()).isFalse();
    }

    @Test
    @DisplayName("자료가 표시 구간보다 적으면 있는 것을 전부 준다 — 신규 상장")
    void shorterThanDisplayReturnsAll() {
        List<PriceWindow.Bar> bars = PriceWindow.build(candles(40, 100), PriceWindow.Range.M3);

        assertThat(bars).hasSize(40);
        assertThat(bars.get(0).date()).isEqualTo(DAY0);
        assertThat(bars.get(0).volumeAvg20())
                .as("선행이 없는 봉은 파생 값이 없다 — 0으로 채우지 않는다(FR-023)")
                .isNull();
    }

    @Test
    @DisplayName("★ 선행이 모자라도 표시 구간은 채운다 — 앞부분만 파생 값이 빈다")
    void shortLookbackStillFillsDisplay() {
        // 3M은 122봉을 원했지만 70봉만 있다. 봉 수를 줄이면 요청한 기간이 아니게 되므로
        // 62봉을 다 그리고, 선행 20일이 없는 앞 12봉만 기준선을 비운다(FR-010).
        List<PriceWindow.Bar> bars = PriceWindow.build(candles(70, 100), PriceWindow.Range.M3);

        assertThat(bars).hasSize(62);
        assertThat(bars.subList(0, 12))
                .as("전체 인덱스 8~19 — 선행 20거래일이 없다")
                .allSatisfy(b -> assertThat(b.volumeAvg20()).isNull());
        assertThat(bars.subList(12, 62))
                .allSatisfy(b -> assertThat(b.volumeAvg20()).isEqualTo(100.0));
    }

    @Test
    @DisplayName("seed 90거래일로도 거래량 기준선은 표시 구간 전체에 있다 — 비는 건 MA60뿐")
    void seedNinetyDaysCoversVolumeBaseline() {
        // seed가 90거래일이라 3M(122 요청)에 모자라지만, 거래량 기준선은 20봉만 앞서면 된다.
        // 표시 구간이 전체 인덱스 28~89이므로 전부 채워진다.
        // 앞부분이 비는 것은 60봉이 필요한 MA60이고, 그건 T017·T019에서 Bar에 붙는다.
        List<PriceWindow.Bar> bars = PriceWindow.build(candles(90, 100), PriceWindow.Range.M3);

        assertThat(bars).hasSize(62);
        assertThat(bars).allSatisfy(b -> assertThat(b.volumeAvg20()).isEqualTo(100.0));
    }

    @Test
    @DisplayName("★ 122봉을 읽으면 표시 첫 봉부터 MA60이 있다 — 선행 60을 더 읽는 이유")
    void ma60ReachesFirstDisplayedBar() {
        List<PriceWindow.Bar> bars = PriceWindow.build(candles(122, 100), PriceWindow.Range.M3);

        assertThat(bars.get(0).ma60())
                .as("null이면 선행 60거래일을 안 읽었거나 자르고 계산한 것이다")
                .isEqualTo(100.0);
        assertThat(bars).allSatisfy(b -> {
            assertThat(b.ma20()).isEqualTo(100.0);
            assertThat(b.ma60()).isEqualTo(100.0);
        });
    }

    @Test
    @DisplayName("seed 90거래일에서는 MA60이 앞부분에 없다 — 007 전까지의 한계")
    void ma60GapsWithNinetyDaySeed() {
        // 표시 구간은 전체 인덱스 28~89. ma60은 인덱스 59부터라 앞 31봉이 빈다.
        // 봉을 줄이는 대신 선만 안 그린다(FR-010). seed가 122봉 이상이 되면 사라지는 현상이다.
        List<PriceWindow.Bar> bars = PriceWindow.build(candles(90, 100), PriceWindow.Range.M3);

        assertThat(bars).hasSize(62);
        assertThat(bars.subList(0, 31)).allSatisfy(b -> assertThat(b.ma60()).isNull());
        assertThat(bars.subList(31, 62)).allSatisfy(b -> assertThat(b.ma60()).isEqualTo(100.0));
        assertThat(bars).allSatisfy(b -> assertThat(b.ma20()).isNotNull());
    }

    @Test
    @DisplayName("상장 60거래일 미만이면 MA60은 전 구간 null — 선을 그리지 않는다(FR-010)")
    void ma60AllNullWhenTooShort() {
        List<PriceWindow.Bar> bars = PriceWindow.build(candles(40, 100), PriceWindow.Range.M3);

        assertThat(bars).allSatisfy(b -> assertThat(b.ma60()).isNull());
    }

    @Test
    @DisplayName("빈 입력은 빈 결과 — 예외를 던지지 않는다")
    void emptyInput() {
        assertThat(PriceWindow.build(List.of(), PriceWindow.Range.M3)).isEmpty();
    }
}
