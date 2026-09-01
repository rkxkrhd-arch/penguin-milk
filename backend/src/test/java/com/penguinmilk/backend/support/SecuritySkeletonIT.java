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
 * 여기서 보는 건 문지기뿐이다: 문을 통과했다는 증거로 "보안이 아닌 이유의 응답"을 확인한다.
 * 전체 로그인 흐름(returnTo 등)은 US4 SecurityConfigIT(T064)에서.
 */
@SpringBootTest
@AutoConfigureMockMvc
class SecuritySkeletonIT extends PostgresRedisContainers {

    /** seed에 없는 사용자 번호 — 보안을 통과한 뒤 "지갑 없음"으로 끝나게 해 데이터를 건드리지 않는다. */
    private static final long UNKNOWN_USER_ID = 999_999L;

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

    /** 보안을 통과해 도메인 응답(지갑 없음)까지 온 것이 ROLE_USER 통과 증거 — 401·403이 아니다. */
    @Test
    void confirmedPrincipal_passesSecurity() throws Exception {
        mvc.perform(get("/api/wallet")
                        .with(oidcLogin().oidcUser(principal(UNKNOWN_USER_ID, "penguin1"))))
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

    /**
     * CSRF 토큰을 실으면 경계를 통과한다 — 이미 쓰이는 닉네임이라 409로 끝나므로 계정이 새로 생기지 않는다.
     * CSRF 거부(400 VALIDATION)와 확실히 구분된다.
     */
    @Test
    void stateChangingRequestWithCsrf_passesCsrfBoundary() throws Exception {
        mvc.perform(post("/api/users/me/nickname")
                        .with(oidcLogin().oidcUser(principal(null, null)))
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nickname\":\"penguin1\"}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("NICKNAME_TAKEN"));
    }

    @Test
    void anonymousPermitAllGet_stays200() throws Exception {
        mvc.perform(get("/api/auth/me"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.authenticated").value(false));
    }
}
