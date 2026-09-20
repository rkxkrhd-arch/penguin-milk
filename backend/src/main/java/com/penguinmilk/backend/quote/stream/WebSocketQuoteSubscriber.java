package com.penguinmilk.backend.quote.stream;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.time.Instant;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;

/**
 * 웹소켓 연결 하나를 {@link QuoteSubscriber}로 보이게 하는 어댑터.
 *
 * <p><b>전파 계층이 웹소켓을 알지 못하게 하는 자리가 여기다</b>(011 FR-008). 장부에 들어가는 것은
 * 이 객체이고, 장부는 이것이 소켓인지 SSE인지 테스트 더블인지 모른다.
 *
 * <h2>보내기를 직렬화한다</h2>
 *
 * <p>{@code WebSocketSession}은 <b>동시 전송에 안전하지 않다.</b> 플러시 루프와 생존 확인이 같은
 * 세션에 동시에 쓰면 프레임이 섞여 클라이언트가 읽지 못하는 바이트가 나간다. 잠금 하나로 막는다.
 *
 * <p>{@code ponytail: 세션마다 잠금 하나. 한 연결의 전송이 다른 연결을 막지 않으므로 이 정도로
 * 충분하고, 보내기가 느려 잠금 경합이 보이면 세션별 송신 큐로 올린다.}
 */
public class WebSocketQuoteSubscriber implements QuoteSubscriber {

    private final WebSocketSession session;
    private final ObjectMapper objectMapper;
    private final Object sendLock = new Object();

    /** 마지막으로 생존 응답을 받은 시각. 연결 시점을 첫 값으로 둔다(FR-017). */
    private final AtomicReference<Instant> lastSeen = new AtomicReference<>(Instant.now());

    /** 열린 순서를 매기는 번호표. 프로세스 안에서만 쓰므로 재시작하면 0부터 다시 센다. */
    private static final AtomicLong SEQUENCE = new AtomicLong();

    /**
     * 몇 번째로 열렸나. 상한을 넘었을 때 <b>가장 오래된 것부터</b> 끊기 위해 필요하다(FR-029).
     *
     * <h4>왜 시각이 아니라 번호인가</h4>
     *
     * <p><b>같은 순간에 열린 연결을 시각으로는 구분하지 못한다.</b> 배포 직후에는 수십 개가 한꺼번에
     * 붙는데 {@code Instant.now()}가 같은 값을 주면 정렬이 무의미해지고 <b>아무나 끊긴다.</b>
     * 번호는 항상 다르다.
     *
     * <p>{@code lastSeen}으로 대신할 수도 없다. 그 값은 생존 응답마다 갱신되므로 활발한 연결이
     * 오래된 연결보다 <b>더 최근</b>으로 보인다. 끊을 대상을 고르는 기준은 얼마나 오래 붙어
     * 있었나이지 얼마나 최근에 말했나가 아니다.
     */
    private final long openSeq = SEQUENCE.incrementAndGet();

    /**
     * 이 연결의 주인. <b>비로그인이면 {@code null}이다</b> — 시세는 로그인 없이도 보기 때문이다
     * (002 FR-027). 사용자당 상한은 주인이 있을 때만 걸 수 있다.
     */
    private final Long ownerId;

    public WebSocketQuoteSubscriber(WebSocketSession session, ObjectMapper objectMapper) {
        this(session, objectMapper, null);
    }

    public WebSocketQuoteSubscriber(WebSocketSession session, ObjectMapper objectMapper, Long ownerId) {
        this.session = session;
        this.objectMapper = objectMapper;
        this.ownerId = ownerId;
    }

    /** 몇 번째로 열렸나. 작을수록 오래된 연결이다. */
    public long openSeq() {
        return openSeq;
    }

    /** 이 연결의 주인. 비로그인이면 {@code null}이다. */
    public Long ownerId() {
        return ownerId;
    }

    @Override
    public void onTick(QuoteTick tick) {
        send(QuoteStreamMessages.Tick.of(tick));
    }

    /**
     * 아무 메시지나 한 건 보낸다.
     *
     * <p><b>예외를 삼키지 않는다.</b> 부르는 쪽(팬아웃 루프)이 실패한 구독자를 장부에서 내리는
     * 책임을 지므로, 여기서 조용히 넘기면 죽은 연결이 장부에 영영 남는다.
     */
    public void send(Object payload) {
        try {
            String json = objectMapper.writeValueAsString(payload);
            synchronized (sendLock) {
                if (session.isOpen()) {
                    session.sendMessage(new TextMessage(json));
                }
            }
        } catch (IOException e) {
            throw new IllegalStateException("시세를 보내지 못했다: " + session.getId(), e);
        }
    }

    /** 생존 응답이 왔다. */
    public void markSeen() {
        lastSeen.set(Instant.now());
    }

    /** 제한 시간 안에 응답이 없었나. 그러면 죽은 연결로 본다. */
    public boolean isStaleSince(Instant deadline) {
        return lastSeen.get().isBefore(deadline);
    }

    public WebSocketSession session() {
        return session;
    }
}
