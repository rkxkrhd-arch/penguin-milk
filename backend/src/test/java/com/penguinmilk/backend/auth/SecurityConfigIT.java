package com.penguinmilk.backend.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.oidcLogin;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.penguinmilk.backend.support.CsrfCookie;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import jakarta.servlet.http.Cookie;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.oidc.OidcIdToken;
import org.springframework.security.oauth2.core.oidc.user.DefaultOidcUser;
import org.springframework.session.Session;
import org.springframework.session.SessionRepository;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

/**
 * T064 (FR-006·FR-007, US4) — <b>로그인 없이 어디까지 볼 수 있고, 어디서 막히는가.</b>
 *
 * <p>이 서비스는 뉴스·주식을 로그인 없이 열람하게 하고, 돈이 걸린 곳에서만 로그인을 요구한다.
 * 그 경계가 한 칸이라도 어긋나면 둘 중 하나가 된다 — 비로그인 방문자가 첫 화면에서 막히거나(유입 차단),
 * 남의 지갑이 열리거나. 그래서 경로별로 하나씩 못박는다.
 *
 * <p>seed 프로파일을 켜는 이유: 열람 경로가 200을 내려면 현재가·환율이 Redis에 있어야 한다.
 * 없으면 보안이 아니라 데이터 때문에 503이 나서 이 테스트가 무엇을 재는지 흐려진다.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("seed")
class SecurityConfigIT extends PostgresRedisContainers {

    @Autowired
    private MockMvc mvc;

    @Autowired
    private SessionRepository<? extends Session> sessions;

    @Autowired
    private OAuth2SuccessHandler successHandler;

    /** 구글 인증만 마친 세션(닉네임 미확정, ROLE_PENDING). */
    private static PenguinPrincipal pending() {
        OidcIdToken token = new OidcIdToken("provider-token", Instant.now(), Instant.now().plusSeconds(3600),
                Map.of("sub", "mock-sub-pending"));
        var providerUser = new DefaultOidcUser(List.of(new SimpleGrantedAuthority("OIDC_USER")), token);
        return PenguinPrincipal.of(providerUser, null, null);
    }

    /** 로그인 없이 열려 있어야 하는 곳 — 계약에서 {@code security: []}인 경로들(FR-006). */
    @ParameterizedTest
    @ValueSource(strings = {
            "/api/auth/me",
            "/api/companies",
            "/api/fx/usdkrw",
            "/api/quotes/1",
            // 순위표 조회는 열려 있다(AU-06 · 004 FR-005 개정). 아래 `rankingSearchStaysLoginOnly`가
            // 이 개방이 `/api/ranking/**`로 새지 않았음을 함께 지킨다.
            "/api/ranking",
    })
    void anonymousCanBrowse(String path) throws Exception {
        mvc.perform(get(path)).andExpect(status().isOk());
    }

    /** 돈이 걸린 곳은 막힌다. 화면이 로그인 다이얼로그를 띄우려면 공통 Error 형식이어야 한다(FR-007). */
    @ParameterizedTest
    @ValueSource(strings = {
            "/api/wallet",
            "/api/users/me/orders",
    })
    void anonymousIsRejectedWithTheErrorContract(String path) throws Exception {
        mvc.perform(get(path))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"))
                .andExpect(jsonPath("$.retryable").value(false))
                .andExpect(jsonPath("$.requestId").isNotEmpty());
    }

    /**
     * 상태를 바꾸는 요청도 마찬가지다.
     * CSRF 토큰을 실어 보내는 이유 — 토큰이 없으면 CSRF 필터가 인가보다 먼저 400으로 끊어서
     * "비로그인이라 막혔다"를 확인할 수 없다. 여기서 재려는 건 인가 경계다.
     */
    @Test
    void anonymousStateChangeIsUnauthorizedNotJustCsrfRejected() throws Exception {
        var xsrf = CsrfCookie.obtain(mvc);

        mvc.perform(post("/api/orders")
                        .with(CsrfCookie.of(xsrf))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"clientOrderId\":\"00000000-0000-0000-0000-000000000000\","
                                + "\"companyId\":1,\"side\":\"buy\",\"qty\":1,"
                                + "\"saw\":{\"news\":true,\"chart\":true,\"volume\":true,\"fin\":true}}"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
    }

    /**
     * 순위표를 열어 준 것이 그 아래 경로까지 열지 않는다.
     *
     * <p>{@code PERMIT_ALL_GET}에 {@code /api/ranking}만 넣은 것이 의도다 — {@code /**}로 넓히면
     * 닉네임 검색·자동완성이 함께 열리는데, 그 둘은 순위표를 보는 경로가 아니라 라이벌로 등록할
     * 상대를 찾는 경로다(004 FR-024·025). 한 글자 차이라 조용히 새기 쉬워 여기서 못 박는다.
     */
    @ParameterizedTest
    @ValueSource(strings = {
            "/api/ranking/search",
            "/api/ranking/suggest",
    })
    void rankingSearchStaysLoginOnly(String path) throws Exception {
        mvc.perform(get(path).param("q", "penguin"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
    }

    /** 구글 인증은 됐지만 닉네임을 아직 안 정한 상태는 401이 아니라 403이다 — 화면이 갈 곳이 다르다(FR-003). */
    @Test
    void pendingUserGetsNicknameRequiredNotUnauthenticated() throws Exception {
        mvc.perform(get("/api/wallet").with(oidcLogin().oidcUser(pending())))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("NICKNAME_REQUIRED"));
    }

    /** 미확정 상태에서도 인증 상태 조회는 열려 있어야 화면이 다음 행동을 정할 수 있다. */
    @Test
    void pendingUserCanStillReadAuthStatus() throws Exception {
        mvc.perform(get("/api/auth/me").with(oidcLogin().oidcUser(pending())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.authenticated").value(true))
                .andExpect(jsonPath("$.nicknameConfirmed").value(false));
    }

    // ── returnTo 보존 (T065) ──────────────────────────────────────

    /**
     * 로그인을 시작시키고 그 결과 세션을 <b>실제 저장소에서</b> 꺼낸다.
     *
     * <p>{@code MockHttpServletRequest.getSession()}으로는 볼 수 없다 — Spring Session이 세션을
     * Redis에 두기 때문에 목 요청 객체에는 아무것도 남지 않는다. 브라우저가 하는 것과 같이
     * 응답의 SESSION 쿠키를 받아 그 id로 저장소를 조회한다. 값이 진짜로 살아남는지까지 확인된다.
     */
    private Session sessionAfterLoginStart(String returnTo) throws Exception {
        MvcResult result = mvc.perform(get("/oauth2/authorization/google").param("returnTo", returnTo))
                .andExpect(status().is3xxRedirection())
                .andReturn();

        Cookie cookie = result.getResponse().getCookie("SESSION");
        assertThat(cookie).as("로그인 시작에서 세션이 만들어져야 한다").isNotNull();

        Session session = sessions.findById(decodeSessionId(cookie));
        assertThat(session).as("세션이 저장소에 있어야 한다").isNotNull();
        return session;
    }

    /** SESSION 쿠키 값은 base64로 감싼 세션 id다(Spring Session 기본 직렬화). */
    private static String decodeSessionId(Cookie cookie) {
        return new String(Base64.getDecoder().decode(cookie.getValue()), StandardCharsets.UTF_8);
    }

    /** 닉네임까지 확정한 사용자 — 로그인 직후 원래 자리로 바로 가는 쪽. */
    private static PenguinPrincipal confirmed() {
        OidcIdToken token = new OidcIdToken("provider-token", Instant.now(), Instant.now().plusSeconds(3600),
                Map.of("sub", "mock-sub-1"));
        var providerUser = new DefaultOidcUser(List.of(new SimpleGrantedAuthority("OIDC_USER")), token);
        return PenguinPrincipal.of(providerUser, 1L, "penguin1");
    }

    /**
     * 보던 자리를 세션에 적어 둔다. 구글을 다녀오면 콜백 URL에는 returnTo가 없으므로
     * 떠나기 전에 적어 두지 않으면 복귀할 방법이 없다(FR-007, US4-3).
     */
    @Test
    void loginStartRemembersWhereTheUserWas() throws Exception {
        Session session = sessionAfterLoginStart("/stocks/3");

        assertThat((String) session.getAttribute(OAuth2SuccessHandler.RETURN_TO_SESSION_KEY))
                .isEqualTo("/stocks/3");
    }

    /**
     * 외부로 나가는 값은 입구에서 걸러 저장한다 — 세션에 남는 값이 언제나 안전하도록.
     * 이걸 놓치면 방금 로그인한 사용자가 공격자 사이트로 넘어간다.
     */
    @ParameterizedTest
    @ValueSource(strings = {"https://evil.com/steal", "//evil.com", "/\\evil.com", "javascript:alert(1)"})
    void loginStartRefusesToRememberOffOriginTargets(String hostile) throws Exception {
        Session session = sessionAfterLoginStart(hostile);

        assertThat((String) session.getAttribute(OAuth2SuccessHandler.RETURN_TO_SESSION_KEY))
                .as("차단 대상: %s", hostile)
                .isEqualTo("/");
    }

    /** 빈 값으로 시작해도 안전한 기본값이 들어간다 — 남은 값이 다음 로그인에 따라붙지 않게. */
    @Test
    void loginStartWithBlankReturnToFallsBackHome() throws Exception {
        Session session = sessionAfterLoginStart("");

        assertThat((String) session.getAttribute(OAuth2SuccessHandler.RETURN_TO_SESSION_KEY))
                .isEqualTo("/");
    }

    /**
     * 앞선 로그인을 중간에 그만두고 파라미터 없이 다시 시작하면, 옛 목적지가 남아 있으면 안 된다.
     * 남아 있으면 사용자가 누른 적 없는 화면으로 끌려간다 — 로그인 시작마다 자리를 덮어쓰는 이유다.
     */
    @Test
    void loginStartWithoutReturnToClearsWhatThePreviousAttemptLeft() throws Exception {
        MvcResult first = mvc.perform(get("/oauth2/authorization/google").param("returnTo", "/stocks/3"))
                .andExpect(status().is3xxRedirection())
                .andReturn();
        Cookie sessionCookie = first.getResponse().getCookie("SESSION");
        assertThat(sessionCookie).isNotNull();

        // 같은 세션으로, 이번에는 returnTo 없이 다시 로그인 시작
        mvc.perform(get("/oauth2/authorization/google").cookie(sessionCookie))
                .andExpect(status().is3xxRedirection());

        Session session = sessions.findById(decodeSessionId(sessionCookie));
        assertThat(session).isNotNull();
        assertThat((String) session.getAttribute(OAuth2SuccessHandler.RETURN_TO_SESSION_KEY))
                .as("중단한 시도의 목적지가 남으면 안 된다")
                .isEqualTo("/");
    }

    /**
     * T064 완료 조건 — 기억한 자리가 실제 착지점이 되는가.
     *
     * <p>구글 왕복이 필요한 콜백 자체는 자동 테스트로 재현할 수 없다(로그인은 외부 공급자 몫, 헌법 VII).
     * 대신 저장소에 실제로 남은 값을 성공 핸들러에 그대로 넘겨 두 조각이 같은 자리를 가리키는지 본다 —
     * 저장하는 쪽과 읽는 쪽이 다른 키를 쓰는 종류의 어긋남은 여기서 잡힌다.
     * 브라우저 전체 흐름은 quickstart §1 US4가 덮는다.
     */
    @Test
    void theRememberedPlaceBecomesTheLandingPlace() throws Exception {
        Session stored = sessionAfterLoginStart("/stocks/3");

        MockHttpServletRequest callback = new MockHttpServletRequest();
        callback.getSession(true).setAttribute(OAuth2SuccessHandler.RETURN_TO_SESSION_KEY,
                stored.getAttribute(OAuth2SuccessHandler.RETURN_TO_SESSION_KEY));
        MockHttpServletResponse response = new MockHttpServletResponse();

        successHandler.onAuthenticationSuccess(callback, response,
                new OAuth2AuthenticationToken(confirmed(), confirmed().getAuthorities(), "google"));

        assertThat(response.getRedirectedUrl()).isEqualTo("/stocks/3");
    }

    /** 같은 경로로 외부 주소도 확인한다 — 입구에서 걸렀으니 착지점도 기본값이어야 한다. */
    @Test
    void anOffOriginAttemptLandsHome() throws Exception {
        Session stored = sessionAfterLoginStart("https://evil.com/steal");

        MockHttpServletRequest callback = new MockHttpServletRequest();
        callback.getSession(true).setAttribute(OAuth2SuccessHandler.RETURN_TO_SESSION_KEY,
                stored.getAttribute(OAuth2SuccessHandler.RETURN_TO_SESSION_KEY));
        MockHttpServletResponse response = new MockHttpServletResponse();

        successHandler.onAuthenticationSuccess(callback, response,
                new OAuth2AuthenticationToken(confirmed(), confirmed().getAuthorities(), "google"));

        assertThat(response.getRedirectedUrl()).isEqualTo("/");
    }
}
