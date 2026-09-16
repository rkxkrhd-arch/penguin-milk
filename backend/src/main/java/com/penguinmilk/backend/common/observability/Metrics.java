package com.penguinmilk.backend.common.observability;

import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.stereotype.Component;

/**
 * 커스텀 지표(R-12). http_server_requests(uri·status·outcome)는 Micrometer 기본.
 * fx_cache_hit_total은 008 FR-018 "환율 캐시 히트율"의 원천 — FxGate가 기록한다.
 * replay_asof_leak_total은 009 FR-036 — 세션 응답에 커서 이후 날짜가 실리려던 횟수. 0이 정상이다.
 */
@Component
public class Metrics {

    private final Counter fxCacheHit;
    private final Counter fxCacheMiss;
    private final Counter fxCacheLast;
    private final Counter replayAsOfLeak;

    public Metrics(MeterRegistry registry) {
        this.replayAsOfLeak = Counter.builder("replay_asof_leak_total").register(registry);
        this.fxCacheHit = Counter.builder("fx_cache_hit_total").tag("result", "hit").register(registry);
        this.fxCacheMiss = Counter.builder("fx_cache_hit_total").tag("result", "miss").register(registry);
        this.fxCacheLast = Counter.builder("fx_cache_hit_total").tag("result", "last").register(registry);
    }

    public void fxCacheHit() {
        fxCacheHit.increment();
    }

    public void fxCacheMiss() {
        fxCacheMiss.increment();
    }

    public void fxCacheLast() {
        fxCacheLast.increment();
    }

    /** 009 S50 — 게이트가 커서 이후 값을 잡아 요청을 실패시켰다. 조회 조건이 빠졌다는 신호다. */
    public void replayAsOfLeak() {
        replayAsOfLeak.increment();
    }
}
