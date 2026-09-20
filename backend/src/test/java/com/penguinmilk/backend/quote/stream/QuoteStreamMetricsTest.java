package com.penguinmilk.backend.quote.stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.penguinmilk.backend.company.CompanyRepository;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;

/**
 * 부하 측정이 읽을 값들 (011 FR-030 · T035).
 *
 * <p><b>측정 결과로 설정값을 정할 것이므로(T037) 지표가 틀리면 상수가 틀린다.</b> 그래서 지표를
 * 눈으로 확인하고 넘어가지 않고 여기서 고정한다.
 */
class QuoteStreamMetricsTest {

    private MeterRegistry registry;
    private QuoteConflator conflator;
    private QuoteSubscriptions subscriptions;
    private QuoteStreamHandler handler;
    private QuoteStreamMetrics metrics;

    /** 발행자가 없는 상태 — 지표가 기동을 막지 않는지 함께 본다. */
    @SuppressWarnings("unchecked")
    private static ObjectProvider<QuoteStreamPublisher> noPublisher() {
        ObjectProvider<QuoteStreamPublisher> provider = mock(ObjectProvider.class);
        when(provider.getIfAvailable()).thenReturn(null);
        return provider;
    }

    @BeforeEach
    void setUp() {
        CompanyRepository companies = mock(CompanyRepository.class);
        when(companies.existsById(anyLong())).thenReturn(true);
        registry = new SimpleMeterRegistry();
        conflator = new QuoteConflator();
        subscriptions = new QuoteSubscriptions();
        handler = new QuoteStreamHandler(new ObjectMapper(), companies, subscriptions, 0, 0);
        metrics = new QuoteStreamMetrics(registry, conflator, subscriptions, handler, noPublisher());
    }

    private static QuoteTick tick(long companyId, Instant asOf) {
        return tick(companyId, asOf, 0);
    }

    private static QuoteTick tick(long companyId, Instant asOf, int delayedMinutes) {
        return new QuoteTick(companyId, new BigDecimal("71500"), new BigDecimal("70000"), "KRW",
                delayedMinutes, asOf);
    }

    @Test
    @DisplayName("반영 지연을 원천 시각부터 잰다")
    void recordsLagFromSourceTime() {
        metrics.onTicks(List.of(tick(1L, Instant.now().minusMillis(300))));

        var lag = registry.get("quote_stream_lag").tag("source", "live").timer();
        assertThat(lag.count()).isEqualTo(1);
        assertThat(lag.max(TimeUnit.MILLISECONDS)).isBetween(250.0, 5_000.0);
    }

    @Test
    @DisplayName("원천 시계가 앞서 있으면 그 표본을 버린다 — 음수 지연을 기록하지 않는다")
    void dropsNegativeLag() {
        metrics.onTicks(List.of(tick(1L, Instant.now().plusSeconds(30))));

        assertThat(registry.get("quote_stream_lag").tag("source", "live").timer().count()).isZero();
    }

    @Test
    @DisplayName("한 번에 나간 종목 수를 남긴다 — 컨플레이션이 얼마나 묶었는지 여기서 본다")
    void recordsBatchSize() {
        metrics.onTicks(List.of(tick(1L, Instant.now()), tick(2L, Instant.now()),
                tick(3L, Instant.now())));

        var batch = registry.get("quote_stream_batch_size").summary();
        assertThat(batch.count()).isEqualTo(1);
        assertThat(batch.max()).isEqualTo(3.0);
    }

    @Test
    @DisplayName("접힌 중간 값과 거절한 낡은 값을 따로 센다")
    void separatesSupersededFromStale() {
        conflator.accept(tick(1L, Instant.ofEpochSecond(10)));
        conflator.accept(tick(1L, Instant.ofEpochSecond(11)));  // 접혔다
        conflator.accept(tick(1L, Instant.ofEpochSecond(9)));   // 낡아서 거절됐다

        assertThat(registry.get("quote_stream_superseded_total").functionCounter().count())
                .as("컨플레이션이 줄인 양").isEqualTo(1.0);
        assertThat(registry.get("quote_stream_stale_total").functionCounter().count())
                .as("원천이 뒤섞여 온 양").isEqualTo(1.0);
        assertThat(conflator.pendingCount()).as("어느 쪽이든 버퍼에는 하나만 남는다").isEqualTo(1);
    }

    @Test
    @DisplayName("비운 뒤에 온 값은 접힌 것이 아니다 — 주기가 짧으면 이 수가 0에 가까워진다")
    void drainedValueIsNotSuperseded() {
        conflator.accept(tick(1L, Instant.ofEpochSecond(10)));
        conflator.drain();
        conflator.accept(tick(1L, Instant.ofEpochSecond(11)));

        assertThat(registry.get("quote_stream_superseded_total").functionCounter().count()).isZero();
    }

    @Test
    @DisplayName("버퍼 크기와 보는 종목 수가 실시간으로 읽힌다")
    void readsLiveGauges() {
        assertThat(registry.get("quote_stream_pending").gauge().value()).isZero();

        conflator.accept(tick(1L, Instant.ofEpochSecond(10)));
        subscriptions.setSubscriptions(t -> { }, Set.of(1L, 2L));

        assertThat(registry.get("quote_stream_pending").gauge().value()).isEqualTo(1.0);
        assertThat(registry.get("quote_stream_watched_companies").gauge().value()).isEqualTo(2.0);
        assertThat(registry.get("quote_stream_connections").gauge().value()).isZero();
    }

    @Test
    @DisplayName("발행자가 아직 없어도 지표를 읽을 수 있다 — 지표가 기동을 막지 않는다")
    void survivesWithoutPublisher() {
        assertThat(registry.get("quote_stream_published_total").functionCounter().count()).isZero();
    }
/**
     * ★ <b>원천이 건 지연을 전송 지연으로 읽으면 안 된다.</b> 미국 무료 시세는 15분 지연이라 900초
     * 근처로 찍힌다. 태그 없이 합쳐 두었더니 2026-09-18 운영에서 평균 415초·최대 901초가 나왔고,
     * 그 숫자로는 SC-001을 판정할 수 없었다.
     */
    @Test
    @DisplayName("원천이 건 지연은 따로 센다 — 전송 지연과 섞지 않는다")
    void separatesSourceDelayFromTransportLag() {
        Instant now = Instant.now();
        metrics.onTicks(List.of(
                tick(1L, now.minusMillis(300)),
                tick(2L, now.minusSeconds(900), 15)));

        var live = registry.get("quote_stream_lag").tag("source", "live").timer();
        var delayed = registry.get("quote_stream_lag").tag("source", "delayed").timer();
        assertThat(live.count()).isEqualTo(1);
        assertThat(live.max(TimeUnit.SECONDS)).as("SC-001은 이쪽으로 본다").isLessThan(10.0);
        assertThat(delayed.count()).isEqualTo(1);
        assertThat(delayed.max(TimeUnit.SECONDS)).isGreaterThan(600.0);
    }
}
