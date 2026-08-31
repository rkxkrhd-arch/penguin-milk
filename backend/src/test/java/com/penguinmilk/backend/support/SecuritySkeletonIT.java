package com.penguinmilk.backend.support;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.oidcLogin;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.penguinmilk.backend.auth.PenguinPrincipal;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.core.oidc.OidcIdToken;
import org.springframework.security.oauth2.core.oidc.user.DefaultOidcUser;
import org.springframework.test.web.servlet.MockMvc;

/**
 * 보안 골격 검증(T018 보강) — 401/403이 공통 Error 형식으로, CSRF 경계가 상태 변경 요청에 걸리는지.
 * 전체 로그인 흐름(returnTo 등)은 US4 SecurityConfigIT(T064)에서.
 */
@SpringBootTest
@AutoConfigureMockMvc
class SecuritySkeletonIT extends PostgresRedisContainers {

    @Autowired
    private MockMvc mvc;

    private static PenguinPrincipal principal(Long userId, String nickname) {
        OidcIdToken token = new OidcIdToken("provider-token", Instant.now(), Instant.now().plusSeconds(3600),
                Map.of("sub", "mock-sub-it"));
        var providerUser = new DefaultOidcUser(List.of(new SimpleGrantedAuthority("OIDC_USER")), token);
        return PenguinPrincipal.of(providerUser, userId, nickname);
    }

    @Test
    void anonymousProtectedGet_returns401ErrorContract() throws Exception {
        mvc.perform(get("/api/wallet"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"))
                .andExpect(jsonPath("$.retryable").value(false))
                .andExpect(jsonPath("$.requestId").isNotEmpty());
    }

    @Test
    void pendingPrincipal_returns403NicknameRequired() throws Exception {
        mvc.perform(get("/api/wallet")
                        .with(oidcLogin().oidcUser(principal(null, null))))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("NICKNAME_REQUIRED"));
    }

    @Test
    void confirmedPrincipal_passesSecurity() throws Exception {
        // /api/wallet 구현은 US1(T044) — 보안을 통과해 404 NOT_FOUND까지 온 것이 ROLE_USER 통과 증거
        mvc.perform(get("/api/wallet")
                        .with(oidcLogin().oidcUser(principal(1L, "penguin1"))))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("NOT_FOUND"));
    }

    @Test
    void stateChangingRequestWithoutCsrf_isRejectedAsErrorContract() throws Exception {
        mvc.perform(post("/api/users/me/nickname")
                        .with(oidcLogin().oidcUser(principal(null, null)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nickname\":\"pengu\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION"));
    }

    @Test
    void stateChangingRequestWithCsrf_passesCsrfBoundary() throws Exception {
        // CSRF 통과 + ROLE_USER 인가 통과 후 미구현 경로라 404 — CSRF 거부(400)와 구분된다. 구현은 US1(T041~T042).
        // pending 사용자가 이 경로를 호출할 수 있게 여는 것은 US1 T043(SecurityConfig 보강) 몫.
        mvc.perform(post("/api/users/me/nickname")
                        .with(oidcLogin().oidcUser(principal(1L, "penguin1")))
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nickname\":\"pengu\"}"))
                .andExpect(status().isNotFound());
    }

    @Test
    void anonymousPermitAllGet_stays200() throws Exception {
        mvc.perform(get("/api/auth/me"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.authenticated").value(false));
    }
}
