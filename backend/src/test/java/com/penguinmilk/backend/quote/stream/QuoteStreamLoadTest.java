package com.penguinmilk.backend.quote.stream;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.atomic.LongAdder;
import java.util.concurrent.locks.LockSupport;
import java.util.stream.LongStream;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 부하에서 전파 계층이 어떻게 버티는지 잰다 (011 T036 · SC-001·SC-003·SC-009).
 *
 * <h2>무엇을 재는가</h2>
 *
 * <p>Kafka와 웹소켓을 빼고 <b>전파 계층만</b> 구동한다. 여기서 정할 것이 플러시 주기와 연결
 * 상한이고(T037), 그 둘을 좌우하는 것은 네트워크가 아니라 모으고 나누는 이 구간이기 때문이다.
 * 소켓과 직렬화까지 포함한 값이 필요하면 배포된 서버에서 따로 재야 하고, 이 측정은 그것을
 * 대신하지 않는다.
 *
 * <h2>왜 두 번 재는가</h2>
 *
 * <p>같은 부하를 <b>컨플레이션을 켜고</b> 한 번, <b>끄고</b> 한 번 흘린다. 끈 쪽은 값이 들어올
 * 때마다 바로 내보내므로, 주기로 모아 내보내는 방식이 화면으로 나가는 양을 얼마나 줄이는지가
 * 두 숫자의 차이로 드러난다. 한 번만 재면 "이 정도면 괜찮다"는 말밖에 못 한다.
 *
 * <p>측정값은 표로 찍어 {@code quickstart.md} §4에 옮긴다. 기계와 부하가 바뀌면 값도 바뀌므로
 * 숫자를 코드에 단언으로 박지 않고, <b>성질</b>만 단언한다: 컨플레이션이 실제로 접었는지, 버퍼가
 * 종목 수를 넘지 않았는지, 지연이 목표 안에 있는지.
 */
class QuoteStreamLoadTest {

    private static final int COMPANIES = 48;        // 한 화면이 보는 종목 수
    private static final int SUBSCRIBERS = 100;     // SC-003의 동시 연결 목표
    private static final Duration DURATION = Duration.ofSeconds(2);
    private static final long FLUSH_INTERVAL_MS = 200;
    private static final int PRODUCER_THREADS = 2;  // 토픽이 둘이라 컨슈머 스레드도 둘이다

    /** 한 번 돌린 결과. */
    private record Result(int targetRate, int subscribers, long inbound, long delivered, long superseded,
            int maxPending,
            long p50Ms, long p95Ms, long maxMs) {

        /** 구독자 한 명이 받은 메시지 수. 화면이 실제로 그려야 하는 양이다. */
        long perSubscriber() {
            return subscribers == 0 ? 0 : delivered / subscribers;
        }
    }

    /** 받은 시각만 남기는 구독자. 렌더링 비용은 이 측정의 관심사가 아니다. */
    private static final class LatencyRecorder implements QuoteSubscriber {
        private final ConcurrentLinkedQueue<Long> lagMicros = new ConcurrentLinkedQueue<>();
        private final LongAdder received = new LongAdder();
        private final boolean sampling;

        LatencyRecorder(boolean sampling) {
            this.sampling = sampling;
        }

        @Override
        public void onTick(QuoteTick tick) {
            received.increment();
            if (sampling) {
                lagMicros.add(Duration.between(tick.asOf(), Instant.now()).toNanos() / 1_000);
            }
        }
    }

    private static QuoteTick tick(long companyId, long seq) {
        return new QuoteTick(companyId, BigDecimal.valueOf(70_000 + seq % 500),
                new BigDecimal("70000"), "KRW", 0, Instant.now());
    }

    /**
     * 부하를 한 번 흘린다.
     *
     * @param conflate 켜면 주기마다 비우고, 끄면 값이 들어올 때마다 바로 내보낸다
     */
    private Result run(int ticksPerSecond, boolean conflate) throws Exception {
        return run(ticksPerSecond, SUBSCRIBERS, conflate);
    }

