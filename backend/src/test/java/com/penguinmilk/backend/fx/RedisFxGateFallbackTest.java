package com.penguinmilk.backend.fx;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.penguinmilk.backend.common.observability.Metrics;
import com.penguinmilk.backend.market.MarketCalendar;
import com.penguinmilk.backend.market.MarketCalendarRepository;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.data.redis.RedisConnectionFailureException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;

/**
 * R-03의 계층이 <b>장애를 견디기 위해</b> 나뉘어 있다는 것을 검사한다.
 * {@code fx:usdkrw:last}에 TTL을 두지 않은 이유가 "DB까지 죽어도 마지막 값을 낸다"이므로,
 * 각 계층의 실패는 다음 계층으로 넘어가야 한다. 넘어가지 않으면 2단 캐시는 장식이 되고
 * 계약에 없는 500 INTERNAL이 나간다.
 *
 * <p>실제 컨테이너로는 DB·Redis를 마음대로 죽일 수 없어 저장소 예외를 목으로 재현한다.
 */
class RedisFxGateFallbackTest {

    private static final BigDecimal CACHED_RATE = new BigDecimal("1111.1100");
    private static final BigDecimal DB_RATE = new BigDecimal("2222.2200");

    /** 2026-09-01(화, 거래일) 14:00 KST — 오늘 11시 고시가 이미 나왔어야 하는 시각. */
    private static final Clock CLOCK =
            Clock.fixed(Instant.parse("2026-09-01T05:00:00Z"), FxStaleRule.KST);

    private final StringRedisTemplate redis = mock(StringRedisTemplate.class);
    private final ValueOperations<String, String> valueOps = mock(ValueOperations.class);
    private final FxRateRepository fxRateRepository = mock(FxRateRepository.class);
    private final MarketCalendarRepository marketCalendarRepository = mock(MarketCalendarRepository.class);

    private RedisFxGate gate;

    @BeforeEach
    void setUp() {
        when(redis.opsForValue()).thenReturn(valueOps);
        gate = new RedisFxGate(redis, fxRateRepository, marketCalendarRepository,
                new Metrics(new SimpleMeterRegistry()), CLOCK);
        // 달력은 기본적으로 정상 — 오늘(9/1)은 거래일, 직전 거래일은 8/31
        calendarHasToday(true);
        when(marketCalendarRepository.findLatestTradingDayOnOrBefore(anyString(), any()))
                .thenReturn(Optional.of(LocalDate.parse("2026-08-31")));
    }

    /** 오늘 달력 행이 있는 상태. 없으면 "모른다"가 되어 지연으로 판정된다. */
    private void calendarHasToday(boolean tradingDay) {
        MarketCalendar today = mock(MarketCalendar.class);
        when(today.isTradingDay()).thenReturn(tradingDay);
        when(marketCalendarRepository.findByMarketAndCalDate(anyString(), any()))
                .thenReturn(Optional.of(today));
    }

    private static String serialized(BigDecimal rate, OffsetDateTime asOf) {
        return rate.toPlainString() + "|" + asOf.toInstant().getEpochSecond();
    }

    private static OffsetDateTime recentQuotation() {
        return FxStaleRule.expectedQuotation(LocalDate.parse("2026-08-31"));
    }

    private void cacheHas(String key, String value) {
        when(valueOps.get(key)).thenReturn(value);
    }

    private void dbIsDown() {
        when(fxRateRepository.findTopByOrderByAsOfDesc())
                .thenThrow(new DataAccessResourceFailureException("db down"));
    }

    /** DB가 죽어도 캐시에 값이 있으면 그대로 답한다 — 지금까지는 여기서 500이 났다. */
    @Test
    void dbOutageWithWarmCache_stillServes() {
        cacheHas(FxCacheWarmer.KEY_CURRENT, serialized(CACHED_RATE, recentQuotation()));
        dbIsDown();

        FxQuote quote = gate.getUsdKrwRate();

        assertThat(quote.rate()).isEqualByComparingTo(CACHED_RATE);
    }

    /** DB가 죽고 current도 없으면 마지막 성공값으로 간다 — TTL 없는 키를 둔 목적 그 자체다. */
    @Test
    void dbOutageWithOnlyLastKey_servesLastAsStale() {
        cacheHas(FxCacheWarmer.KEY_LAST, serialized(CACHED_RATE, recentQuotation()));
        dbIsDown();

        FxQuote quote = gate.getUsdKrwRate();

        assertThat(quote.rate()).isEqualByComparingTo(CACHED_RATE);
        assertThat(quote.stale()).as("최신인지 확인할 방법이 없다").isTrue();
    }

