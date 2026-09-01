package com.penguinmilk.backend.auth;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.oidc.OidcIdToken;
import org.springframework.security.oauth2.core.oidc.user.DefaultOidcUser;

/**
 * T047 (FR-003, FR-007) — 로그인 성공 후 어디로 보내는가.
 *
 * <p>두 가지를 본다. 하나는 닉네임 미확정자를 닉네임 화면으로 보내고 원래 가려던 곳을 들려 보내는 것,
 * 다른 하나는 <b>열린 리다이렉트 차단</b>이다. 후자가 없으면 공격자가 만든 링크로 로그인한 사용자가
 * 로그인 직후 외부 사이트로 넘어간다 — 방금 인증을 마친 상태라 가장 속기 쉬운 순간이다.
 */
class OAuth2SuccessHandlerTest {

    private final OAuth2SuccessHandler handler = new OAuth2SuccessHandler();

    private static PenguinPrincipal principal(Long userId, String nickname) {
        OidcIdToken token = new OidcIdToken("provider-token", Instant.now(), Instant.now().plusSeconds(3600),
                Map.of("sub", "mock-sub-success"));
        var providerUser = new DefaultOidcUser(List.of(new SimpleGrantedAuthority("OIDC_USER")), token);
        return PenguinPrincipal.of(providerUser, userId, nickname);
    }

    private static Authentication authentication(PenguinPrincipal principal) {
        return new OAuth2AuthenticationToken(principal, principal.getAuthorities(), "google");
    }

    private String redirectFor(PenguinPrincipal principal, MockHttpServletRequest request) throws Exception {
        MockHttpServletResponse response = new MockHttpServletResponse();
        handler.onAuthenticationSuccess(request, response, authentication(principal));
        return response.getRedirectedUrl();
    }

    private static MockHttpServletRequest requestWithSessionReturnTo(String returnTo) {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.getSession(true).setAttribute(OAuth2SuccessHandler.RETURN_TO_SESSION_KEY, returnTo);
        return request;
    }

    private static MockHttpServletRequest requestWithParamReturnTo(String returnTo) {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setParameter("returnTo", returnTo);
        return request;
    }

    /** 계정이 아직 없으면 닉네임 화면으로 — 원래 가려던 곳은 쿼리로 들려 보낸다. */
    @Test
    void pendingUserGoesToNicknameScreenCarryingReturnTo() throws Exception {
        String target = redirectFor(principal(null, null), requestWithSessionReturnTo("/stocks/3"));

        assertThat(target).isEqualTo("/onboarding/nickname?returnTo=%2Fstocks%2F3");
    }

    @Test
    void confirmedUserGoesStraightToReturnTo() throws Exception {
        String target = redirectFor(principal(7L, "penguin1"), requestWithSessionReturnTo("/wallet"));

        assertThat(target).isEqualTo("/wallet");
    }

    @Test
    void confirmedUserWithoutReturnToGoesHome() throws Exception {
        String target = redirectFor(principal(7L, "penguin1"), new MockHttpServletRequest());

        assertThat(target).isEqualTo("/");
    }

    @Test
    void pendingUserWithoutReturnToStillGetsNicknameScreen() throws Exception {
        String target = redirectFor(principal(null, null), new MockHttpServletRequest());

        assertThat(target).isEqualTo("/onboarding/nickname?returnTo=%2F");
    }

    /**
     * 같은 오리진 상대 경로가 아니면 조용히 기본 착지점으로 보낸다.
     * 판정 결과를 알려 주지 않아야 공격자가 우회 문자열을 더듬어 찾지 못한다.
     */
    @ParameterizedTest
    @ValueSource(strings = {
            "//evil.com",                  // 프로토콜 상대 URL — 브라우저는 외부로 간다
            "https://evil.com/steal",
            "http://evil.com",
            "/\\evil.com",                 // 역슬래시 우회
            "\\\\evil.com",
            "javascript:alert(1)",
            "evil.com",                    // 상대 경로처럼 보이지만 슬래시로 시작하지 않는다
            "  ",
    })
    void offOriginReturnToFallsBackHome(String hostile) throws Exception {
        String target = redirectFor(principal(7L, "penguin1"), requestWithSessionReturnTo(hostile));

        assertThat(target).as("차단 대상: %s", hostile).isEqualTo("/");
    }

    /** 미확정자에게도 같은 차단이 걸린다 — 닉네임 화면을 거쳐도 외부로 나가면 안 된다. */
    @Test
    void offOriginReturnToIsAlsoBlockedForPendingUser() throws Exception {
        String target = redirectFor(principal(null, null), requestWithSessionReturnTo("https://evil.com"));

        assertThat(target).isEqualTo("/onboarding/nickname?returnTo=%2F");
    }

    /** 세션에 보존된 값을 한 번 쓰고 지운다 — 다음 로그인에 남은 값이 따라붙으면 안 된다. */
    @Test
    void sessionReturnToIsConsumedOnce() throws Exception {
        MockHttpServletRequest request = requestWithSessionReturnTo("/ranking");

        assertThat(redirectFor(principal(7L, "penguin1"), request)).isEqualTo("/ranking");
        assertThat(request.getSession(false).getAttribute(OAuth2SuccessHandler.RETURN_TO_SESSION_KEY))
                .isNull();
    }
    /**
     * 콜백 쿼리의 returnTo는 무시한다(T065). 값의 출처는 로그인을 시작할 때 세션에 적어 둔 것 하나다 —
     * 콜백 URL을 읽으면 조작된 링크가 착지점을 정하게 된다. 구글이 붙여 주는 파라미터도 아니다.
     */
    @Test
    void ignoresReturnToOnTheCallbackQuery() throws Exception {
        String target = redirectFor(principal(7L, "penguin1"), requestWithParamReturnTo("/stocks"));

        assertThat(target).isEqualTo("/");
    }
    /** 쿼리스트링이 붙은 경로도 그대로 살린다. */
    @Test
    void keepsQueryStringOnRelativePath() throws Exception {
        String target = redirectFor(principal(7L, "penguin1"),
                requestWithSessionReturnTo("/search?q=반도체&period=1M"));

        assertThat(target).isEqualTo("/search?q=반도체&period=1M");
    }
}
