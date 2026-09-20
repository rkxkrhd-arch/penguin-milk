package com.penguinmilk.backend.fx;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import io.micrometer.core.instrument.MeterRegistry;
import java.math.BigDecimal;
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

    // ── as-of (009 FR-039 · S5·S7) ────────────────────────────────

    private void insertDbRate(BigDecimal rate, OffsetDateTime asOf) {
        jdbc.update("insert into fx_rate (as_of, rate, source) values (?, ?, 'test')",
                java.sql.Timestamp.from(asOf.toInstant()), rate);
    }

    /**
     * 1차는 {@code at}을 무시했고 그 사실이 여기 {@code atArgumentIsIgnored}로 굳어 있었다.
     * 009가 그 계약을 뒤집는다 — {@code at}을 주면 <b>그 시점 이하의 최신 고시</b>가 나온다.
     * 2020년 3월 플레이를 오늘 환율로 환산하면 안 된다(FR-039).
     */
    @Test
    void atArgumentSelectsTheLatestQuoteOnOrBefore() {
        OffsetDateTime march13 = OffsetDateTime.parse("2020-03-13T11:00:00+09:00");
        OffsetDateTime march20 = OffsetDateTime.parse("2020-03-20T11:00:00+09:00");
        jdbc.update("delete from fx_rate");
        insertDbRate(new BigDecimal("1250.0000"), march13);
        insertDbRate(new BigDecimal("1280.0000"), march20);
        insertDbRate(DB_RATE, farFuture());

        FxQuote asOf = fxGate.getUsdKrwRate(
                OffsetDateTime.parse("2020-03-16T00:00:00+09:00").toInstant());

        assertThat(asOf.rate()).as("3/16 기준이면 3/13 고시다 — 3/20은 아직 없다").isEqualByComparingTo("1250.0000");
        assertThat(asOf.asOf()).isEqualTo(march13);
        assertThat(asOf.stale()).as("과거 시점의 최신 고시는 정의상 그 시점 값이다").isFalse();

        // 종료일 당일 고시는 그 주차 것이다 — `<`가 아니라 `<=`
        assertThat(fxGate.getUsdKrwRate(march20.toInstant()).rate()).isEqualByComparingTo("1280.0000");

        // 무인자 호출은 그대로 지금 환율이다 (FR-050 — 1차 동작 불변)
        assertThat(fxGate.getUsdKrwRate().rate()).isEqualByComparingTo(DB_RATE);
    }

    /** 그 시점 이전에 고시가 하나도 없으면 오늘 값으로 대신하지 않고 실패한다(fail-closed). */
    @Test
    void atBeforeAnyQuote_throwsFxUnavailable() {
        putDbRate(DB_RATE, farFuture());
        redis.opsForValue().set(FxCacheWarmer.KEY_LAST, serialized(CACHED_RATE, farFuture()));

        assertThatThrownBy(() -> fxGate.getUsdKrwRate(Instant.parse("2010-01-01T00:00:00Z")))
                .isInstanceOf(FxUnavailableException.class);
    }

    /** as-of는 캐시를 읽지도 채우지도 않는다 — 캐시 두 칸은 "지금" 값이다. */
    @Test
    void atDoesNotTouchTheCache() {
        OffsetDateTime past = OffsetDateTime.parse("2020-03-13T11:00:00+09:00");
        putDbRate(new BigDecimal("1250.0000"), past);
        redis.opsForValue().set(FxCacheWarmer.KEY_CURRENT, serialized(CACHED_RATE, farFuture()));

        FxQuote asOf = fxGate.getUsdKrwRate(past.plusDays(3).toInstant());

        assertThat(asOf.rate()).isEqualByComparingTo("1250.0000");
        assertThat(redis.opsForValue().get(FxCacheWarmer.KEY_CURRENT))
                .as("캐시가 과거 값으로 덮이면 다음 실시간 호출이 2020년 환율을 읽는다")
                .isEqualTo(serialized(CACHED_RATE, farFuture()));
        assertThat(redis.opsForValue().get(FxCacheWarmer.KEY_LAST)).isNull();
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
