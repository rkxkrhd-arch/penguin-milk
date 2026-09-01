package com.penguinmilk.backend.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.penguinmilk.backend.support.PostgresRedisContainers;
import com.penguinmilk.backend.support.RedisSessions;
import com.penguinmilk.backend.user.User;
import com.penguinmilk.backend.user.UserRepository;
import jakarta.servlet.Filter;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.web.FilterChainProxy;
import org.springframework.session.Session;
import org.springframework.session.SessionRepository;
import org.springframework.session.web.http.CookieSerializer;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.web.context.WebApplicationContext;

/**
 * T070 — 로그아웃은 <b>부른 세션만</b> 끝낸다(FR-008, spec Edge Case "다른 기기 로그인 유지").
 *
 * <p>한 사람이 노트북(A)과 휴대폰(B)에 동시에 로그인한 상태를 만든 뒤 A만 로그아웃한다.
 * 이 테스트가 지키는 회귀는 두 방향이다 — A가 살아남으면 로그아웃이 안 되는 것이고,
 * B까지 끊기면 탈퇴(FR-009)와 로그아웃의 구분이 사라진다.
 *
 * <p>세션은 Redis에 진짜로 만든다({@link RedisSessions}). 로그아웃의 결과는 "Redis에서 사라졌는가"이므로
 * 가짜 세션으로는 검증할 것이 남지 않는다.
 */
@SpringBootTest
class LogoutIT extends PostgresRedisContainers {

    /** seed(R__006) 사용자 — 로그아웃은 DB를 건드리지 않으므로 픽스처를 그대로 빌려 쓴다. */
    private static final String GOOGLE_SUB = "mock-sub-1";

    @Autowired
    private WebApplicationContext context;

    @Autowired
    @Qualifier("springSessionRepositoryFilter")
    private Filter sessionRepositoryFilter;

    @Autowired
    private FilterChainProxy springSecurityFilterChain;

    @Autowired
    private SessionRepository<? extends Session> sessionRepository;

    @Autowired
    private CookieSerializer cookieSerializer;

    @Autowired
    private UserRepository userRepository;

    private MockMvc mvc;
    private RedisSessions redisSessions;
    private Cookie laptop;
    private Cookie phone;

    @BeforeEach
    void signInOnTwoDevices() {
        mvc = RedisSessions.mockMvc(context, sessionRepositoryFilter, springSecurityFilterChain);
        redisSessions = new RedisSessions(sessionRepository, cookieSerializer);

        redisSessions.clearSessionsOf(GOOGLE_SUB);   // 앞선 테스트가 남긴 세션과 섞이지 않게
        User user = userRepository.findByGoogleSub(GOOGLE_SUB).orElseThrow();
        laptop = redisSessions.signIn(GOOGLE_SUB, user.getId(), user.getNickname());
        phone = redisSessions.signIn(GOOGLE_SUB, user.getId(), user.getNickname());
    }

    @AfterEach
    void removeSessionsCreatedHere() {
        redisSessions.clearSessionsOf(GOOGLE_SUB);
    }

    @Test
    void logoutEndsOnlyTheCallingSession() throws Exception {
        assertAuthenticated(laptop, true);
        assertAuthenticated(phone, true);

        logout(laptop).andExpect(status().isNoContent());

        assertAuthenticated(laptop, false);
        assertAuthenticated(phone, true);
        assertThat(redisSessions.countSessionsOf(GOOGLE_SUB))
                .as("휴대폰 세션 하나만 남아야 한다").isEqualTo(1);

        // 로그아웃한 쪽은 보호 경로에서 401 — 인가 검사가 먼저라 응답 본문 계산 없이 막힌다
        mvc.perform(get("/api/wallet").cookie(laptop))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
    }

    /** CSRF 토큰 없는 로그아웃은 거부된다 — 남의 세션을 끊는 CSRF 공격을 막는 자리다(R-13). */
    @Test
    void logoutWithoutCsrfTokenIsRejectedAndSessionSurvives() throws Exception {
        mvc.perform(post("/api/auth/logout").cookie(laptop))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION"));

        assertAuthenticated(laptop, true);
        assertThat(redisSessions.countSessionsOf(GOOGLE_SUB)).isEqualTo(2);
    }

    /** 비로그인 로그아웃은 401 — 열려 있는 경로가 아니다. */
    @Test
    void logoutWithoutSessionIsUnauthenticated() throws Exception {
        Cookie xsrf = csrfCookie();
        mvc.perform(post("/api/auth/logout").cookie(xsrf).header("X-XSRF-TOKEN", xsrf.getValue()))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
    }

    private org.springframework.test.web.servlet.ResultActions logout(Cookie session) throws Exception {
        Cookie xsrf = csrfCookie();
        return mvc.perform(post("/api/auth/logout")
                .cookie(session, xsrf)
                .header("X-XSRF-TOKEN", xsrf.getValue()));
    }

    /** 프론트와 같은 방식 — 아무 GET이나 한 번 보내 XSRF-TOKEN 쿠키를 받는다(R-13). */
    private Cookie csrfCookie() throws Exception {
        MvcResult result = mvc.perform(get("/api/auth/me")).andExpect(status().isOk()).andReturn();
        Cookie cookie = result.getResponse().getCookie("XSRF-TOKEN");
        assertThat(cookie).as("CSRF 쿠키가 내려와야 프론트가 상태 변경 요청을 보낼 수 있다").isNotNull();
        return cookie;
    }

    private void assertAuthenticated(Cookie session, boolean expected) throws Exception {
        mvc.perform(get("/api/auth/me").cookie(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.authenticated").value(expected));
    }
}
