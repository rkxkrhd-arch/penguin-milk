package com.penguinmilk.backend.quote.stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.penguinmilk.backend.auth.PenguinPrincipal;
import com.penguinmilk.backend.company.CompanyRepository;
import java.util.Set;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;

/**
 * 동시 연결 상한 — 011 FR-029.
 *
 * <p><b>상한이 없으면 연결이 무한히 열린다.</b> 한 사람이 탭을 계속 열거나, 배포로 끊긴 연결이
 * 정리되지 않고 쌓이거나, 스크립트가 붙으면 그만큼 자리가 준다. 연결 하나마다 팬아웃 비용이 붙으므로
 * 어느 시점부터는 남아 있는 사람들의 시세까지 늦어진다.
 *
 * <p><b>넘쳤을 때 새 연결을 거부하지 않고 오래된 것을 끊는다.</b> 새 쪽이 사용자가 지금 보고 있는
 * 화면이다. 거부하면 방금 연 탭이 영영 값을 못 받는다.
 */
class ConnectionCapTest {

    private CompanyRepository companies;
    private QuoteSubscriptions subscriptions;

    @BeforeEach
    void setUp() {
        companies = mock(CompanyRepository.class);
        when(companies.existsById(anyLong())).thenReturn(true);
        subscriptions = new QuoteSubscriptions();
    }

    private QuoteStreamHandler handler(int maxConnections, int maxPerUser) {
        return new QuoteStreamHandler(new ObjectMapper(), companies, subscriptions,
                maxConnections, maxPerUser);
    }

    /** 로그인한 세션을 흉내 낸다. 핸들러는 인증 객체 안의 우리 사용자 번호를 본다. */
    private static FakeWebSocketSession sessionOf(String id, Long userId) {
        FakeWebSocketSession session = new FakeWebSocketSession(id);
        if (userId != null) {
            PenguinPrincipal principal = mock(PenguinPrincipal.class);
            when(principal.userId()).thenReturn(userId);
            session.principal = new UsernamePasswordAuthenticationToken(principal, null, Set.of());
        }
        return session;
    }

    private static FakeWebSocketSession anonymous(String id) {
        return sessionOf(id, null);
    }

    @Test
    @DisplayName("상한 안이면 아무도 끊기지 않는다")
    void underCapNobodyLeaves() {
        QuoteStreamHandler handler = handler(3, 3);
        FakeWebSocketSession first = anonymous("s1");

        handler.afterConnectionEstablished(first);
        handler.afterConnectionEstablished(anonymous("s2"));

        assertThat(first.open).isTrue();
        assertThat(handler.connectionCount()).isEqualTo(2);
    }

    @Test
    @DisplayName("인스턴스 상한을 넘으면 가장 오래된 연결부터 끊는다")
    void instanceCapEvictsOldest() {
        QuoteStreamHandler handler = handler(2, 0);
        FakeWebSocketSession oldest = anonymous("s1");
        FakeWebSocketSession middle = anonymous("s2");
        FakeWebSocketSession newest = anonymous("s3");

        handler.afterConnectionEstablished(oldest);
        handler.afterConnectionEstablished(middle);
        handler.afterConnectionEstablished(newest);

        assertThat(oldest.open).as("가장 오래된 것이 나간다").isFalse();
        assertThat(middle.open).isTrue();
        assertThat(newest.open).as("방금 연 탭은 살아 있어야 한다").isTrue();
        assertThat(handler.connectionCount()).isEqualTo(2);
    }

    /** 화면이 이 코드를 보고 다시 붙지 않는다. 붙으면 끊고 붙기가 끝없이 돈다. */
    @Test
    @DisplayName("상한으로 끊을 때는 정책 위반 코드로 닫는다")
    void closesWithPolicyViolation() {
        QuoteStreamHandler handler = handler(1, 0);
        FakeWebSocketSession oldest = anonymous("s1");

        handler.afterConnectionEstablished(oldest);
        handler.afterConnectionEstablished(anonymous("s2"));

        assertThat(oldest.closedWith).isEqualTo(CloseStatus.POLICY_VIOLATION);
    }

    /** 끊긴 연결이 구독 장부에 남으면 아무에게도 닿지 않는 값을 계속 만든다(FR-007). */
    @Test
    @DisplayName("끊긴 연결은 구독 장부에서도 내려간다")
    void evictedLeavesSubscriptions() throws Exception {
        QuoteStreamHandler handler = handler(1, 0);
        FakeWebSocketSession oldest = anonymous("s1");
        handler.afterConnectionEstablished(oldest);
        handler.handleTextMessage(oldest, new TextMessage("{\"op\":\"subscribe\",\"companyIds\":[1]}"));
        assertThat(subscriptions.watchedCompanies()).containsExactly(1L);

        handler.afterConnectionEstablished(anonymous("s2"));

        assertThat(subscriptions.watchedCompanies()).isEmpty();
    }

    @Test
    @DisplayName("사용자당 상한은 그 사람의 오래된 연결만 끊는다")
    void perUserCapTouchesOnlyThatUser() {
        QuoteStreamHandler handler = handler(0, 2);
        FakeWebSocketSession mineOldest = sessionOf("a1", 7L);
        FakeWebSocketSession other = sessionOf("b1", 8L);

        handler.afterConnectionEstablished(mineOldest);
        handler.afterConnectionEstablished(other);
        handler.afterConnectionEstablished(sessionOf("a2", 7L));
        handler.afterConnectionEstablished(sessionOf("a3", 7L));

        assertThat(mineOldest.open).as("같은 사람의 가장 오래된 연결이 나간다").isFalse();
        assertThat(other.open).as("다른 사람은 영향을 받지 않는다").isTrue();
    }

    /**
     * ★ 시세는 로그인 없이도 본다(002 FR-027). 주인을 알 수 없으니 사용자당 상한을 걸 방법이 없고,
     * 그 구멍은 인스턴스당 상한이 막는다.
     */
    @Test
    @DisplayName("비로그인은 사용자당 상한에 걸리지 않는다")
    void anonymousIgnoresPerUserCap() {
        QuoteStreamHandler handler = handler(0, 1);
        FakeWebSocketSession first = anonymous("s1");

        handler.afterConnectionEstablished(first);
        handler.afterConnectionEstablished(anonymous("s2"));
        handler.afterConnectionEstablished(anonymous("s3"));

        assertThat(first.open).isTrue();
        assertThat(handler.connectionCount()).isEqualTo(3);
    }

    @Test
    @DisplayName("비로그인도 인스턴스 상한에는 걸린다")
    void anonymousStillHitsInstanceCap() {
        QuoteStreamHandler handler = handler(2, 1);
        FakeWebSocketSession first = anonymous("s1");

        handler.afterConnectionEstablished(first);
        handler.afterConnectionEstablished(anonymous("s2"));
        handler.afterConnectionEstablished(anonymous("s3"));

        assertThat(first.open).isFalse();
        assertThat(handler.connectionCount()).isEqualTo(2);
    }

    @Test
    @DisplayName("상한을 0으로 두면 걸지 않는다 — 테스트와 로컬에서 끄는 자리다")
    void zeroMeansNoCap() {
        QuoteStreamHandler handler = handler(0, 0);

        for (int i = 0; i < 10; i += 1) {
            handler.afterConnectionEstablished(anonymous("s" + i));
        }

        assertThat(handler.connectionCount()).isEqualTo(10);
    }
}