    private Result run(int ticksPerSecond, int subscribers, boolean conflate) throws Exception {
        QuoteConflator conflator = new QuoteConflator();
        QuoteSubscriptions subscriptions = new QuoteSubscriptions();

        // 한 명만 시각을 남긴다. 100명이 전부 큐에 넣으면 측정 자체가 부하가 된다.
        List<LatencyRecorder> recorders = new ArrayList<>();
        for (int i = 0; i < subscribers; i++) {
            LatencyRecorder recorder = new LatencyRecorder(i == 0);
            recorders.add(recorder);
            subscriptions.setSubscriptions(recorder,
                    LongStream.rangeClosed(1, COMPANIES).boxed().collect(java.util.stream.Collectors.toSet()));
        }

        LongAdder inbound = new LongAdder();
        int[] maxPending = {0};
        AtomicBoolean running = new AtomicBoolean(true);

        Runnable flush = () -> {
            maxPending[0] = Math.max(maxPending[0], conflator.pendingCount());
            for (QuoteTick drained : conflator.drain()) {
                for (QuoteSubscriber subscriber : subscriptions.subscribersOf(drained.companyId())) {
                    subscriber.onTick(drained);
                }
            }
        };

        ExecutorService producers = Executors.newFixedThreadPool(PRODUCER_THREADS);
        ScheduledExecutorService flusher = Executors.newSingleThreadScheduledExecutor();
        CountDownLatch done = new CountDownLatch(PRODUCER_THREADS);

        if (conflate) {
            flusher.scheduleAtFixedRate(flush, 0, FLUSH_INTERVAL_MS, TimeUnit.MILLISECONDS);
        }

        long perThreadRate = ticksPerSecond / PRODUCER_THREADS;
        long gapNanos = TimeUnit.SECONDS.toNanos(1) / perThreadRate;
        for (int t = 0; t < PRODUCER_THREADS; t++) {
            final int offset = t;
            producers.submit(() -> {
                long seq = offset;
                long next = System.nanoTime();
                while (running.get()) {
                    conflator.accept(tick(seq % COMPANIES + 1, seq));
                    inbound.increment();
                    if (!conflate) {
                        flush.run();  // 모으지 않는다 — 들어온 값을 그대로 내보낸다
                    }
                    seq += PRODUCER_THREADS;
                    next += gapNanos;
                    long sleep = next - System.nanoTime();
                    if (sleep > 0) {
                        LockSupport.parkNanos(sleep);
                    }
                }
                done.countDown();
            });
        }

        Thread.sleep(DURATION.toMillis());
        running.set(false);
        assertThat(done.await(5, TimeUnit.SECONDS)).as("생산자가 제때 멈춘다").isTrue();
        producers.shutdownNow();
        flusher.shutdownNow();
        flush.run();  // 남은 것을 비운다

        List<Long> samples = new ArrayList<>(recorders.get(0).lagMicros);
        samples.sort(null);
        long delivered = recorders.stream().mapToLong(r -> r.received.sum()).sum();
        return new Result(ticksPerSecond, subscribers, inbound.sum(), delivered, conflator.supersededCount(),
                maxPending[0],
                percentileMs(samples, 50), percentileMs(samples, 95),
                samples.isEmpty() ? 0 : samples.get(samples.size() - 1) / 1_000);
    }

    private static long percentileMs(List<Long> sortedMicros, int percentile) {
        if (sortedMicros.isEmpty()) {
            return 0;
        }
        int index = Math.min(sortedMicros.size() - 1, (int) Math.ceil(sortedMicros.size() * percentile / 100.0) - 1);
        return sortedMicros.get(Math.max(0, index)) / 1_000;
    }

    /**
     * 부하를 올려 가며 잰다.
     *
     * <p><b>한 지점만 재면 답이 틀린다.</b> 명세가 정한 초당 200건은 48종목에 나누면 종목당 4.2건이고,
     * 플러시가 초당 다섯 번이라 접힐 틈이 없다. 컨플레이션의 효과는 <b>종목당 유입이 플러시보다
     * 빨라지는 지점</b>부터 나타나므로, 그 지점을 찾는 것이 이 측정의 목적이다.
     */
    private static final int[] RATES = {200, 2_000, 10_000};

    @Test
    @DisplayName("부하를 올려 가며 컨플레이션의 효과가 어디서 나타나는지 찾는다")
    void measure() throws Exception {
        List<Result> off = new ArrayList<>();
        List<Result> on = new ArrayList<>();
        for (int rate : RATES) {
            off.add(run(rate, false));
            on.add(run(rate, true));
        }

        System.out.println(report(off, on));

        Result baseline = on.get(0);
        assertThat(baseline.superseded)
                .as("초당 %d건은 종목당 %.1f건이라 %dms 주기 안에 접힐 것이 거의 없다",
                        baseline.targetRate, baseline.targetRate / (double) COMPANIES, FLUSH_INTERVAL_MS)
                .isLessThan(baseline.inbound / 10);

        Result loaded = on.get(on.size() - 1);
        assertThat(loaded.superseded).as("유입이 플러시보다 빨라지면 중간 값이 접힌다")
                .isGreaterThan(loaded.inbound / 2);
        assertThat(loaded.delivered).as("접힌 만큼 화면으로 나가는 양이 줄어야 한다")
                .isLessThan(off.get(off.size() - 1).delivered);

        for (Result result : on) {
            assertThat(result.maxPending)
                    .as("버퍼는 종목 수를 넘지 않는다 — 넘으면 맵이 아니라 큐가 된 것이다")
                    .isLessThanOrEqualTo(COMPANIES);
            assertThat(result.p95Ms)
                    .as("반영 지연 p95는 1초 안이다(SC-001). 느린 기계를 감안해 2초로 둔다")
                    .isLessThan(2_000);
        }
    }

