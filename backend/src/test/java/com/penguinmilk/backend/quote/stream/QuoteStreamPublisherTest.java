package com.penguinmilk.backend.quote.stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.penguinmilk.backend.company.CompanyRepository;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.converter.json.Jackson2ObjectMapperBuilder;
import org.springframework.web.socket.TextMessage;

/**
 * 모인 값을 내보내고 죽은 연결을 정리하는 경로 — 011 FR-006·FR-008·FR-017.
 *
 * <p><b>여기서 지키는 것은 "하나가 망가져도 나머지는 받는다"이다.</b> 끊긴 연결 하나 때문에 같은
 * 종목을 보는 다른 사람의 시세가 멈추면 안 되고, 그 연결은 장부에서 즉시 내려가야 한다. 남겨 두면
 * 아무에게도 닿지 않는 값을 계속 만든다.
 *
 * <p>생존 확인 쪽은 <b>조용한 끊김</b>을 다룬다. TCP 연결은 말없이 죽는데, 그러면 화면은
 * "연결됨"인 채로 값을 하나도 받지 못한다. 먼저 물어보고 답이 없으면 끊는 것이 그 상태를 깨는
 * 유일한 방법이다.
 */
class QuoteStreamPublisherTest {

    private final ObjectMapper mapper = Jackson2ObjectMapperBuilder.json().build();
    private QuoteConflator conflator;
    private QuoteSubscriptions subscriptions;
    private QuoteStreamHandler handler;
    private QuoteStreamPublisher publisher;

    /** 받은 것을 세는 구독자. 전파 계층이 전송을 모른다는 것을 이 테스트가 그대로 보여 준다. */
    private static final class Recorder implements QuoteSubscriber {
        final List<QuoteTick> received = new ArrayList<>();

        @Override
        public void onTick(QuoteTick tick) {
            received.add(tick);
        }
    }

    /** 보내면 터지는 구독자 — 끊긴 연결을 흉내 낸다. */
    private static final class Broken implements QuoteSubscriber {
        @Override
        public void onTick(QuoteTick tick) {
            throw new IllegalStateException("연결이 끊겼다");
        }
    }

    @BeforeEach
    void setUp() {
        CompanyRepository companies = mock(CompanyRepository.class);
        when(companies.existsById(anyLong())).thenReturn(true);
        conflator = new QuoteConflator();
        subscriptions = new QuoteSubscriptions();
        handler = new QuoteStreamHandler(mapper, companies, subscriptions, 0, 0);
        publisher = new QuoteStreamPublisher(conflator, subscriptions, handler, List.of(), 60_000L);
    }

    private static QuoteTick tick(long companyId, String price, long epochSecond) {
        return new QuoteTick(companyId, new BigDecimal(price), new BigDecimal("70000"), "KRW", 0,
                Instant.ofEpochSecond(epochSecond));
    }

    @Test
    @DisplayName("그 종목을 보는 구독자에게만 간다")
    void deliversToWatchersOnly() {
        Recorder watchingOne = new Recorder();
        Recorder watchingTwo = new Recorder();
        subscriptions.setSubscriptions(watchingOne, Set.of(1L));
        subscriptions.setSubscriptions(watchingTwo, Set.of(2L));
        conflator.accept(tick(1L, "71500", 10));

        publisher.flush();

        assertThat(watchingOne.received).hasSize(1);
        assertThat(watchingTwo.received).isEmpty();
    }

    @Test
    @DisplayName("아무도 보지 않는 종목은 아무 데도 가지 않는다")
    void dropsUnwatched() {
        conflator.accept(tick(9L, "100", 1));

        publisher.flush();

        assertThat(conflator.pendingCount()).isZero();
        assertThat(publisher.publishedCount()).isZero();
    }

    @Test
    @DisplayName("내보낸 뒤 버퍼가 빈다 — 다음 주기에 같은 값이 또 나가지 않는다")
    void drainsBuffer() {
        subscriptions.setSubscriptions(new Recorder(), Set.of(1L));
        conflator.accept(tick(1L, "71500", 10));

        publisher.flush();
        publisher.flush();

        assertThat(publisher.publishedCount()).isEqualTo(1);
    }

