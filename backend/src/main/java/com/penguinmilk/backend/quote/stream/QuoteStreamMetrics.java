package com.penguinmilk.backend.quote.stream;

import io.micrometer.core.instrument.DistributionSummary;
import io.micrometer.core.instrument.FunctionCounter;
import io.micrometer.core.instrument.Gauge;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

/**
 * 시세 전파 지표 (011 FR-030 · T035).
 *
 * <h2>왜 청취자로 만들었나</h2>
 *
 * <p>반영 지연은 <b>내보내는 순간</b>에 재야 의미가 있다. 청취자는 플러시가 팬아웃을 끝낸 뒤에
 * 묶음을 받으므로, 여기서 재면 버퍼 체류와 팬아웃이 모두 포함된 값이 나온다. 그래서 전파 코드에
 * 지표 호출을 심지 않고 기존 청취자 통로를 그대로 썼다.
 *
 * <h2>세는 값을 복제하지 않는다</h2>
 *
 * <p>연결 수·버퍼 크기·버려진 값은 이미 각 클래스가 들고 있다. 여기서 또 세면 두 값이 갈릴 자리가
 * 생기므로, 게이지는 그 값을 <b>읽기만</b> 한다.
 *
 * <h2>지연 값을 읽을 때 주의할 것</h2>
 *
 * <p>{@code quote_stream_lag}는 <b>원천이 찍은 시각</b>부터 잰다. 그래서 <b>원천이 건 지연이 그대로
 * 들어간다</b> — 미국 무료 시세는 15분 지연이라 900초 근처로 찍힌다. 그 값을 전송 지연으로 읽으면
 * 안 된다.
 *
 * <p><b>그래서 {@code source} 태그로 가른다.</b> {@code live}는 원천이 실시간으로 주는 값이고
 * {@code delayed}는 지연을 걸어 주는 값이다. <b>SC-001(반영 지연 p95 1초)은 {@code live}로
 * 판정한다.</b> 태그 없이 합쳐 두었더니 2026-09-18 운영에서 평균 415초, 최대 901초가 나와
 * 아무것도 읽을 수 없었다.
 *
 * <p>{@code live}에도 원천 시각의 해상도가 섞인다. KIS 실시간 프레임은 시각이 초 단위라 최대 1초의
 * 양자화가 그대로 더해진다. 이 서비스가 제어하는 구간만 보려면 {@code quote_stream_batch_size}와
 * 플러시 주기를 함께 본다. 부하 측정(T036)은 목 생성기를 쓰므로 원천과 같은 기계에서 찍혀
 * 이 문제가 없다.
 */
@Component
@ConditionalOnProperty(name = "penguin.quotes.stream.enabled", havingValue = "true", matchIfMissing = false)
public class QuoteStreamMetrics implements QuoteTickListener {

    /** 원천이 실시간으로 주는 값의 지연. <b>SC-001은 이쪽으로 판정한다.</b> */
    private final Timer lagLive;

    /** 원천이 지연을 걸어 주는 값의 지연. 미국 무료 시세가 15분이다. */
    private final Timer lagDelayed;

    private final DistributionSummary batchSize;

    public QuoteStreamMetrics(MeterRegistry registry, QuoteConflator conflator,
            QuoteSubscriptions subscriptions, QuoteStreamHandler handler,
            ObjectProvider<QuoteStreamPublisher> publisher) {
        this.lagLive = lagTimer(registry, "live");
        this.lagDelayed = lagTimer(registry, "delayed");
        this.batchSize = DistributionSummary.builder("quote_stream_batch_size")
                .description("한 번 비울 때 나간 종목 수")
                .register(registry);

        Gauge.builder("quote_stream_connections", handler, QuoteStreamHandler::connectionCount)
                .description("열려 있는 시세 연결 수")
                .register(registry);
        Gauge.builder("quote_stream_watched_companies", subscriptions,
                        s -> s.watchedCompanies().size())
                .description("한 종목이라도 보고 있는 사람이 있는 종목 수")
                .register(registry);
        Gauge.builder("quote_stream_pending", conflator, QuoteConflator::pendingCount)
                .description("아직 내보내지 않고 들고 있는 종목 수")
                .register(registry);
        // 이 둘을 한 이름으로 묶지 않는다. 앞은 컨플레이션이 줄인 양이고 뒤는 원천이 뒤섞여 온 양인데,
        // 합치면 "내 설계가 얼마나 줄였나"를 원천 사정과 구분할 수 없게 된다.
        FunctionCounter.builder("quote_stream_superseded_total", conflator,
                        QuoteConflator::supersededCount)
                .description("내보내기 전에 새 값이 덮어 접힌 중간 값의 수 — 컨플레이션의 효과")
                .register(registry);
        FunctionCounter.builder("quote_stream_stale_total", conflator, QuoteConflator::droppedCount)
                .description("순서가 뒤집혀 들어와 거절한 값의 수")
                .register(registry);
        // ObjectProvider로 받는다. 이 클래스가 청취자라서 발행자가 생성자에서 이것을 가져가는데,
        // 여기서 발행자를 직접 주입하면 서로를 기다리다 기동이 실패한다.
        FunctionCounter.builder("quote_stream_published_total", publisher,
                        p -> p.getIfAvailable() == null ? 0d : p.getObject().publishedCount())
                .description("구독자에게 나간 누적 건수 — 종목 수가 아니라 전송 횟수다")
                .register(registry);
    }

    private static Timer lagTimer(MeterRegistry registry, String source) {
        return Timer.builder("quote_stream_lag")
                .description("원천이 찍은 시각부터 구독자에게 나가기까지")
                .tag("source", source)
                .publishPercentileHistogram()
                .register(registry);
    }

    @Override
    public void onTicks(List<QuoteTick> ticks) {
        Instant now = Instant.now();
        for (QuoteTick tick : ticks) {
            Duration elapsed = Duration.between(tick.asOf(), now);
            // 원천 시계가 앞서 있으면 음수가 나온다. 히스토그램이 음수를 받으면 분위수가 망가지므로
            // 버린다 — 시계 차이를 지연으로 기록하는 것보다 그 표본을 빼는 편이 낫다.
            if (!elapsed.isNegative()) {
                (tick.delayedMinutes() > 0 ? lagDelayed : lagLive).record(elapsed);
            }
        }
        batchSize.record(ticks.size());
    }
}
