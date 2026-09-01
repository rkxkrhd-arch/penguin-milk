package com.penguinmilk.backend.user;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.oidcLogin;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;


import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.penguinmilk.backend.auth.PenguinPrincipal;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.core.oidc.OidcIdToken;
import org.springframework.security.oauth2.core.oidc.user.DefaultOidcUser;
import org.springframework.test.web.servlet.MockMvc;

/**
 * T048 (SC-005) — 응답·로그에 PII가 없다(헌법 VII).
 * 공급자가 email·name·picture·given_name을 내려도 세션 principal에 안 남고(PrincipalPiiTest),
 * 그 principal로 부른 001 응답에도 안 실린다는 것을 여기서 확인한다.
 * 픽스처는 seed penguin2 — 포지션이 없어 응답에 회사명(company.name)이 섞이지 않는다.
 */
@SpringBootTest
@AutoConfigureMockMvc
class PiiLeakTest extends PostgresRedisContainers {

    private static final String LEAK_EMAIL = "pii-leak@example.com";
    private static final String LEAK_NAME = "실명유출확인";
    private static final String LEAK_PICTURE = "https://lh3.example.com/pii-leak";

    /** 계약 어디에도 나오면 안 되는 키. */
    private static final List<String> FORBIDDEN_KEYS = List.of("email", "name", "picture", "given_name");

    @Autowired
    private MockMvc mvc;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private JdbcTemplate jdbc;

    private ListAppender<ILoggingEvent> logs;
    private Logger rootLogger;

    @BeforeEach
    void captureLogs() {
        rootLogger = (Logger) LoggerFactory.getLogger(Logger.ROOT_LOGGER_NAME);
        logs = new ListAppender<>();   // 레벨은 건드리지 않는다 — 운영 설정(INFO)에서 실제로 남는 줄만 본다
        logs.setContext(rootLogger.getLoggerContext());
        logs.start();
        rootLogger.addAppender(logs);
    }

    @AfterEach
    void removeAccountCreatedHere() {
        userRepository.findByGoogleSub("mock-sub-pii")
                .ifPresent(user -> userRepository.deleteById(user.getId()));   // wallet은 CASCADE
    }

    @AfterEach
    void releaseLogs() {
        rootLogger.detachAppender(logs);
        logs.stop();
    }

    /** 공급자가 PII를 잔뜩 내려준 상황을 재현한 principal. */
    private PenguinPrincipal principalWithProviderPii(Long userId, String nickname) {
        return principalWithProviderPii(userId, nickname, "mock-sub-2");
    }

    private PenguinPrincipal principalWithProviderPii(Long userId, String nickname, String googleSub) {
        OidcIdToken token = new OidcIdToken("provider-token", Instant.now(), Instant.now().plusSeconds(3600),
                Map.of("sub", googleSub,
                        "email", LEAK_EMAIL,
                        "name", LEAK_NAME,
                        "picture", LEAK_PICTURE));
        var providerUser = new DefaultOidcUser(List.of(new SimpleGrantedAuthority("OIDC_USER")), token);
        return PenguinPrincipal.of(providerUser, userId, nickname);
    }

    private User penguin2() {
        return userRepository.findByGoogleSub("mock-sub-2").orElseThrow();
    }

    private void assertNoPii(String body) {
        for (String key : FORBIDDEN_KEYS) {
            assertThat(body).as("응답 JSON에 %s 키가 있으면 안 된다", key).doesNotContain("\"" + key + "\"");
        }
        assertThat(body).doesNotContain(LEAK_EMAIL, LEAK_NAME, LEAK_PICTURE);
    }

    @Test
    void authMeResponseCarriesNoPii() throws Exception {
        User user = penguin2();

        String body = mvc.perform(get("/api/auth/me")
                        .with(oidcLogin().oidcUser(principalWithProviderPii(user.getId(), user.getNickname()))))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();

        assertNoPii(body);
        assertThat(body).contains("\"nicknameConfirmed\":true");
    }

    @Test
    void walletResponseCarriesNoPii() throws Exception {
        User user = penguin2();

        String body = mvc.perform(get("/api/wallet")
                        .with(oidcLogin().oidcUser(principalWithProviderPii(user.getId(), user.getNickname()))))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();

        assertNoPii(body);
        assertThat(body).contains("\"totalAssetKrw\"");
    }

    @Test
    void nicknameAvailabilityResponseCarriesNoPii() throws Exception {
        String body = mvc.perform(get("/api/users/nickname-available").param("nickname", "penguin2"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();

        assertNoPii(body);
    }
    /**
     * 가입 요청 자체도 검사한다 — 공급자 PII를 잔뜩 든 principal로 실제 닉네임을 확정하고,
     * 응답 · 로그 · 저장된 행 어디에도 그 값이 남지 않는지 본다. 신규 구현의 핵심 경로다.
     */
    @Test
    void nicknameConfirmationLeaksNoPiiToResponseLogOrRow() throws Exception {
        String body = mvc.perform(post("/api/users/me/nickname")
                        .with(oidcLogin().oidcUser(principalWithProviderPii(null, null, "mock-sub-pii")))
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nickname\":\"펭귄피아이\"}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();

        assertNoPii(body);
        assertThat(body).contains("\"nicknameConfirmed\":true");

        Map<String, Object> row = jdbc.queryForMap(
                "select * from users where google_sub = ?", "mock-sub-pii");
        assertThat(row.values().stream().map(String::valueOf))
                .as("users 행에 공급자 PII가 저장되면 안 된다")
                .noneMatch(value -> value.contains(LEAK_EMAIL) || value.contains(LEAK_NAME)
                        || value.contains(LEAK_PICTURE));
        assertThat(row.keySet()).containsExactlyInAnyOrder("id", "google_sub", "nickname", "created_at");

        List<String> lines = logs.list.stream().map(ILoggingEvent::getFormattedMessage).toList();
        assertThat(lines).noneMatch(line -> line.contains(LEAK_EMAIL) || line.contains(LEAK_NAME)
                || line.contains(LEAK_PICTURE) || line.contains("펭귄피아이"));
    }


    /** 요청 로그는 requestId·userId까지만 남긴다 — 닉네임·이메일은 한 줄도 없어야 한다. */
    @Test
    void requestLogsCarryNoNicknameOrEmail() throws Exception {
        User user = penguin2();

        mvc.perform(get("/api/wallet")
                        .with(oidcLogin().oidcUser(principalWithProviderPii(user.getId(), user.getNickname()))))
                .andExpect(status().isOk());
        mvc.perform(get("/api/auth/me")
                        .with(oidcLogin().oidcUser(principalWithProviderPii(user.getId(), user.getNickname()))))
                .andExpect(status().isOk());

        List<String> lines = logs.list.stream().map(ILoggingEvent::getFormattedMessage).toList();
        assertThat(lines).isNotEmpty();
        assertThat(lines).noneMatch(line -> line.contains(user.getNickname())
                || line.contains(LEAK_EMAIL)
                || line.contains(LEAK_NAME)
                || line.contains(LEAK_PICTURE));
    }
}