    @Test
    @DisplayName("한 구독자가 터져도 나머지는 받고, 터진 쪽만 장부에서 내려간다")
    void oneBrokenSubscriberDoesNotStopTheRest() {
        Recorder healthy = new Recorder();
        Broken broken = new Broken();
        subscriptions.setSubscriptions(broken, Set.of(1L));
        subscriptions.setSubscriptions(healthy, Set.of(1L));
        conflator.accept(tick(1L, "71500", 10));

        publisher.flush();

        assertThat(healthy.received).hasSize(1);
        assertThat(subscriptions.subscribersOf(1L)).containsExactly(healthy);
    }

    @Test
    @DisplayName("생존 확인을 보낸다")
    void sendsPing() {
        FakeWebSocketSession session = new FakeWebSocketSession("s1");
        handler.afterConnectionEstablished(session);

        publisher.heartbeat();

        assertThat(session.sent).hasSize(1);
        assertThat(session.sent.get(0)).contains("\"op\":\"ping\"");
    }

    @Test
    @DisplayName("응답이 오면 살아 있는 것으로 본다 — 끊지 않는다")
    void pongKeepsItAlive() {
        FakeWebSocketSession session = new FakeWebSocketSession("s1");
        handler.afterConnectionEstablished(session);
        handler.handleTextMessage(session, new TextMessage("{\"op\":\"pong\"}"));

        publisher.heartbeat();

        assertThat(session.open).isTrue();
        assertThat(handler.connectionCount()).isEqualTo(1);
    }

    @Test
    @DisplayName("제한 시간 안에 응답이 없으면 끊고 장부에서 내린다 — 조용한 끊김을 깨는 자리다")
    void closesStaleConnection() {
        QuoteStreamPublisher impatient =
                new QuoteStreamPublisher(conflator, subscriptions, handler, List.of(), 0L);
        FakeWebSocketSession session = new FakeWebSocketSession("s1");
        handler.afterConnectionEstablished(session);
        handler.handleTextMessage(session, new TextMessage("{\"op\":\"subscribe\",\"companyIds\":[1]}"));

        impatient.heartbeat();

        assertThat(session.open).isFalse();
        assertThat(handler.connectionCount()).isZero();
        assertThat(subscriptions.watchedCompanies()).isEmpty();
    }

    @Test
    @DisplayName("생존 확인을 보내다 터진 연결도 정리한다")
    void closesOnPingFailure() {
        FakeWebSocketSession session = new FakeWebSocketSession("s1");
        handler.afterConnectionEstablished(session);
        session.failSends = true;

        publisher.heartbeat();

        assertThat(handler.connectionCount()).isZero();
    }

    @Test
    @DisplayName("같은 묶음이 구독자와 청취자 모두에게 간다 — 컨플레이터는 한 번만 비운다")
    void sharesTheSameBatchWithListeners() {
        List<List<QuoteTick>> seen = new ArrayList<>();
        QuoteStreamPublisher withListener = new QuoteStreamPublisher(conflator, subscriptions, handler,
                List.of(seen::add), 60_000L);
        Recorder watcher = new Recorder();
        subscriptions.setSubscriptions(watcher, Set.of(1L));
        conflator.accept(tick(1L, "71500", 10));

        withListener.flush();

        assertThat(watcher.received).hasSize(1);
        assertThat(seen).hasSize(1);
        assertThat(seen.get(0)).containsExactlyElementsOf(watcher.received);
    }

    @Test
    @DisplayName("청취자가 터져도 시세 전파는 계속된다")
    void listenerFailureDoesNotStopFanout() {
        Recorder watcher = new Recorder();
        QuoteStreamPublisher withBrokenListener = new QuoteStreamPublisher(conflator, subscriptions, handler,
                List.of(ticks -> {
                    throw new IllegalStateException("자산 쪽이 터졌다");
                }), 60_000L);
        subscriptions.setSubscriptions(watcher, Set.of(1L));
        conflator.accept(tick(1L, "71500", 10));

        withBrokenListener.flush();

        assertThat(watcher.received).hasSize(1);
    }
@Test
    @DisplayName("끊긴 시세 구독자가 자산 쪽 전달을 막지 않는다 (FR-023)")
    void brokenSubscriberDoesNotBlockListeners() {
        List<List<QuoteTick>> seen = new ArrayList<>();
        QuoteStreamPublisher withListener = new QuoteStreamPublisher(conflator, subscriptions, handler,
                List.of(seen::add), 60_000L);
        subscriptions.setSubscriptions(new Broken(), Set.of(1L));
        conflator.accept(tick(1L, "71500", 10));

        withListener.flush();

        assertThat(seen).as("시세 연결이 끊겨도 자산 통로는 그대로 받는다").hasSize(1);
    }
}