    /** 어느 계층도 답하지 못할 때만 503 — 500이 아니라 계약상의 FX_UNAVAILABLE이어야 한다. */
    @Test
    void dbOutageWithEmptyCache_throwsFxUnavailableNotInternal() {
        dbIsDown();

        assertThatThrownBy(() -> gate.getUsdKrwRate())
                .isInstanceOf(FxUnavailableException.class);
    }

    /** 달력을 못 읽으면 값은 주되 지연으로 표시한다 — 최신인지 확인할 수 없기 때문. */
    @Test
    void calendarOutage_servesValueMarkedStale() {
        cacheHas(FxCacheWarmer.KEY_CURRENT, serialized(CACHED_RATE, recentQuotation()));
        when(marketCalendarRepository.findByMarketAndCalDate(anyString(), any()))
                .thenThrow(new DataAccessResourceFailureException("db down"));

        FxQuote quote = gate.getUsdKrwRate();

        assertThat(quote.rate()).isEqualByComparingTo(CACHED_RATE);
        assertThat(quote.stale()).isTrue();
    }

    /**
     * 달력이 오늘까지 안 채워졌으면 최신이라고 단정하지 않는다.
     * 007 수집기가 달력을 못 늘리면 몇 달 묵은 고시가 계속 정상으로 보일 수 있다 —
     * seed 달력은 주말·공휴일에도 행을 두므로 행이 없다는 건 "쉬는 날"이 아니라 "모른다"는 뜻이다.
     */
    @Test
    void calendarMissingToday_marksStale() {
        when(marketCalendarRepository.findByMarketAndCalDate(anyString(), any()))
                .thenReturn(Optional.empty());
        cacheHas(FxCacheWarmer.KEY_CURRENT, serialized(CACHED_RATE, recentQuotation()));

        FxQuote quote = gate.getUsdKrwRate();

        assertThat(quote.rate()).as("값은 준다").isEqualByComparingTo(CACHED_RATE);
        assertThat(quote.stale()).as("판정할 수 없으면 지연").isTrue();
    }

    /** 기준 삼을 직전 거래일조차 없으면 역시 판정 불가다. */
    @Test
    void noPriorTradingDay_marksStale() {
        calendarHasToday(false);   // 오늘은 비거래일
        when(marketCalendarRepository.findLatestTradingDayOnOrBefore(anyString(), any()))
                .thenReturn(Optional.empty());
        cacheHas(FxCacheWarmer.KEY_CURRENT, serialized(CACHED_RATE, recentQuotation()));

        assertThat(gate.getUsdKrwRate().stale()).isTrue();
    }

    /** 손상된 캐시 값 하나가 환율 API 전체를 죽이면 안 된다 — 캐시 미스로 보고 DB로 간다. */
    @Test
    void corruptedCurrentValue_fallsThroughToDb() {
        cacheHas(FxCacheWarmer.KEY_CURRENT, "쓰레기값");
        when(fxRateRepository.findTopByOrderByAsOfDesc()).thenReturn(Optional.empty());
        cacheHas(FxCacheWarmer.KEY_LAST, serialized(CACHED_RATE, recentQuotation()));

        FxQuote quote = gate.getUsdKrwRate();

        assertThat(quote.rate()).isEqualByComparingTo(CACHED_RATE);
    }

    @Test
    void corruptedValuesEverywhere_throwFxUnavailable() {
        cacheHas(FxCacheWarmer.KEY_CURRENT, "1384.20");        // 구분자 없음
        cacheHas(FxCacheWarmer.KEY_LAST, "abc|xyz");           // 숫자가 아님
        when(fxRateRepository.findTopByOrderByAsOfDesc()).thenReturn(Optional.empty());

        assertThatThrownBy(() -> gate.getUsdKrwRate())
                .isInstanceOf(FxUnavailableException.class);
    }

    /** Redis가 죽어도 DB가 살아 있으면 답한다 — 캐시 쓰기 실패가 요청을 죽이지 않는다. */
    @Test
    void redisOutageWithHealthyDb_stillServes() {
        when(valueOps.get(anyString())).thenThrow(new RedisConnectionFailureException("redis down"));
        FxRate row = mock(FxRate.class);
        when(row.getRate()).thenReturn(DB_RATE);
        when(row.getAsOf()).thenReturn(recentQuotation());
        when(fxRateRepository.findTopByOrderByAsOfDesc()).thenReturn(Optional.of(row));
        doThrow(new RedisConnectionFailureException("redis down"))
                .when(valueOps).set(anyString(), anyString(), any(Duration.class));

        FxQuote quote = gate.getUsdKrwRate();

        assertThat(quote.rate()).isEqualByComparingTo(DB_RATE);
    }
}
