package com.penguinmilk.backend.quote.stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.penguinmilk.backend.company.CompanyRepository;
import java.io.IOException;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.converter.json.Jackson2ObjectMapperBuilder;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;

/**
 * 시세 통로의 연결 수명과 구독 처리 — 011 FR-013·FR-016·FR-017.
 *
 * <p><b>여기서 지키는 것은 셋이다.</b> 구독 변경이 차이만 반영해 틈이 생기지 않는 것, 자격 없는
 * 종목 하나가 연결 전체를 끊지 않는 것, 연결이 끝나면 장부에 아무것도 남지 않는 것이다.
 *
 * <p>서버를 띄우지 않는다. {@code WebSocketSession}을 직접 만들어 넣으므로 스프링도 도커도
 * 필요 없고, 그만큼 이 판단들을 빠르게 되돌려 볼 수 있다.
 */
class QuoteStreamHandlerTest {

    private final ObjectMapper mapper = Jackson2ObjectMapperBuilder.json().build();
    private CompanyRepository companies;
    private QuoteSubscriptions subscriptions;
    private QuoteStreamHandler handler;

    @BeforeEach
    void setUp() {
        companies = mock(CompanyRepository.class);
        when(companies.existsById(anyLong())).thenReturn(true);
        subscriptions = new QuoteSubscriptions();
        handler = new QuoteStreamHandler(mapper, companies, subscriptions, 0, 0);
    }

    private FakeWebSocketSession connect(String id) {
        FakeWebSocketSession session = new FakeWebSocketSession(id);
        handler.afterConnectionEstablished(session);
        return session;
    }

    private void send(FakeWebSocketSession session, String json) {
        handler.handleTextMessage(session, new TextMessage(json));
    }

    @Test
    @DisplayName("구독 설정이 장부에 반영된다")
    void subscribes() {
        FakeWebSocketSession session = connect("s1");

        send(session, """
                {"op":"subscribe","companyIds":[1,2]}
                """);

        assertThat(subscriptions.watchedCompanies()).containsExactlyInAnyOrder(1L, 2L);
        assertThat(handler.connectionCount()).isEqualTo(1);
    }

    @Test
    @DisplayName("구독 변경은 차이만 반영한다 — 유지되는 종목의 구독 객체가 그대로다")
    void appliesOnlyTheDifference() {
        FakeWebSocketSession session = connect("s1");
        send(session, """
                {"op":"subscribe","companyIds":[1,2,3]}
                """);
        Set<QuoteSubscriber> before = subscriptions.subscribersOf(2L);

        send(session, """
                {"op":"subscribe","companyIds":[2,3,4]}
                """);

        assertThat(subscriptions.subscribersOf(1L)).isEmpty();
        assertThat(subscriptions.subscribersOf(4L)).hasSize(1);
        assertThat(subscriptions.subscribersOf(2L)).isSameAs(before);
    }

    @Test
    @DisplayName("모르는 종목은 그것만 거부하고 나머지는 구독한다 — 연결도 끊지 않는다")
    void deniesOnlyTheUnknownOne() {
        when(companies.existsById(99L)).thenReturn(false);
        FakeWebSocketSession session = connect("s1");

        send(session, """
                {"op":"subscribe","companyIds":[1,99,2]}
                """);

        assertThat(subscriptions.watchedCompanies()).containsExactlyInAnyOrder(1L, 2L);
        assertThat(session.open).isTrue();
        assertThat(session.sent).hasSize(1);
        assertThat(session.sent.get(0)).contains("SUBSCRIPTION_DENIED").contains("99");
    }

    @Test
    @DisplayName("빈 목록을 보내면 전부 해제된다")
    void unsubscribesAll() {
        FakeWebSocketSession session = connect("s1");
        send(session, """
                {"op":"subscribe","companyIds":[1,2]}
                """);

        send(session, """
                {"op":"subscribe","companyIds":[]}
                """);

        assertThat(subscriptions.watchedCompanies()).isEmpty();
    }

    @Test
    @DisplayName("읽지 못한 메시지는 버리고 연결을 유지한다")
    void ignoresMalformedMessage() {
        FakeWebSocketSession session = connect("s1");

        send(session, "이건 JSON이 아니다");
        send(session, """
                {"op":"subscribe","companyIds":[1]}
                """);

        assertThat(session.open).isTrue();
        assertThat(subscriptions.watchedCompanies()).containsExactly(1L);
    }

    @Test
    @DisplayName("연결이 닫히면 장부에 아무것도 남지 않는다")
    void cleansUpOnClose() {
        FakeWebSocketSession session = connect("s1");
        send(session, """
                {"op":"subscribe","companyIds":[1,2]}
                """);

        handler.afterConnectionClosed(session, CloseStatus.NORMAL);

        assertThat(subscriptions.watchedCompanies()).isEmpty();
        assertThat(subscriptions.subscriptionCount()).isZero();
        assertThat(handler.connectionCount()).isZero();
    }

    @Test
    @DisplayName("전송 오류도 같은 정리를 거친다")
    void cleansUpOnTransportError() {
        FakeWebSocketSession session = connect("s1");
        send(session, """
                {"op":"subscribe","companyIds":[1]}
                """);

        handler.handleTransportError(session, new IOException("끊김"));

        assertThat(subscriptions.watchedCompanies()).isEmpty();
        assertThat(handler.connectionCount()).isZero();
    }

    @Test
    @DisplayName("한 연결이 닫혀도 같은 종목을 보던 다른 연결은 남는다")
    void otherSubscribersSurvive() {
        FakeWebSocketSession a = connect("s1");
        FakeWebSocketSession b = connect("s2");
        send(a, """
                {"op":"subscribe","companyIds":[1]}
                """);
        send(b, """
                {"op":"subscribe","companyIds":[1]}
                """);

        handler.afterConnectionClosed(a, CloseStatus.NORMAL);

        assertThat(subscriptions.subscribersOf(1L)).hasSize(1);
        assertThat(handler.connectionCount()).isEqualTo(1);
    }
}
