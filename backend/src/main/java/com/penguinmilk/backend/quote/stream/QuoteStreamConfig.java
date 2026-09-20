package com.penguinmilk.backend.quote.stream;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.socket.config.annotation.EnableWebSocket;
import org.springframework.web.socket.config.annotation.WebSocketConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistry;

/**
 * 시세 통로 배선 (011 FR-011·FR-028).
 *
 * <p><b>게이트 하나가 전송까지 함께 가른다.</b> {@code penguin.quotes.stream.enabled}가 꺼져 있으면
 * 이 설정도 핸들러도 발행기도 만들어지지 않아 통로가 열리지 않는다. 브로커가 없는 {@code core}
 * 프로파일에서 기동이 성공하는 이유이며(헌법 추가 제약), 그 상태에서 화면은 기존 조회 경로로
 * 그대로 동작한다.
 *
 * <p>경로는 이미 인증 없이 열려 있다 — {@code SecurityConfig}의 {@code PERMIT_ALL_GET}에
 * {@code /api/quotes/**}가 있다. 시세는 비로그인도 보므로(002 FR-027) 연결 자체에 인증을 걸지
 * 않는 것이 맞고, 자격 검사는 구독할 때 한다.
 *
 * <h2>오리진을 기본으로 열지 않는다 ★</h2>
 *
 * <p><b>브라우저는 웹소켓 핸드셰이크에 동일 출처 정책을 적용하지 않는다.</b> 서버가 확인하지
 * 않으면 다른 사이트가 열어 둔 탭이 사용자의 쿠키를 실어 이 통로에 붙을 수 있다. 시세 자체는
 * 비로그인도 보는 공개 데이터라 새어 나갈 비밀은 없지만, <b>연결 슬롯과 팬아웃 비용은 우리가
 * 문다.</b>
 *
 * <p>그래서 {@code setAllowedOrigins}를 <b>설정이 있을 때만</b> 부른다. 부르지 않으면 스프링
 * 기본값이 같은 출처만 허용이다. 프론트와 API가 nginx 뒤 같은 호스트에 서므로 기본값으로 충분하고,
 * 다른 출처가 필요해지면 {@code penguin.quotes.stream.allowed-origins}에 적는다.
 */
@Configuration
@EnableWebSocket
@ConditionalOnProperty(name = "penguin.quotes.stream.enabled", havingValue = "true", matchIfMissing = false)
public class QuoteStreamConfig implements WebSocketConfigurer {

    /** 계약 {@code contracts/README.md §①}이 정한 경로. 바꾸면 프론트가 함께 바뀌어야 한다. */
    public static final String PATH = "/api/quotes/stream";

    private final QuoteStreamHandler handler;
    private final String[] allowedOrigins;

    public QuoteStreamConfig(QuoteStreamHandler handler,
            @Value("${penguin.quotes.stream.allowed-origins:}") String[] allowedOrigins) {
        this.handler = handler;
        this.allowedOrigins = allowedOrigins;
    }

    @Override
    public void registerWebSocketHandlers(WebSocketHandlerRegistry registry) {
        var registration = registry.addHandler(handler, PATH);
        if (allowedOrigins.length > 0) {
            registration.setAllowedOrigins(allowedOrigins);
        }
    }
}
