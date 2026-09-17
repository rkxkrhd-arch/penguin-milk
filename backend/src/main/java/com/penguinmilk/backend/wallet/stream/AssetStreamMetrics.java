package com.penguinmilk.backend.wallet.stream;

import io.micrometer.core.instrument.FunctionCounter;
import io.micrometer.core.instrument.Gauge;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

/**
 * 자산 푸시 지표 (011 FR-030 · T035).
 *
 * <p>시세 지표와 나눠 둔 이유는 패키지 경계다. 하나로 합치면 전파 계층이 지갑을 알게 되고, 그
 * 방향의 의존이 한 번 생기면 다음 사람이 그 길을 다시 쓴다.
 *
 * <p><b>부하 측정에서 이 두 값을 함께 본다.</b> 연결 수가 늘 때 푸시 건수가 같이 느는지, 아니면
 * 대상 선별(FR-020)이 걸러 내서 덜 느는지가 여기서 드러난다. 선별이 없으면 연결 수에 비례해
 * 평가 횟수가 늘어난다.
 */
@Component
@ConditionalOnProperty(name = "penguin.quotes.stream.enabled", havingValue = "true", matchIfMissing = false)
public class AssetStreamMetrics {

    public AssetStreamMetrics(MeterRegistry registry, AssetStreamRegistry connections,
            AssetPushService pushService) {
        Gauge.builder("asset_stream_connections", connections, AssetStreamRegistry::connectionCount)
                .description("열려 있는 자산 통로 수")
                .register(registry);
        FunctionCounter.builder("asset_stream_pushed_total", pushService, AssetPushService::pushedCount)
                .description("내보낸 자산 갱신 누적 건수")
                .register(registry);
        FunctionCounter.builder("asset_stream_valuations_total", pushService,
                        AssetPushService::valuatedCount)
                .description("자산을 다시 계산한 누적 횟수 — 푸시 건수보다 적어야 한다")
                .register(registry);
    }
}
