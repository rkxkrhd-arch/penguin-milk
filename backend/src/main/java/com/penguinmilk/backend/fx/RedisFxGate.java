package com.penguinmilk.backend.fx;

import com.penguinmilk.backend.common.config.Constants;
import com.penguinmilk.backend.common.observability.Metrics;
import com.penguinmilk.backend.market.MarketCalendar;
import com.penguinmilk.backend.market.MarketCalendarRepository;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZonedDateTime;
import java.time.temporal.ChronoUnit;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.lang.Nullable;
import org.springframework.stereotype.Service;

/**
 * 환율 단일 통과 지점(헌법 III, R-03) — Redis 2단 + fx_rate 테이블. 서빙 경로는 외부 API를 부르지 않는다.
 * <pre>
 *   GET fx:usdkrw (TTL 1h)  hit  → 그대로
 *   miss → fx_rate 최신 1행  있음 → SET fx:usdkrw EX 3600 + SET fx:usdkrw:last → 반환
 *                            없음 → GET fx:usdkrw:last  있음 → stale=true
 *                                                       없음 → FxUnavailable(503, 미국 매매 차단)
 * </pre>
 * 수출입은행 호출은 007 수집기가 하고 fx_rate에 적재한다.
 *
 * <p><b>계층이 나뉜 이유는 장애를 견디기 위해서다.</b> {@code fx:usdkrw:last}에 TTL이 없는 것도
 * "DB까지 죽어도 마지막 값을 낸다"는 목적이고, 그렇다면 각 계층의 <b>실패도 다음 계층으로 넘어가야</b> 한다.
 * 그래서 이 클래스는 저장소 예외를 삼킨다 — 에러 출구를 하나로 두는 규칙(R-06)을 어기는 게 아니라,
 * 폴백 자체가 이 서비스의 계약이기 때문이다. 삼킨 실패는 경고 로그로 남기고,
 * 어느 계층도 답하지 못할 때만 {@link FxUnavailableException}(503, 재시도 가능)을 던진다.
 *
 * <p>stale은 저장하지 않고 읽는 시점에 판정한다(R-04, data-model). 캐시 히트에서도 다시 판정한다:
 * 캐시는 1시간까지 살아 있어서, 그 사이 고시 시각을 넘기면 같은 값이라도 지연으로 바뀐다.
 */
@Service
public class RedisFxGate implements FxGate {

    private static final Logger log = LoggerFactory.getLogger(RedisFxGate.class);

    private final StringRedisTemplate redis;
    private final FxRateRepository fxRateRepository;
    private final MarketCalendarRepository marketCalendarRepository;
    private final Metrics metrics;
    private final Clock clock;

    public RedisFxGate(StringRedisTemplate redis, FxRateRepository fxRateRepository,
            MarketCalendarRepository marketCalendarRepository, Metrics metrics, Clock clock) {
        this.redis = redis;
        this.fxRateRepository = fxRateRepository;
        this.marketCalendarRepository = marketCalendarRepository;
        this.metrics = metrics;
        this.clock = clock;
    }

    /**
     * {@code at}이 있으면 <b>그 시점 이하의 최신 고시</b>다(009 FR-039 · S5). 없으면 지금 환율 —
     * 캐시 → fx_rate 최신 → 마지막 성공값 순이다.
     */
    @Override
    public FxQuote getUsdKrwRate(@Nullable Instant at) {
        if (at != null) {
            return asOf(at);
        }
        Snapshot cached = read(FxCacheWarmer.KEY_CURRENT);
        if (cached != null) {
            metrics.fxCacheHit();
            return judge(cached);
        }

        Optional<FxRate> latest = latestRate();
        if (latest.isPresent()) {
            metrics.fxCacheMiss();
            Snapshot snapshot = new Snapshot(latest.get().getRate(), latest.get().getAsOf());
            cache(snapshot);
            return judge(snapshot);
        }

        Snapshot last = read(FxCacheWarmer.KEY_LAST);
        if (last != null) {
            // fx_rate가 비었거나 DB가 죽은 상태 — 기대 고시 시각을 확인할 길이 없으니 지연으로 알린다.
            metrics.fxCacheLast();
            return new FxQuote(last.rate(), last.asOf(), true);
        }

        throw new FxUnavailableException();
    }

