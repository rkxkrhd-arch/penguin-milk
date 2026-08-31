package com.penguinmilk.backend.common.observability;

import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.stereotype.Component;

/**
 * 커스텀 지표(R-12). http_server_requests(uri·status·outcome)는 Micrometer 기본.
 * fx_cache_hit_total은 008 FR-018 "환율 캐시 히트율"의 원천 — FxGate가 기록한다.
 */
@Component
public class Metrics {

    private final Counter fxCacheHit;
    private final Counter fxCacheMiss;
    private final Counter fxCacheLast;

    public Metrics(MeterRegistry registry) {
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
}
