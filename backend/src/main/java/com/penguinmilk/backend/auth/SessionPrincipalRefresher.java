package com.penguinmilk.backend.auth;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.stereotype.Component;

/**
 * 세션 principal 교체(T041 — 닉네임 확정 직후).
 * userId가 채워지면서 권한이 ROLE_PENDING → ROLE_USER가 되고, 재로그인 없이 보호 경로로 넘어간다.
 * SecurityContext·세션 저장은 인증 계층의 일이라 컨트롤러·서비스가 아니라 여기 모은다.
 */
@Component
public class SessionPrincipalRefresher {

    private static final String DEFAULT_REGISTRATION_ID = "google";

    private final SecurityContextRepository securityContextRepository =
            new HttpSessionSecurityContextRepository();

    /**
     * {@link PenguinPrincipal#of}는 넘겨받은 principal에서 sub만 다시 꺼내므로 PII가 새로 붙지 않는다(헌법 VII).
     */
    public void confirm(PenguinPrincipal principal, long userId, String nickname,
            HttpServletRequest request, HttpServletResponse response) {
        PenguinPrincipal refreshed = PenguinPrincipal.of(principal, userId, nickname);
        Authentication current = SecurityContextHolder.getContext().getAuthentication();
        String registrationId = current instanceof OAuth2AuthenticationToken token
                ? token.getAuthorizedClientRegistrationId()
                : DEFAULT_REGISTRATION_ID;

        SecurityContext context = SecurityContextHolder.createEmptyContext();
        context.setAuthentication(
                new OAuth2AuthenticationToken(refreshed, refreshed.getAuthorities(), registrationId));
        SecurityContextHolder.setContext(context);
        securityContextRepository.saveContext(context, request, response);
    }
}
