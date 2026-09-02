package com.penguinmilk.backend.scoring;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * T+1 채점의 순수 산식 (FR-019, `quickstart.md` 시나리오 5 검산식).
 *
 * <p>DB 없이 도는 부분만 여기서 굳힌다 — 캘린더·일봉이 필요한 것은 {@code ScoringEngineIT}다.
 */
class ScoringEngineTest {

    // ── 성과율 (FR-019) ───────────────────────────────────────────

    @Test
    @DisplayName("매수는 오른 만큼 양수다 — 71,000에 사서 T+1 종가 72,420이면 2%")
    void buy_scores_positive_when_price_rose() {
        assertThat(ScoringEngine.t1Return("buy", new BigDecimal("71000"), new BigDecimal("72420")))
                .isEqualByComparingTo("0.020000");
    }

    /**
     * <b>부호를 뒤집는 것이 이 산식의 요점이다.</b> 73,500에 팔고 종가가 72,420으로 내렸으면
     * 잘 판 것이다. 뒤집지 않으면 손실을 피한 매도가 마이너스로 기록되고 성적표가 거짓말을 한다.
     */
    @Test
    @DisplayName("매도는 내린 만큼 양수다 — 73,500에 팔고 종가 72,420이면 +1.4694%")
    void sell_scores_positive_when_price_fell() {
        assertThat(ScoringEngine.t1Return("sell", new BigDecimal("73500"), new BigDecimal("72420")))
                .isEqualByComparingTo("0.014694");
    }

    @Test
    @DisplayName("매도 후 올랐으면 음수다 — 너무 일찍 팔았다")
    void sell_scores_negative_when_price_rose() {
        assertThat(ScoringEngine.t1Return("sell", new BigDecimal("71000"), new BigDecimal("72420")))
                .isEqualByComparingTo("-0.020000");
    }

    @Test
    @DisplayName("종가가 체결가와 같으면 0이다 — 잘한 것도 못한 것도 아니다")
    void flat_close_scores_zero() {
        assertThat(ScoringEngine.t1Return("buy", new BigDecimal("71000"), new BigDecimal("71000")))
                .isEqualByComparingTo("0");
        assertThat(ScoringEngine.t1Return("sell", new BigDecimal("71000"), new BigDecimal("71000")))
                .isEqualByComparingTo("0");
    }

    @Test
    @DisplayName("소수 6자리로 자른다 — orders.score_return NUMERIC(9,6)에 그대로 들어간다")
    void return_has_six_decimals() {
        // 180.50 → 183.27: 0.015346260... → 6자리 HALF_UP
        assertThat(ScoringEngine.t1Return("buy", new BigDecimal("180.50"), new BigDecimal("183.27")))
                .isEqualByComparingTo("0.015346");
    }

    // ── 시장의 날짜 (Edge "미국 장 자정 넘김") ─────────────────────

    /**
     * 한국 시간으로 자르면 미국 주문의 T+1이 하루 밀린다. 시장의 날짜는 시장의 시간대로만
     * 정의된다 — 이 한 줄이 틀리면 미국 주문 전부가 잘못된 종가로 채점된다.
     */
    @Test
    @DisplayName("미국 장은 뉴욕 날짜로 센다 — KST 9월 9일 05:00 체결은 뉴욕 9월 8일이다")
    void us_orders_use_new_york_date() {
        OffsetDateTime kstEarlyMorning = OffsetDateTime.parse("2026-09-09T05:00:00+09:00");

        assertThat(ScoringEngine.marketDate("US", kstEarlyMorning)).isEqualTo("2026-09-08");
        assertThat(ScoringEngine.marketDate("KR", kstEarlyMorning))
                .as("같은 순간이지만 국내 장에서는 9일이다")
                .isEqualTo("2026-09-09");
    }

    @Test
    @DisplayName("미국 장중(KST 23:00 = ET 10:00)은 같은 날이다")
    void us_trading_hours_map_to_the_same_day() {
        assertThat(ScoringEngine.marketDate("US", OffsetDateTime.parse("2026-09-08T23:00:00+09:00")))
                .isEqualTo("2026-09-08");
    }

    @Test
    @DisplayName("모르는 시장은 조용히 넘기지 않는다 — 시간대 없이 채점하면 날짜가 틀린다")
    void unknown_market_fails_loudly() {
        assertThatThrownBy(() -> ScoringEngine.marketDate("JP", OffsetDateTime.now()))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("JP");
    }
}
