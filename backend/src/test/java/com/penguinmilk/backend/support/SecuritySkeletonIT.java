package com.penguinmilk.backend.support;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.oidcLogin;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.penguinmilk.backend.auth.PenguinPrincipal;
import jakarta.servlet.http.Cookie;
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
     * 프론트와 같은 방식으로 CSRF를 통과한다 — GET으로 받은 XSRF-TOKEN 쿠키 값을
     * X-XSRF-TOKEN 헤더로 되돌려준다(R-13). spring-security-test의 csrf() 헬퍼는 실제 브라우저와
     * 토큰을 싣는 방식이 달라 여기서는 쓰지 않는다 — 그 차이가 운영에서만 터지는 버그를 가린 적이 있다.
     * 이미 쓰이는 닉네임이라 409로 끝나므로 계정이 새로 생기지 않는다.
     */
    @Test
    void stateChangingRequestWithCsrf_passesCsrfBoundary() throws Exception {
        var pending = oidcLogin().oidcUser(principal(null, null));
        Cookie xsrf = mvc.perform(get("/api/auth/me").with(pending))
                .andReturn().getResponse().getCookie("XSRF-TOKEN");
        assertThat(xsrf).as("CSRF 쿠키가 내려와야 프론트가 상태 변경 요청을 보낼 수 있다").isNotNull();

        mvc.perform(post("/api/users/me/nickname")
                        .with(pending)
                        .cookie(xsrf)
                        .header("X-XSRF-TOKEN", xsrf.getValue())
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