    /**
     * as-of 조회 — 캐시를 <b>거치지 않는다</b>. 캐시 두 칸은 "지금" 값이라 과거 시점의 답이 될 수
     * 없고, 채워 넣으면 다음 실시간 호출이 2020년 환율을 읽는다.
     *
     * <p><b>없으면 503이다.</b> 마지막 성공값 계층으로 넘어가지 않는다 — 그 값은 오늘 환율이라
     * 세션의 환산에 쓰면 FR-039가 막으려는 바로 그 사고다. 빈 결과로 대체하지 않고 실패한다
     * (FR-036 fail-closed와 같은 정책). US1이 2016-08부터 환율을 소급 적재하므로 확정 창 안에서
     * 여기까지 오는 일은 원천 결손이고, 그것은 조용히 지나갈 일이 아니다.
     *
     * <p>{@code stale}은 {@code false}다. 지연 판정은 "기대 고시 시각을 지났는가"인데 과거 시점의
     * 최신 고시는 정의상 그 시점의 값이다.
     */
    private FxQuote asOf(Instant at) {
        Optional<FxRate> found;
        try {
            found = fxRateRepository.findTopByAsOfLessThanEqualOrderByAsOfDesc(
                    at.atZone(FxStaleRule.KST).toOffsetDateTime());
        } catch (DataAccessException ex) {
            log.warn("fx_rate as-of 조회 실패 — 오늘 환율로 대신하지 않는다: at={}", at, ex);
            throw new FxUnavailableException();
        }
        FxRate rate = found.orElseThrow(FxUnavailableException::new);
        Snapshot snapshot = new Snapshot(rate.getRate(), rate.getAsOf());
        return new FxQuote(snapshot.rate(), snapshot.asOf(), false);
    }

    /**
     * 캐시 한 칸을 읽는다. 없음·손상·Redis 장애를 전부 "이 계층은 답하지 못함"으로 취급해 null을 준다 —
     * 손상된 값 하나가 환율 API 전체를 500으로 만들면 안 된다.
     */
    private Snapshot read(String key) {
        String raw;
        try {
            raw = redis.opsForValue().get(key);
        } catch (DataAccessException ex) {
            log.warn("환율 캐시를 읽지 못했다 — 다음 계층으로 넘어간다: key={}", key, ex);
            return null;
        }
        if (raw == null) {
            return null;
        }
        try {
            return parse(raw);
        } catch (RuntimeException ex) {
            log.warn("환율 캐시 값이 손상됐다 — 캐시 미스로 취급한다: key={} value={}", key, raw, ex);
            return null;
        }
    }

    /** fx_rate 최신 1행. DB가 죽으면 비어 있는 것으로 보고 마지막 성공값 계층으로 넘긴다. */
    private Optional<FxRate> latestRate() {
        try {
            return fxRateRepository.findTopByOrderByAsOfDesc();
        } catch (DataAccessException ex) {
            log.warn("fx_rate를 읽지 못했다 — 마지막 성공값으로 넘어간다", ex);
            return Optional.empty();
        }
    }

    /** 캐시 채우기 실패는 요청을 실패시키지 않는다 — 값은 이미 손에 있다. */
    private void cache(Snapshot snapshot) {
        String value = snapshot.serialize();
        try {
            redis.opsForValue().set(FxCacheWarmer.KEY_CURRENT, value,
                    Duration.ofSeconds(Constants.FX_CACHE_TTL_SECONDS));
            redis.opsForValue().set(FxCacheWarmer.KEY_LAST, value);
        } catch (DataAccessException ex) {
            log.warn("환율 캐시를 채우지 못했다 — 이번 요청은 DB 값으로 응답한다", ex);
        }
    }

