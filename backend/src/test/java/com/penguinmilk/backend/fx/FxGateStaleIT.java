package com.penguinmilk.backend.fx;

import static org.assertj.core.api.Assertions.assertThat;

import com.penguinmilk.backend.support.MutableClock;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * T049 (R-04) — 게이트가 <b>실제 market_calendar</b>를 보고 기준 거래일을 고르는지.
 *
 * <p>{@link FxStaleRuleTest}는 판정 규칙만 본다(기준일을 인자로 받는다). 여기서는 그 위 조립부,
 * 즉 "오늘이 거래일인가 · 11시를 지났는가 · 아니면 직전 거래일은 언제인가"를 seed 달력으로 확인한다.
 * 시계를 고정하지 않으면 주말·공휴일 동작이 "그날 실행하면 통과"가 되어 검증이 아니다.
 *
 * <p>시계는 003이 만든 {@link MutableClock}을 그대로 쓴다 —
 * {@code ClockConfig.systemClock()}이 {@code @ConditionalOnMissingBean}이라 이쪽이 이긴다.
 *
 * <p>기준 달력(seed 2026): 8/28 금 거래일 · 8/29 토 · 8/30 일 · 8/31 월 거래일 · 9/1 화 거래일.
 */
@SpringBootTest
class FxGateStaleIT extends PostgresRedisContainers {

    @TestConfiguration
    static class FxClockConfig {

        @Bean
        @Primary
        MutableClock clock() {
            return MutableClock.at("2026-09-01T11:00:00+09:00");
        }
    }

    @Autowired
    private FxGate fxGate;

    @Autowired
    private MutableClock clock;

    @Autowired
    private StringRedisTemplate redis;

    @Autowired
    private JdbcTemplate jdbc;

    private List<Map<String, Object>> originalRates;

    @BeforeEach
    void captureAndClear() {
        originalRates = jdbc.queryForList("select as_of, rate, source from fx_rate");
        clearKeys();
    }

    @AfterEach
    void restore() {
        jdbc.update("delete from fx_rate");
        for (Map<String, Object> row : originalRates) {
            jdbc.update("insert into fx_rate (as_of, rate, source) values (?, ?, ?)",
                    row.get("as_of"), row.get("rate"), row.get("source"));
        }
        clearKeys();
    }

    private void clearKeys() {
        redis.delete(List.of(FxCacheWarmer.KEY_CURRENT, FxCacheWarmer.KEY_LAST));
    }

    /** 고시일의 11:00 KST를 fx_rate에 넣는다. */
    private void quotationOn(String tradingDay) {
        jdbc.update("delete from fx_rate");
        jdbc.update("insert into fx_rate (as_of, rate, source) values (?, ?, 'test')",
                java.sql.Timestamp.from(
                        FxStaleRule.expectedQuotation(LocalDate.parse(tradingDay)).toInstant()),
                new BigDecimal("1384.2000"));
        clearKeys();
    }

    /** 토요일 오후 — 기대 고시는 금요일 것이므로 금요일 값은 지연이 아니다(FR-020, 별도 안내 없음). */
    @Test
    void fridayQuotationOnSaturday_isNotStale() {
        quotationOn("2026-08-28");
        clock.set("2026-08-29T14:30:00+09:00");

        assertThat(fxGate.getUsdKrwRate().stale()).isFalse();
    }

    /** 일요일도 마찬가지 — 그 사이 거래일이 없었다. */
    @Test
    void fridayQuotationOnSunday_isNotStale() {
        quotationOn("2026-08-28");
        clock.set("2026-08-30T09:00:00+09:00");

        assertThat(fxGate.getUsdKrwRate().stale()).isFalse();
    }

    /** 거래일 11:00을 지났는데 고시가 어제 것이면 지연이다. */
    @Test
    void yesterdayQuotationAfterElevenOnTradingDay_isStale() {
        quotationOn("2026-08-31");
        clock.set("2026-09-01T11:30:00+09:00");

        assertThat(fxGate.getUsdKrwRate().stale()).isTrue();
    }

    /** 같은 거래일이라도 11:00 전이면 아직 오늘 고시를 기대하지 않는다 — 어제 값이 정상이다. */
    @Test
    void yesterdayQuotationBeforeElevenOnTradingDay_isNotStale() {
        quotationOn("2026-08-31");
        clock.set("2026-09-01T10:00:00+09:00");

        assertThat(fxGate.getUsdKrwRate().stale()).isFalse();
    }

    /** 오늘 11:00 고시가 들어오면 즉시 정상으로 바뀐다 — 경계값(같은 시각)도 지연이 아니다. */
    @Test
    void todayQuotationRightAfterEleven_isNotStale() {
        quotationOn("2026-09-01");
        clock.set("2026-09-01T11:00:00+09:00");

        assertThat(fxGate.getUsdKrwRate().stale()).isFalse();
    }

    /** 연휴로 며칠 묵어도 그 사이 거래일이 없었으면 정상 — 나이 기준이 아니라는 증거. */
    @Test
    void quotationBeforeChuseokHoliday_isNotStaleDuringIt() {
        quotationOn("2026-09-23");                        // 추석 9/24·9/25 직전 거래일
        clock.set("2026-09-25T15:00:00+09:00");           // 연휴 한복판

        assertThat(fxGate.getUsdKrwRate().stale()).isFalse();
    }
}
