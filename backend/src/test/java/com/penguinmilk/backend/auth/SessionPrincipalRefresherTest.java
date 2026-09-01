package com.penguinmilk.backend.auth;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.oidc.OidcIdToken;
import org.springframework.security.oauth2.core.oidc.user.DefaultOidcUser;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;

/**
 * T041 — 닉네임 확정 직후 세션 principal 교체.
 * 확정하고도 세션이 ROLE_PENDING이면 사용자는 방금 만든 계정으로 아무 데도 못 간다(재로그인해야 한다).
 *
 * <p>MockMvc가 아니라 순수 요청·응답으로 확인한다: spring-security-test의 {@code oidcLogin()}은
 * 앱의 SecurityContextRepository를 요청 속성에 저장하는 테스트용 구현으로 바꿔치기해서,
 * MockMvc 안에서는 세션에 실제로 무엇이 저장됐는지 볼 수 없다.
 */
class SessionPrincipalRefresherTest {

    private final SessionPrincipalRefresher refresher = new SessionPrincipalRefresher();

    private static PenguinPrincipal pending(String googleSub) {
        OidcIdToken token = new OidcIdToken("provider-token", Instant.now(), Instant.now().plusSeconds(3600),
                Map.of("sub", googleSub));
        var providerUser = new DefaultOidcUser(List.of(new SimpleGrantedAuthority("OIDC_USER")), token);
        return PenguinPrincipal.of(providerUser, null, null);
    }

    private static SecurityContext savedContext(MockHttpServletRequest request) {
        return (SecurityContext) request.getSession(false)
                .getAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY);
    }

    @Test
    void confirm_replacesPendingPrincipalWithConfirmedOneInSession() {
        PenguinPrincipal before = pending("mock-sub-refresh");
        assertThat(before.nicknameConfirmed()).isFalse();
        MockHttpServletRequest request = new MockHttpServletRequest();
        MockHttpServletResponse response = new MockHttpServletResponse();

        refresher.confirm(before, 42L, "펭귄세션", request, response);

        PenguinPrincipal after = (PenguinPrincipal) savedContext(request).getAuthentication().getPrincipal();
        assertThat(after.nicknameConfirmed()).isTrue();
        assertThat(after.userId()).isEqualTo(42L);
        assertThat(after.nickname()).isEqualTo("펭귄세션");
        assertThat(after.getAuthorities()).extracting("authority")
                .containsExactly(PenguinPrincipal.ROLE_USER);
    }

    /** sub는 유지되고 PII는 새로 붙지 않는다(헌법 VII). */
    @Test
    void confirm_keepsOnlySubClaim() {
        MockHttpServletRequest request = new MockHttpServletRequest();

        refresher.confirm(pending("mock-sub-refresh"), 42L, "펭귄세션", request, new MockHttpServletResponse());

        PenguinPrincipal after = (PenguinPrincipal) savedContext(request).getAuthentication().getPrincipal();
        assertThat(after.googleSub()).isEqualTo("mock-sub-refresh");
        assertThat(after.getAttributes()).containsOnlyKeys("sub");
        assertThat(after.getIdToken().getTokenValue()).isEqualTo("[redacted]");
    }

    /** SecurityContextHolder도 같은 요청 안에서 바로 새 principal을 본다. */
    @Test
    void confirm_updatesSecurityContextHolderForTheRestOfTheRequest() {
        try {
            refresher.confirm(pending("mock-sub-refresh"), 42L, "펭귄세션",
                    new MockHttpServletRequest(), new MockHttpServletResponse());

            var authentication = SecurityContextHolder.getContext().getAuthentication();
            assertThat(authentication).isInstanceOf(OAuth2AuthenticationToken.class);
            assertThat(((PenguinPrincipal) authentication.getPrincipal()).userId()).isEqualTo(42L);
        } finally {
            SecurityContextHolder.clearContext();
        }
    }
}