    private FxQuote judge(Snapshot snapshot) {
        return new FxQuote(snapshot.rate(), snapshot.asOf(), isStale(snapshot.asOf()));
    }

    /**
     * 기대 고시 시각은 가장 최근 거래일 11:00 KST — 오늘이 거래일이고 11:00을 지났으면 오늘,
     * 아니면 직전 거래일(R-04).
     *
     * <p>판정할 수 없으면 <b>지연이라고 본다</b>. 세 경우가 있다: 달력을 읽지 못함(DB 장애),
     * 오늘 행이 아예 없음(달력이 거기까지 안 채워짐), 기준 삼을 직전 거래일이 없음.
     * seed 달력은 주말·공휴일에도 행을 두고 is_trading_day로 구분하므로, 행이 없다는 것은
     * "쉬는 날"이 아니라 "모른다"는 뜻이다. 모르는 채로 최신이라고 단정하면 몇 달 묵은 고시가
     * 정상으로 표시된다 — 007 수집기가 달력을 못 늘린 상황이 그렇다.
     */
    private boolean isStale(OffsetDateTime asOf) {
        ZonedDateTime nowKst = ZonedDateTime.now(clock).withZoneSameInstant(FxStaleRule.KST);
        LocalDate today = nowKst.toLocalDate();
        try {
            Optional<MarketCalendar> todayRow = marketCalendarRepository
                    .findByMarketAndCalDate(FxStaleRule.CALENDAR_MARKET, today);
            if (todayRow.isEmpty()) {
                log.warn("거래일 달력에 {} 행이 없다 — 지연으로 표시한다", today);
                return true;
            }
            Optional<LocalDate> base = FxStaleRule.quotedToday(nowKst, todayRow.get().isTradingDay())
                    ? Optional.of(today)
                    : marketCalendarRepository.findLatestTradingDayOnOrBefore(
                            FxStaleRule.CALENDAR_MARKET, today.minusDays(1));
            return base.map(day -> FxStaleRule.isStale(asOf, FxStaleRule.expectedQuotation(day)))
                    .orElse(true);
        } catch (DataAccessException ex) {
            log.warn("거래일 달력을 읽지 못했다 — 지연으로 표시한다", ex);
            return true;
        }
    }

    /** Redis 값 형식 "rate|asOfEpochSeconds" — FxCacheWarmer·007 수집기 훅과 같은 형식. */
    private static Snapshot parse(String raw) {
        String[] parts = raw.split("\\|");
        if (parts.length != 2) {
            throw new IllegalArgumentException("환율 캐시 형식이 아니다: " + raw);
        }
        return new Snapshot(new BigDecimal(parts[0]),
                Instant.ofEpochSecond(Long.parseLong(parts[1])).atZone(FxStaleRule.KST).toOffsetDateTime());
    }

    /**
     * 고시 시각의 표기를 한 가지로 고정한다 — KST · 초 단위. 그러지 않으면 같은 고시가
     * 경로에 따라 다른 문자열로 나간다: DB에서 읽으면 JDBC가 준 UTC 오프셋(...Z), 캐시에서
     * 읽으면 epoch초를 KST로 되살린 값(+09:00). 같은 순간이어도 화면이 문자열을 그대로 쓰면
     * 갈라진다(FR-018 "1시간 안에는 모든 지점이 같은 값"). 실제 고시는 11:00:00이라 잃는 정보가 없다.
     */
    private record Snapshot(BigDecimal rate, OffsetDateTime asOf) {

        Snapshot {
            asOf = asOf.atZoneSameInstant(FxStaleRule.KST).toOffsetDateTime()
                    .truncatedTo(ChronoUnit.SECONDS);
        }

        String serialize() {
            return rate.toPlainString() + "|" + asOf.toInstant().getEpochSecond();
        }
    }
}
