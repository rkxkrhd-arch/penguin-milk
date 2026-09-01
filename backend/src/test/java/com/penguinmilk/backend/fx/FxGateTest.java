package com.penguinmilk.backend.fx;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import io.micrometer.core.instrument.MeterRegistry;
import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * T049 (R-03) — 환율 게이트의 캐시 계층. Redis → fx_rate → fx:usdkrw:last → 503.
 * 서빙 경로가 외부 API를 부르지 않는다는 것이 전제라, 여기서 다루는 원천은 DB와 Redis 둘뿐이다.
 * 날짜 경계에 걸린 stale 판정 규칙 자체는 FxStaleRuleTest가 본다 —
 * 여기서는 어느 시점에 돌려도 결론이 같은 극단값(먼 과거·먼 미래)만 쓴다.
 *
 * <p>fx_rate와 fx: 키는 컨테이너를 공유하는 다른 IT도 읽으므로 매번 원래대로 되돌린다.
 */
@SpringBootTest
class FxGateTest extends PostgresRedisContainers {

    private static final BigDecimal CACHED_RATE = new BigDecimal("1111.1100");
    private static final BigDecimal DB_RATE = new BigDecimal("2222.2200");

    @Autowired
    private FxGate fxGate;

    @Autowired
    private StringRedisTemplate redis;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private MeterRegistry registry;

    private List<Map<String, Object>> originalRows;

    @BeforeEach
    void captureAndClear() {
        originalRows = jdbc.queryForList("select as_of, rate, source from fx_rate");
        clearKeys();
    }

    @AfterEach
    void restore() {
        jdbc.update("delete from fx_rate");
        for (Map<String, Object> row : originalRows) {
            jdbc.update("insert into fx_rate (as_of, rate, source) values (?, ?, ?)",
                    row.get("as_of"), row.get("rate"), row.get("source"));
        }
        clearKeys();
    }

    private void clearKeys() {
        redis.delete(List.of(FxCacheWarmer.KEY_CURRENT, FxCacheWarmer.KEY_LAST));
    }

    /** 어느 시점에 돌려도 기대 고시 시각보다 확실히 이른 값 → 항상 stale. */
    private static OffsetDateTime farPast() {
        return OffsetDateTime.parse("2020-01-02T11:00:00+09:00");
    }

    /** 어느 시점에 돌려도 기대 고시 시각보다 확실히 늦은 값 → 항상 정상. */
    private static OffsetDateTime farFuture() {
        return OffsetDateTime.now(FxStaleRule.KST).plusDays(10);
    }

    private static String serialized(BigDecimal rate, OffsetDateTime asOf) {
        return rate.toPlainString() + "|" + asOf.toInstant().getEpochSecond();
    }

    private void putDbRate(BigDecimal rate, OffsetDateTime asOf) {
        jdbc.update("delete from fx_rate");
        jdbc.update("insert into fx_rate (as_of, rate, source) values (?, ?, 'test')",
                java.sql.Timestamp.from(asOf.toInstant()), rate);
    }

    private double counter(String result) {
        return registry.get("fx_cache_hit_total").tag("result", result).counter().count();
    }

    /** 캐시가 있으면 DB를 보지 않는다 — fx_rate를 비워도 값이 나오는 것이 증거. */
    @Test
    void cacheHit_servesFromRedisWithoutTouchingDb() {
        jdbc.update("delete from fx_rate");
        redis.opsForValue().set(FxCacheWarmer.KEY_CURRENT, serialized(CACHED_RATE, farFuture()));
        double before = counter("hit");

        FxQuote quote = fxGate.getUsdKrwRate();

        assertThat(quote.rate()).isEqualByComparingTo(CACHED_RATE);
        assertThat(quote.stale()).isFalse();
        assertThat(counter("hit")).isEqualTo(before + 1);
    }

