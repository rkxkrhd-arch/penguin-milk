package com.penguinmilk.backend.fx;

import java.time.Instant;
import org.springframework.lang.Nullable;
import org.springframework.stereotype.Service;

/**
 * 임시 구현(T021) — fx_rate 최신 1행만 본다. stale 판정·Redis 캐시 계층(R-03·R-04)은
 * US2(-18)의 RedisFxGate가 이걸 교체한다. 서빙 경로는 외부 API를 부르지 않는다.
 */
@Service
public class DbOnlyFxGate implements FxGate {

    private final FxRateRepository fxRateRepository;

    public DbOnlyFxGate(FxRateRepository fxRateRepository) {
        this.fxRateRepository = fxRateRepository;
    }

    @Override
    public FxQuote getUsdKrwRate(@Nullable Instant at) {
        FxRate latest = fxRateRepository.findTopByOrderByAsOfDesc()
                .orElseThrow(FxUnavailableException::new);
        return new FxQuote(latest.getRate(), latest.getAsOf(), false);
    }
}
