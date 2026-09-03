package com.penguinmilk.backend.user;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.penguinmilk.backend.auth.PenguinPrincipal;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import jakarta.servlet.http.Cookie;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.oidc.OidcIdToken;
import org.springframework.security.oauth2.core.oidc.user.DefaultOidcUser;
import org.springframework.security.web.FilterChainProxy;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

/**
 * T038 완료 조건 — 닉네임을 확정하면 <b>같은 세션의 다음 요청</b>이 확정된 사용자로 동작한다(FR-003).
 * 확정 응답만 보는 것으로는 부족하다. 세션 저장소와 SecurityContext 필터가 맞물리는 지점이라
 * 단위 테스트가 잡지 못하는 회귀가 나오는 자리다.
 *
 * <p>여기만 MockMvc를 손으로 조립한다. {@code @AutoConfigureMockMvc}는 클래스패스에
 * spring-security-test가 있으면 {@code springSecurity()} 설정자를 자동으로 붙이는데, 그것이
 * 앱의 SecurityContextRepository를 요청 속성 저장 구현으로 바꿔치고 요청이 끝나면 세션을
 * 원래 컨텍스트로 되돌린다 — 확정으로 바뀐 세션을 볼 수 없다. 설정자 없이 실제 필터 체인만
 * 붙이면 앱의 저장소가 그대로 동작한다. 구글 로그인은 {@code oidcLogin()} 대신 세션에 컨텍스트를
 * 심어 대신한다(로그인 자체는 외부 공급자 몫이라 자동 테스트 밖이다, 헌법 VII).
 *
 * <p>덤으로 CSRF 왕복(R-13)도 프론트와 같은 방식으로 지난다 — 쿠키로 받은 토큰을 헤더로 되돌려준다.
 */
@SpringBootTest
@TestPropertySource(properties = "penguin.test.harness=raw-mockmvc")
class NicknameConfirmationSessionIT extends PostgresRedisContainers {

    private static final String GOOGLE_SUB = "mock-sub-session-it";
    private static final String NICKNAME = "펭귄세션";

    @Autowired
    private WebApplicationContext context;

    @Autowired
    private FilterChainProxy springSecurityFilterChain;

    @Autowired
    private UserRepository userRepository;

    private MockMvc mvc;

    @BeforeEach
    void buildMockMvcWithoutTestSecurity() {
        mvc = MockMvcBuilders.webAppContextSetup(context)
                .addFilters(springSecurityFilterChain)
                .build();
    }

    @AfterEach
    void removeAccountCreatedHere() {
        userRepository.findByGoogleSub(GOOGLE_SUB)
                .ifPresent(user -> userRepository.deleteById(user.getId()));   // wallet은 CASCADE
    }

    /** 구글 인증만 마친 세션(닉네임 미확정, ROLE_PENDING)을 만든다. */
    private static MockHttpSession pendingSession() {
        OidcIdToken token = new OidcIdToken("provider-token", Instant.now(), Instant.now().plusSeconds(3600),
                Map.of("sub", GOOGLE_SUB));
        var providerUser = new DefaultOidcUser(List.of(new SimpleGrantedAuthority("OIDC_USER")), token);
        PenguinPrincipal principal = PenguinPrincipal.of(providerUser, null, null);

        SecurityContext securityContext = SecurityContextHolder.createEmptyContext();
        securityContext.setAuthentication(
                new OAuth2AuthenticationToken(principal, principal.getAuthorities(), "google"));

        MockHttpSession session = new MockHttpSession();
        session.setAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY,
                securityContext);
        return session;
    }

    /** 프론트가 하는 것과 같다: 아무 GET이나 한 번 보내 XSRF-TOKEN 쿠키를 받는다(R-13). */
    private Cookie csrfCookie(MockHttpSession session) throws Exception {
        MvcResult result = mvc.perform(get("/api/auth/me").session(session))
                .andExpect(status().isOk())
                .andReturn();
        Cookie cookie = result.getResponse().getCookie("XSRF-TOKEN");
        assertThat(cookie).as("CSRF 쿠키가 내려와야 프론트가 상태 변경 요청을 보낼 수 있다").isNotNull();
        return cookie;
    }

    @Test
    void confirmedSessionIsUsableOnTheNextRequest() throws Exception {
        MockHttpSession session = pendingSession();
        Cookie xsrf = csrfCookie(session);

        mvc.perform(post("/api/users/me/nickname")
                        .session(session)
                        .cookie(xsrf)
                        .header("X-XSRF-TOKEN", xsrf.getValue())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nickname\":\"" + NICKNAME + "\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.nicknameConfirmed").value(true));

        // 재로그인 없이 같은 세션으로 이어진다
        mvc.perform(get("/api/auth/me").session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.authenticated").value(true))
                .andExpect(jsonPath("$.nicknameConfirmed").value(true))
                .andExpect(jsonPath("$.user.nickname").value(NICKNAME));

        // 확정 전에는 403 NICKNAME_REQUIRED로 막히던 경로가 이제 열린다(FR-003)
        mvc.perform(get("/api/wallet").session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.cashKrw").value(10_000_000));
    }

    /** 대조군 — 확정 전 같은 세션은 보호 경로에서 막힌다. */
    @Test
    void pendingSessionIsBlockedBeforeConfirmation() throws Exception {
        MockHttpSession session = pendingSession();

        mvc.perform(get("/api/wallet").session(session))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("NICKNAME_REQUIRED"));

        mvc.perform(get("/api/auth/me").session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.authenticated").value(true))
                .andExpect(jsonPath("$.nicknameConfirmed").value(false));
    }

    /** CSRF 토큰 없이 온 상태 변경 요청은 거부된다(R-13) — 위 성공 경로와 짝을 이룬다. */
    @Test
    void confirmWithoutCsrfTokenIsRejected() throws Exception {
        MockHttpSession session = pendingSession();

        mvc.perform(post("/api/users/me/nickname")
                        .session(session)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nickname\":\"" + NICKNAME + "\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION"));

        assertThat(userRepository.findByGoogleSub(GOOGLE_SUB)).isEmpty();
    }
}