    private static String report(List<Result> off, List<Result> on) {
        StringBuilder out = new StringBuilder(nlStr());
        out.append("### 011 부하 측정 — ").append(COMPANIES).append("종목 · 연결 ")
                .append(SUBSCRIBERS).append("개 · 측정 ").append(DURATION.toSeconds())
                .append("초 · 플러시 ").append(FLUSH_INTERVAL_MS).append("ms").append(nlStr()).append(nlStr());
        out.append("| 목표 유입 | 종목당 | 실제 유입 | 접힌 값 | 나간 건수(컨플 없음 → 있음) | 줄어든 비율 |")
                .append(nlStr());
        out.append("| ---: | ---: | ---: | ---: | ---: | ---: |").append(nlStr());
        for (int i = 0; i < on.size(); i++) {
            Result a = off.get(i);
            Result b = on.get(i);
            out.append(String.format("| %,d/s | %.1f/s | %,d | %,d | %,d → %,d | %s |%s",
                    b.targetRate, b.targetRate / (double) COMPANIES, b.inbound, b.superseded,
                    a.delivered, b.delivered, reduction(a.delivered, b.delivered), nlStr()));
        }
        out.append(nlStr()).append("| 목표 유입 | 지연 p50 | 지연 p95 | 지연 최대 | 버퍼 최대 | 컨플 없이 도달한 유입 |")
                .append(nlStr());
        out.append("| ---: | ---: | ---: | ---: | ---: | ---: |").append(nlStr());
        for (int i = 0; i < on.size(); i++) {
            Result a = off.get(i);
            Result b = on.get(i);
            out.append(String.format("| %,d/s | %dms | %dms | %dms | %d | %,d |%s",
                    b.targetRate, b.p50Ms, b.p95Ms, b.maxMs, b.maxPending, a.inbound, nlStr()));
        }
        out.append(nlStr()).append("실행: ").append(System.getProperty("java.vm.name")).append(" ")
                .append(System.getProperty("java.version")).append(" · CPU ")
                .append(Runtime.getRuntime().availableProcessors()).append("코어").append(nlStr());
        return out.toString();
    }

    private static String reduction(long before, long after) {
        return before == 0 ? "-" : String.format("%.1f%%", (before - after) * 100.0 / before);
    }

    private static String nlStr() {
        return System.lineSeparator();
    }

    /**
     * 연결 수를 올려 가며 잰다 — {@code FR-029}의 연결 상한을 정하려면 <b>무너지는 지점</b>을 봐야 한다.
     *
     * <p>플러시 한 스레드가 구독자 전원을 순회하므로, 연결이 늘면 한 바퀴 도는 시간이 늘고 그만큼
     * 지연이 는다. 어디까지 주기를 지키는지가 상한이다.
     */
    private static final int[] CONNECTIONS = {100, 500, 2_000};

    @Test
    @DisplayName("연결 수를 올려 가며 팬아웃이 주기를 지키는 한계를 찾는다")
    void measureConnectionCeiling() throws Exception {
        List<Result> results = new ArrayList<>();
        for (int connections : CONNECTIONS) {
            results.add(run(2_000, connections, true));
        }

        System.out.println(connectionReport(results));

        for (Result result : results) {
            assertThat(result.maxPending)
                    .as("연결이 늘어도 버퍼는 종목 수를 넘지 않는다 — 버퍼는 연결과 무관하다")
                    .isLessThanOrEqualTo(COMPANIES);
        }
        assertThat(results.get(0).p95Ms)
                .as("SC-003이 정한 연결 %d개에서는 주기 안에 한 바퀴를 돈다", CONNECTIONS[0])
                .isLessThan(2_000);
    }

    private static String connectionReport(List<Result> results) {
        StringBuilder out = new StringBuilder(nlStr());
        out.append("### 011 연결 수 한계 — ").append(COMPANIES).append("종목 · 유입 2,000/s · 플러시 ")
                .append(FLUSH_INTERVAL_MS).append("ms").append(nlStr()).append(nlStr());
        out.append("| 연결 수 | 나간 건수 | 1명이 받은 수 | 지연 p50 | 지연 p95 | 지연 최대 | 버퍼 최대 |")
                .append(nlStr());
        out.append("| ---: | ---: | ---: | ---: | ---: | ---: | ---: |").append(nlStr());
        for (Result r : results) {
            out.append(String.format("| %,d | %,d | %,d | %dms | %dms | %dms | %d |%s",
                    r.subscribers(), r.delivered, r.perSubscriber(), r.p50Ms, r.p95Ms, r.maxMs,
                    r.maxPending, nlStr()));
        }
        return out.toString();
    }
}
