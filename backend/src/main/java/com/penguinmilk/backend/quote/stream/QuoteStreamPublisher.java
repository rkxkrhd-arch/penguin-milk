package com.penguinmilk.backend.quote.stream;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;

/**
 * 모인 값을 구독자에게 내보내고 죽은 연결을 정리한다 (011 FR-006·FR-017·FR-030).
 *
 * <h2>왜 주기로 내보내나</h2>
 *
 * <p>받는 대로 밀면 장중에 화면이 그릴 수 있는 속도를 넘긴다. 컨플레이터가 종목당 최신 하나만
 * 들고 있다가 이 주기에 한 번 비워 나가므로, <b>초당 수백 건이 들어와도 나가는 것은 주기당
 * 종목 수만큼</b>이다.
 *
 * <h2>플러시 주기는 아직 확정이 아니다</h2>
 *
 * <p>기본값은 설정으로 두었고 <b>부하 측정(T037)에서 확정한다.</b> 코드에 상수로 박지 않은 이유는
 * 프론트의 {@code QUOTE_POLL_MS}가 근거와 어긋난 채 주석만 남아 있는 것과 같은 일을 반복하지
 * 않기 위해서다.
 *
 * <p>{@code ponytail: 플러시가 한 스레드에서 구독자 전원을 순회한다. 연결이 수백을 넘거나 느린
 * 구독자가 뒤를 막는 것이 측정에 보이면 세션별 송신 큐로 올린다.}
 */
@Component
@ConditionalOnProperty(name = "penguin.quotes.stream.enabled", havingValue = "true", matchIfMissing = false)
public class QuoteStreamPublisher {

    private static final Logger log = LoggerFactory.getLogger(QuoteStreamPublisher.class);

    private final QuoteConflator conflator;
    private final QuoteSubscriptions subscriptions;
    private final QuoteStreamHandler handler;
    private final Duration heartbeatTimeout;

    /**
     * 같은 묶음을 받아 가는 다른 소비자들 — 지금은 자산 푸시 하나다.
     *
     * <p><b>버퍼를 비우는 주체는 이 클래스 하나다.</b> 소비자가 각자 비우면 먼저 부른 쪽이
     * 값을 가져가고 나머지는 빈손이 된다. 스프링이 {@link QuoteTickListener} 구현을 모아 주므로
     * 소비자가 늘어도 이 클래스는 바뀌지 않는다.
     */
    private final List<QuoteTickListener> listeners;

    private volatile long published;

    public QuoteStreamPublisher(QuoteConflator conflator, QuoteSubscriptions subscriptions,
            QuoteStreamHandler handler, List<QuoteTickListener> listeners,
            @Value("${penguin.quotes.stream.heartbeat-timeout-ms}") long heartbeatTimeoutMs) {
        this.conflator = conflator;
        this.subscriptions = subscriptions;
        this.handler = handler;
        this.listeners = listeners;
        this.heartbeatTimeout = Duration.ofMillis(heartbeatTimeoutMs);
    }

    /**
     * 모인 것을 한 번 비워 내보낸다.
     *
     * <p><b>구독자 하나가 실패해도 나머지는 받는다.</b> 실패한 구독자는 장부에서 내리고 계속 돈다 —
     * 끊긴 연결 하나 때문에 같은 종목을 보는 다른 사람이 값을 못 받으면 안 된다(FR-008 주석).
     */
    @Scheduled(fixedRateString = "${penguin.quotes.stream.flush-interval-ms}")
    public void flush() {
        List<QuoteTick> ticks = conflator.drain();
        if (ticks.isEmpty()) {
            return;
        }
        List<QuoteSubscriber> broken = new ArrayList<>();
        for (QuoteTick tick : ticks) {
            for (QuoteSubscriber subscriber : subscriptions.subscribersOf(tick.companyId())) {
                try {
                    subscriber.onTick(tick);
                    published++;
                } catch (Exception e) {
                    broken.add(subscriber);
                }
            }
        }
        for (QuoteSubscriber subscriber : broken) {
            subscriptions.remove(subscriber);
            if (subscriber instanceof WebSocketQuoteSubscriber ws) {
                handler.forget(ws.session().getId());
            }
        }
        if (!broken.isEmpty()) {
            log.debug("보내지 못한 구독자 {}개를 장부에서 내렸다", broken.size());
        }
        notifyListeners(ticks);
    }

    /** 청취자 하나가 터져도 나머지는 받는다 — 자산이 막혔다고 시세까지 멈추면 안 된다. */
    private void notifyListeners(List<QuoteTick> ticks) {
        for (QuoteTickListener listener : listeners) {
            try {
                listener.onTicks(ticks);
            } catch (Exception e) {
                log.warn("시세 묶음 전달 실패: {}", listener.getClass().getSimpleName(), e);
            }
        }
    }

    /**
     * 살아 있는지 물어보고, 제한 시간 안에 답이 없던 연결을 정리한다 (FR-017).
     *
     * <p><b>기다리지 않고 먼저 묻는다.</b> TCP 연결은 조용히 죽는다 — 상대가 말없이 사라지면 내 쪽
     * 소켓은 한동안 열려 있는 척한다. 그대로 두면 화면은 "연결됨"인데 값이 하나도 오지 않는 상태가
     * 되고, 사용자는 그것을 조용한 시장으로 읽는다.
     *
     * <p><b>끊는 데서 멈추지 않는다.</b> 끊긴 연결은 클라이언트가 다시 붙는다 — 감지와 복구는 한
     * 세트다.
     */
    @Scheduled(fixedRateString = "${penguin.quotes.stream.heartbeat-interval-ms}")
    public void heartbeat() {
        Instant deadline = Instant.now().minus(heartbeatTimeout);
        for (WebSocketQuoteSubscriber subscriber : List.copyOf(handler.openSubscribers())) {
            if (subscriber.isStaleSince(deadline)) {
                close(subscriber);
                continue;
            }
            try {
                subscriber.send(QuoteStreamMessages.Ping.instance());
            } catch (Exception e) {
                close(subscriber);
            }
        }
    }

    private void close(WebSocketQuoteSubscriber subscriber) {
        subscriptions.remove(subscriber);
        handler.forget(subscriber.session().getId());
        try {
            subscriber.session().close(CloseStatus.SESSION_NOT_RELIABLE);
        } catch (Exception ignored) {
            // 이미 죽은 소켓이다. 장부에서 내린 것으로 충분하다.
        }
    }

    /** 지표용 — 지금까지 내보낸 누적 건수(FR-030). */
    public long publishedCount() {
        return published;
    }
}