    /** 캐시가 비면 fx_rate 최신 1행을 읽고 두 키를 채운다 — current는 1시간, last는 TTL 없음. */
    @Test
    void cacheMiss_readsDbAndFillsBothKeys() {
        putDbRate(DB_RATE, farFuture());
        double before = counter("miss");

        FxQuote quote = fxGate.getUsdKrwRate();

        assertThat(quote.rate()).isEqualByComparingTo(DB_RATE);
        assertThat(quote.stale()).isFalse();
        assertThat(counter("miss")).isEqualTo(before + 1);

        assertThat(redis.opsForValue().get(FxCacheWarmer.KEY_CURRENT)).isNotNull();
        assertThat(redis.getExpire(FxCacheWarmer.KEY_CURRENT))
                .isBetween(3500L, 3600L);
        assertThat(redis.opsForValue().get(FxCacheWarmer.KEY_LAST)).isNotNull();
        assertThat(redis.getExpire(FxCacheWarmer.KEY_LAST)).isEqualTo(-1L);   // TTL 없음
    }

    /** DB가 비고 마지막 값만 남았으면 지연으로 알린다 — 기대 고시 시각을 확인할 길이 없다. */
    @Test
    void dbEmptyWithLastKey_returnsStale() {
        jdbc.update("delete from fx_rate");
        redis.opsForValue().set(FxCacheWarmer.KEY_LAST, serialized(CACHED_RATE, farFuture()));
        double before = counter("last");

        FxQuote quote = fxGate.getUsdKrwRate();

        assertThat(quote.rate()).isEqualByComparingTo(CACHED_RATE);
        assertThat(quote.stale()).isTrue();
        assertThat(counter("last")).isEqualTo(before + 1);
    }

    /** 성공값이 한 번도 없는 상태만 미국 매매를 막는다(clarify Q4) — stale과 구분되는 유일한 차단 사유. */
    @Test
    void nothingAnywhere_throwsFxUnavailable() {
        jdbc.update("delete from fx_rate");

        assertThatThrownBy(() -> fxGate.getUsdKrwRate())
                .isInstanceOf(FxUnavailableException.class)
                .isInstanceOfSatisfying(CustomError.class, error -> {
                    assertThat(error.code()).isEqualTo(ErrorCode.FX_UNAVAILABLE);
                    assertThat(error.code().httpStatus().value()).isEqualTo(503);
                    assertThat(error.retryable()).isTrue();
                });
    }

    /** 고시가 기대 시각보다 이르면 지연이다 — 캐시 히트에서도 다시 판정한다. */
    @Test
    void staleIsJudgedOnRead_evenOnCacheHit() {
        jdbc.update("delete from fx_rate");
        redis.opsForValue().set(FxCacheWarmer.KEY_CURRENT, serialized(CACHED_RATE, farPast()));

        assertThat(fxGate.getUsdKrwRate().stale()).isTrue();
    }

    /** at은 2차 리플레이 대비로 열어 둔 자리 — 1차는 무시한다(헌법 VI). */
    @Test
    void atArgumentIsIgnored() {
        putDbRate(DB_RATE, farFuture());

        FxQuote withoutAt = fxGate.getUsdKrwRate();
        FxQuote withPastAt = fxGate.getUsdKrwRate(Instant.now().minus(Duration.ofDays(365)));

        assertThat(withPastAt.rate()).isEqualByComparingTo(withoutAt.rate());
        assertThat(withPastAt.asOf()).isEqualTo(withoutAt.asOf());
    }

    /** 1시간 안에는 모든 호출이 같은 rate·asOf를 본다(FR-018) — 그 사이 DB가 바뀌어도. */
    @Test
    void withinCacheWindow_everyCallSeesTheSameValue() {
        putDbRate(DB_RATE, farFuture());
        FxQuote first = fxGate.getUsdKrwRate();

        putDbRate(new BigDecimal("9999.9900"), farFuture());
        FxQuote second = fxGate.getUsdKrwRate();

        assertThat(second.rate()).isEqualByComparingTo(first.rate());
        assertThat(second.asOf()).isEqualTo(first.asOf());
    }
}
