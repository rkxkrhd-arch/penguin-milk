package com.penguinmilk.backend.quote.stream;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URI;
import java.security.Principal;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpHeaders;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.WebSocketExtension;
import org.springframework.web.socket.WebSocketMessage;
import org.springframework.web.socket.WebSocketSession;

/**
 * 보낸 것을 모아 두는 가짜 세션.
 *
 * <p>실제 소켓 대신 쓴다 — 서버도 도커도 없이 연결 수명과 전송 내용을 검증할 수 있다.
 * 전송이 실패하는 상황도 {@link #failSends}로 만들 수 있어, 끊긴 연결을 장부에서 내리는 경로를
 * 실제로 밟게 할 수 있다.
 */
class FakeWebSocketSession implements WebSocketSession {

    private final String id;
    final List<String> sent = new ArrayList<>();
    boolean open = true;
    boolean failSends;
    CloseStatus closedWith;

    /** 로그인한 세션을 흉내 낼 때 채운다. 비워 두면 비로그인이다(시세는 비로그인도 본다). */
    Principal principal;

    FakeWebSocketSession(String id) {
        this.id = id;
    }

    @Override
    public String getId() {
        return id;
    }

    @Override
    public boolean isOpen() {
        return open;
    }

    @Override
    public void sendMessage(WebSocketMessage<?> message) throws IOException {
        if (failSends) {
            throw new IOException("보내지 못했다");
        }
        sent.add(String.valueOf(message.getPayload()));
    }

    @Override
    public void close() {
        open = false;
    }

    @Override
    public void close(CloseStatus status) {
        open = false;
        closedWith = status;
    }

    // 이하는 이 테스트들이 쓰지 않는 계약이다.
    @Override public URI getUri() { return null; }
    @Override public HttpHeaders getHandshakeHeaders() { return HttpHeaders.EMPTY; }
    @Override public Map<String, Object> getAttributes() { return Map.of(); }
    @Override public Principal getPrincipal() { return principal; }
    @Override public InetSocketAddress getLocalAddress() { return null; }
    @Override public InetSocketAddress getRemoteAddress() { return null; }
    @Override public String getAcceptedProtocol() { return null; }
    @Override public void setTextMessageSizeLimit(int messageSizeLimit) { }
    @Override public int getTextMessageSizeLimit() { return 0; }
    @Override public void setBinaryMessageSizeLimit(int messageSizeLimit) { }
    @Override public int getBinaryMessageSizeLimit() { return 0; }
    @Override public List<WebSocketExtension> getExtensions() { return List.of(); }
}
