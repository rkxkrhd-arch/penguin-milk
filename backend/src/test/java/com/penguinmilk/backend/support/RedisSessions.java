package com.penguinmilk.backend.support;

import com.penguinmilk.backend.auth.PenguinPrincipal;
import jakarta.servlet.Filter;
import jakarta.servlet.http.Cookie;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.oidc.OidcIdToken;
import org.springframework.security.oauth2.core.oidc.user.DefaultOidcUser;
import org.springframework.security.web.FilterChainProxy;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.session.FindByIndexNameSessionRepository;
import org.springframework.session.Session;
import org.springframework.session.SessionRepository;
import org.springframework.session.web.http.CookieSerializer;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

/**
 * <b>진짜 Redis 세션</b>을 만들어 브라우저처럼 SESSION 쿠키로 요청을 보낸다 — 로그아웃·탈퇴(US5) 전용 도구.
 *
 * <p>왜 {@code oidcLogin()}이나 {@code MockHttpSession}으로는 안 되는가:
 * <ul>
 *   <li>{@code oidcLogin()}은 앱의 SecurityContextRepository를 요청 속성 저장 구현으로 바꿔친다 —
 *       세션이 실제로 지워졌는지 볼 수 없다(SeedGrantIT 말미 주석 참고).</li>
 *   <li>{@code MockHttpSession}은 메모리 안의 가짜다. "다른 기기 세션까지 지운다"(FR-009)는
 *       Redis의 주체 이름 인덱스로만 성립하므로, 저장소가 진짜여야 검증이 성립한다.</li>
 * </ul>
 *
 * <p>그래서 {@link #mockMvc}는 스프링 세션 필터와 시큐리티 필터 체인만 손으로 끼운 MockMvc를 만든다.
 * 세션 필터가 먼저다 — 시큐리티가 {@code request.getSession()}을 부를 때 이미 Redis 세션이어야 한다.
 */
public final class RedisSessions {

    private final SessionRepository<? extends Session> repository;
    private final CookieSerializer cookieSerializer;

    public RedisSessions(SessionRepository<? extends Session> repository, CookieSerializer cookieSerializer) {
        this.repository = repository;
        this.cookieSerializer = cookieSerializer;
    }

    /** 세션 필터 → 시큐리티 필터 순으로 끼운 MockMvc. {@code springSecurity()} 설정자는 일부러 쓰지 않는다. */
    public static MockMvc mockMvc(WebApplicationContext context, Filter sessionRepositoryFilter,
            FilterChainProxy springSecurityFilterChain) {
        return MockMvcBuilders.webAppContextSetup(context)
                .addFilters(sessionRepositoryFilter, springSecurityFilterChain)
                .build();
    }

    /** 닉네임까지 확정한 로그인 세션(ROLE_USER)을 하나 만든다. 반환값은 그 세션의 SESSION 쿠키. */
    public Cookie signIn(String googleSub, long userId, String nickname) {
        return create(principal(googleSub, userId, nickname));
    }

    /** 구글 인증만 마친 세션(ROLE_PENDING) — 아직 users 행이 없다. */
    public Cookie signInPending(String googleSub) {
        return create(principal(googleSub, null, null));
    }

    /** 이 사람 앞으로 Redis에 남아 있는 세션 수. 탈퇴 후 0이어야 한다(SC-006). */
    public int countSessionsOf(String googleSub) {
        return indexed().findByPrincipalName(googleSub).size();
    }

    /** 테스트끼리 세션을 물려주지 않도록 비운다 — 컨테이너 Redis는 클래스 사이에서 공유된다. */
    public void clearSessionsOf(String googleSub) {
        indexed().findByPrincipalName(googleSub).keySet().forEach(repository::deleteById);
    }

    private FindByIndexNameSessionRepository<? extends Session> indexed() {
        if (repository instanceof FindByIndexNameSessionRepository<? extends Session> byName) {
            return byName;
        }
        throw new IllegalStateException(
                "주체 이름 인덱스가 없는 저장소다 — spring.session.redis.repository-type=indexed 확인");
    }

    public static PenguinPrincipal principal(String googleSub, Long userId, String nickname) {
        OidcIdToken token = new OidcIdToken("provider-token", Instant.now(), Instant.now().plusSeconds(3600),
                Map.of("sub", googleSub));
        var providerUser = new DefaultOidcUser(List.of(new SimpleGrantedAuthority("OIDC_USER")), token);
        return PenguinPrincipal.of(providerUser, userId, nickname);
    }

    private Cookie create(PenguinPrincipal principal) {
        SecurityContext securityContext = SecurityContextHolder.createEmptyContext();
        securityContext.setAuthentication(
                new OAuth2AuthenticationToken(principal, principal.getAuthorities(), "google"));

        Session session = repository.createSession();
        session.setAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY, securityContext);
        // 주체 이름 인덱스는 저장 시점에 이 컨텍스트의 authentication.name(= 구글 sub)에서 뽑힌다.
        save(session);
        return sessionCookie(session.getId());
    }

    /**
     * {@code SessionRepository<S>}는 자기 타입의 세션만 저장할 수 있는데, 주입은 와일드카드로 받는다
     * (구현 세션 타입은 Spring Session 내부 클래스다). 방금 {@code createSession()}이 만든 것을
     * 그대로 되돌려 주는 자리라 타입은 실제로 맞는다 — 그 사실을 컴파일러에 알려 줄 방법이 없을 뿐이다.
     */
    @SuppressWarnings({"unchecked", "rawtypes"})
    private void save(Session session) {
        ((SessionRepository) repository).save(session);
    }

    /** 쿠키 값 인코딩(기본은 Base64)은 라이브러리 몫 — 직접 만들지 않고 앱이 쓰는 직렬화기에 맡긴다. */
    private Cookie sessionCookie(String sessionId) {
        MockHttpServletResponse response = new MockHttpServletResponse();
        cookieSerializer.writeCookieValue(
                new CookieSerializer.CookieValue(new MockHttpServletRequest(), response, sessionId));
        Cookie cookie = response.getCookie("SESSION");
        if (cookie == null) {
            throw new IllegalStateException("SESSION 쿠키를 만들지 못했다 — 쿠키 이름 설정 확인");
        }
        return cookie;
    }
}
