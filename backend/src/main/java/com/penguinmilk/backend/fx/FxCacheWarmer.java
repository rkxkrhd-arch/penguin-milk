package com.penguinmilk.backend.fx;

import com.penguinmilk.backend.common.config.Constants;
import java.time.Duration;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

/**
 * fx: Redis 키를 쓰는 유일한 다른 진입점(헌법 III, ConstitutionArchTest) —
 * fx_rate 최신 1행을 fx:usdkrw(TTL)·fx:usdkrw:last(TTL 없음)에 넣는다.
 * SeedRunner와 007 수집기 훅이 호출한다. 값 형식: "rate|asOfEpochSeconds".
 */
@Component
public class FxCacheWarmer {

    public static final String KEY_CURRENT = "fx:usdkrw";
    public static final String KEY_LAST = "fx:usdkrw:last";

    private static final Logger log = LoggerFactory.getLogger(FxCacheWarmer.class);

    private final FxRateRepository fxRateRepository;
    private final StringRedisTemplate redis;

    public FxCacheWarmer(FxRateRepository fxRateRepository, StringRedisTemplate redis) {
        this.fxRateRepository = fxRateRepository;
        this.redis = redis;
    }

    public void warmFromDb() {
        fxRateRepository.findTopByOrderByAsOfDesc().ifPresentOrElse(latest -> {
            String value = latest.getRate().toPlainString() + "|" + latest.getAsOf().toInstant().getEpochSecond();
            redis.opsForValue().set(KEY_CURRENT, value, Duration.ofSeconds(Constants.FX_CACHE_TTL_SECONDS));
            redis.opsForValue().set(KEY_LAST, value);
            log.info("fx cache warmed: asOf={}", latest.getAsOf());
        }, () -> log.warn("fx cache not warmed: fx_rate is empty"));
    }
}
