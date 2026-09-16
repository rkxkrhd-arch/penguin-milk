package com.penguinmilk.backend.quote.stream;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.penguinmilk.backend.company.CompanyRepository;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.TextWebSocketHandler;

/**
 * 시세 통로 {@code /api/quotes/stream} (011 FR-011~FR-017).
 *
 * <h2>왜 웹소켓인가</h2>
 *
 * <p>구독할 종목이 <b>계속 바뀐다.</b> 종목을 옮기고, 목록을 스크롤하고, 관심 종목을 고친다.
 * 그때마다 구독 변경을 <b>올려보내야</b> 하는데 서버에서만 흐르는 전송에는 올릴 채널이 없다.
 * 반대로 자산 평가액은 구독 대상이 "나" 하나뿐이라 협상할 것이 없어 SSE를 쓴다.
 *
 * <h2>연결과 인증은 다른 사건이다</h2>
 *
 * <p>시세는 비로그인도 본다(002 FR-027). 그래서 연결 자체에 인증을 걸지 않는다. 자격 검사는
 * <b>구독할 때</b> 하고, 자격이 없으면 <b>그 구독만</b> 거부하고 연결은 유지한다(FR-016) —
 * 종목 하나 때문에 그 사람이 보고 있던 다른 종목까지 멈추면 안 된다.
 *
 * <h2>이 클래스가 하지 않는 것</h2>
 *
 * <p>값을 내보내는 일은 {@link QuoteStreamPublisher}가 한다. 여기는 <b>연결의 수명과 구독 목록</b>만
 * 맡는다. 팬아웃과 연결 관리를 한 클래스에 두면 생존 확인 타이머가 구독 처리와 얽혀 둘 다 읽기
 * 어려워진다.
 */
@Component
@ConditionalOnProperty(name = "penguin.quotes.stream.enabled", havingValue = "true", matchIfMissing = false)
public class QuoteStreamHandler extends TextWebSocketHandler {

    private static final Logger log = LoggerFactory.getLogger(QuoteStreamHandler.class);

    private final ObjectMapper objectMapper;
    private final CompanyRepository companyRepository;
    private final QuoteSubscriptions subscriptions;

    /** 세션 번호 → 어댑터. 생존 확인이 전체를 돌아야 해서 장부와 별개로 들고 있다. */
    private final Map<String, WebSocketQuoteSubscriber> bySession = new ConcurrentHashMap<>();

    public QuoteStreamHandler(ObjectMapper objectMapper, CompanyRepository companyRepository,
            QuoteSubscriptions subscriptions) {
        this.objectMapper = objectMapper;
        this.companyRepository = companyRepository;
        this.subscriptions = subscriptions;
    }

    @Override
    public void afterConnectionEstablished(WebSocketSession session) {
        bySession.put(session.getId(), new WebSocketQuoteSubscriber(session, objectMapper));
        log.debug("시세 통로 열림: {}", session.getId());
    }

    @Override
    protected void handleTextMessage(WebSocketSession session, TextMessage message) {
        WebSocketQuoteSubscriber subscriber = bySession.get(session.getId());
        if (subscriber == null) {
            return;
        }
        QuoteStreamMessages.Inbound inbound;
        try {
            inbound = objectMapper.readValue(message.getPayload(), QuoteStreamMessages.Inbound.class);
        } catch (Exception e) {
            // 읽지 못한 한 건 때문에 연결을 끊지 않는다. 다음 메시지가 정상이면 계속 쓴다.
            log.debug("읽지 못한 메시지를 버린다: {}", session.getId());
            return;
        }

        if (inbound.isPong()) {
            subscriber.markSeen();
            return;
        }
        if (inbound.isSubscribe()) {
            applySubscription(subscriber, inbound.companyIdsOrEmpty());
        }
    }

    /**
     * 구독 목록을 요청대로 맞춘다. 모르는 종목은 <b>골라내고 나머지는 반영한다.</b>
     *
     * <p>전부 거부하면 목록에 종목 하나가 잘못 들어간 순간 나머지 마흔일곱 종목의 시세가 함께
     * 멈춘다. 화면은 그것을 "시세가 안 온다"로만 볼 수 있어 원인을 찾기 어렵다.
     */
    private void applySubscription(WebSocketQuoteSubscriber subscriber, List<Long> requested) {
        Set<Long> allowed = new LinkedHashSet<>();
        List<Long> denied = new ArrayList<>();
        for (Long companyId : requested) {
            if (companyId != null && companyRepository.existsById(companyId)) {
                allowed.add(companyId);
            } else {
                denied.add(companyId);
            }
        }
        subscriptions.setSubscriptions(subscriber, allowed);
        if (!denied.isEmpty()) {
            subscriber.send(QuoteStreamMessages.Error.subscriptionDenied(denied));
        }
    }

    @Override
    public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
        forget(session.getId());
        log.debug("시세 통로 닫힘: {} ({})", session.getId(), status.getCode());
    }

    @Override
    public void handleTransportError(WebSocketSession session, Throwable exception) {
        forget(session.getId());
    }

    /**
     * 연결 하나를 장부에서 완전히 지운다.
     *
     * <p><b>장부와 연결의 수명이 같아야 한다</b>(FR-007). 남겨 두면 아무에게도 닿지 않는 값을 계속
     * 만들고, 그 종목은 영영 "누군가 보고 있는" 상태로 남는다.
     */
    void forget(String sessionId) {
        WebSocketQuoteSubscriber subscriber = bySession.remove(sessionId);
        if (subscriber != null) {
            subscriptions.remove(subscriber);
        }
    }

    /** 생존 확인이 돌 대상. {@link QuoteStreamPublisher}가 쓴다. */
    Collection<WebSocketQuoteSubscriber> openSubscribers() {
        return bySession.values();
    }

    /** 지표용 — 지금 열려 있는 시세 연결 수(FR-030). */
    public int connectionCount() {
        return bySession.size();
    }
}
