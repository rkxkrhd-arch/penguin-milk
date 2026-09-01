package com.penguinmilk.backend.user;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.doThrow;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.oidcLogin;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.penguinmilk.backend.auth.PenguinPrincipal;
import com.penguinmilk.backend.common.config.Constants;
import com.penguinmilk.backend.support.CsrfCookie;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import com.penguinmilk.backend.wallet.Wallet;
import com.penguinmilk.backend.wallet.WalletRepository;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.SpyBean;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.MediaType;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.core.oidc.OidcIdToken;
import org.springframework.security.oauth2.core.oidc.user.DefaultOidcUser;
import org.springframework.test.web.servlet.MockMvc;

/**
 * T038 — 돈 경로. 닉네임 확정 = 계정 생성 + live 지갑 ₩10,000,000 지급이 한 트랜잭션(FR-003·004·024·025).
 * 지갑 INSERT가 실패하면 users 행도 남지 않는다 — 시드 없는 계정이 생기면 랭킹·매매가 전부 어긋난다.
 * 확정 직후의 세션 principal 교체는 SessionPrincipalRefresherTest가 따로 본다.
 * 픽스처는 seed(R__006) 사용자 3명(penguin1~3).
 */
@SpringBootTest
@AutoConfigureMockMvc
class SeedGrantIT extends PostgresRedisContainers {

    @Autowired
    private MockMvc mvc;

    @SpyBean
    private UserRepository userRepository;

    @SpyBean
    private WalletRepository walletRepository;

    /** 이 테스트가 만든 계정만 지운다 — 컨테이너 DB는 다른 IT와 공유한다(seed 3명은 그대로 둔다). */
    @AfterEach
    void removeAccountsCreatedHere() {
        for (String googleSub : List.of("mock-sub-seed-grant")) {
            userRepository.findByGoogleSub(googleSub)
                    .ifPresent(user -> userRepository.deleteById(user.getId()));   // wallet은 CASCADE
        }
    }

    /** 구글 인증만 마친 세션(닉네임 미확정, ROLE_PENDING). */
    private static PenguinPrincipal pending(String googleSub) {
        OidcIdToken token = new OidcIdToken("provider-token", Instant.now(), Instant.now().plusSeconds(3600),
                Map.of("sub", googleSub));
        var providerUser = new DefaultOidcUser(List.of(new SimpleGrantedAuthority("OIDC_USER")), token);
        return PenguinPrincipal.of(providerUser, null, null);
    }

    @Test
    void confirmNickname_createsUserAndSeededLiveWallet() throws Exception {
        mvc.perform(post("/api/users/me/nickname")
                        .with(oidcLogin().oidcUser(pending("mock-sub-seed-grant")))
                        .with(CsrfCookie.of(CsrfCookie.obtain(mvc)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nickname\":\"펭귄new1\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.authenticated").value(true))
                .andExpect(jsonPath("$.nicknameConfirmed").value(true))
                .andExpect(jsonPath("$.user.nickname").value("펭귄new1"))
                .andExpect(jsonPath("$.user.id").isNumber());

        User user = userRepository.findByGoogleSub("mock-sub-seed-grant").orElseThrow();
        Wallet wallet = walletRepository.findByUserIdAndKind(user.getId(), Wallet.KIND_LIVE).orElseThrow();

        assertThat(wallet.getCashKrw()).isEqualTo(Constants.SEED_KRW);
        assertThat(wallet.getCashKrw()).isEqualTo(10_000_000L);
        assertThat(wallet.getKind()).isEqualTo("live");
        assertThat(wallet.getRunId()).isNull();
    }
    /** 이미 확정한 계정이 다시 확정을 시도하면 재지급 없이 409 — 시드 재지급 구멍을 막는다(FR-024). */
    @Test
    void reconfirmWithSameGoogleSub_conflictsAndGrantsNothing() throws Exception {
        long walletsBefore = walletRepository.count();

        mvc.perform(post("/api/users/me/nickname")
                        .with(oidcLogin().oidcUser(pending("mock-sub-1")))
                        .with(CsrfCookie.of(CsrfCookie.obtain(mvc)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nickname\":\"펭귄재확정\"}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("NICKNAME_TAKEN"));

        assertThat(walletRepository.count()).isEqualTo(walletsBefore);
        assertThat(userRepository.existsByNicknameIgnoreCase("펭귄재확정")).isFalse();
    }

    /** 대소문자만 다른 닉네임은 중복이다(ux_users_nickname_ci). */
    @Test
    void nicknameDifferingOnlyByCase_conflicts() throws Exception {
        mvc.perform(post("/api/users/me/nickname")
                        .with(oidcLogin().oidcUser(pending("mock-sub-case")))
                        .with(CsrfCookie.of(CsrfCookie.obtain(mvc)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nickname\":\"PENGUIN2\"}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("NICKNAME_TAKEN"));

        assertThat(userRepository.findByGoogleSub("mock-sub-case")).isEmpty();
    }

    @Test
    void malformedNickname_isValidationError() throws Exception {
        mvc.perform(post("/api/users/me/nickname")
                        .with(oidcLogin().oidcUser(pending("mock-sub-format")))
                        .with(CsrfCookie.of(CsrfCookie.obtain(mvc)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nickname\":\"a\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION"));

        assertThat(userRepository.findByGoogleSub("mock-sub-format")).isEmpty();
    }

    /** 지갑 INSERT 실패 → users도 롤백. 시드 없는 계정이 남으면 안 된다. */
    @Test
    void walletInsertFailure_rollsBackUserRow() throws Exception {
        doThrow(new DataIntegrityViolationException("wallet insert failed"))
                .when(walletRepository).save(any(Wallet.class));

        mvc.perform(post("/api/users/me/nickname")
                        .with(oidcLogin().oidcUser(pending("mock-sub-rollback")))
                        .with(CsrfCookie.of(CsrfCookie.obtain(mvc)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nickname\":\"롤백테스트\"}"))
                .andExpect(status().is5xxServerError());

        assertThat(userRepository.findByGoogleSub("mock-sub-rollback")).isEmpty();
        assertThat(userRepository.existsByNicknameIgnoreCase("롤백테스트")).isFalse();
    }

    /** 닉네임 실시간 검사는 비로그인도 호출한다(security: []). */
    @Test
    void nicknameAvailability_isPublicAndCaseInsensitive() throws Exception {
        mvc.perform(get("/api/users/nickname-available").param("nickname", "PENGUIN1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.available").value(false))
                .andExpect(jsonPath("$.reason").value(NicknameService.REASON_TAKEN));

        mvc.perform(get("/api/users/nickname-available").param("nickname", "아무도안쓴닉"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.available").value(true))
                .andExpect(jsonPath("$.reason").doesNotExist());   // 계약의 enum에 null은 없다

        mvc.perform(get("/api/users/nickname-available").param("nickname", "a"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.available").value(false))
                .andExpect(jsonPath("$.reason").value(NicknameService.REASON_FORMAT));
    }

    /**
     * 같은 계정이 동시에 두 번 확정을 시도한 경우 — 409여야 한다.
     *
     * <p>서비스는 먼저 {@code findByGoogleSub}로 걸러 내지만, 두 요청이 그 조회를 나란히 통과할 수
     * 있다(TOCTOU). 그때 DB의 {@code users_google_sub_key}가 하나를 막는데, 전역 핸들러가 그 제약을
     * 모르면 500 INTERNAL이 나가 계약("이미 확정된 계정도 409")과 어긋난다.
     * 실제 스레드 경합은 창이 좁아 불안정하므로, 사전 조회가 비어 있는 순간을 스텁으로 재현한다.
     */
    @Test
    void confirmThatSlipsPastThePreCheck_stillConflicts() throws Exception {
        doReturn(Optional.empty()).when(userRepository).findByGoogleSub("mock-sub-1");
        long usersBefore = userRepository.count();

        mvc.perform(post("/api/users/me/nickname")
                        .with(oidcLogin().oidcUser(pending("mock-sub-1")))
                        .with(CsrfCookie.of(CsrfCookie.obtain(mvc)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nickname\":\"펭귄동시\"}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("NICKNAME_TAKEN"));

        assertThat(userRepository.count()).as("계정이 새로 생기면 안 된다").isEqualTo(usersBefore);
    }

    /**
     * 확정 직후 세션 principal이 ROLE_USER로 바뀌는지는 {@code SessionPrincipalRefresherTest}가 본다.
     *
     * <p>여기서 통합 검증을 하지 않는 이유: MockMvc에서는 관찰이 불가능하다.
     * {@code oidcLogin()}은 앱의 SecurityContextRepository를 요청 속성 저장 구현으로 바꿔치고
     * 요청이 끝나면 세션을 원래 컨텍스트로 되돌린다. 그 바꿔치기는 애플리케이션 컨텍스트의 필터
     * 인스턴스에 남아, 세션에 컨텍스트를 직접 심는 방식(oidcLogin 미사용)도 401이 된다.
     * 실제 서블릿 컨테이너로 올리면 이번엔 구글 로그인을 통과할 방법이 없다 — 로그인 자체가
     * 외부 공급자에 위임돼 있기 때문이다(헌법 VII).
     *
     * <p>저장 동작 자체는 확인했다: 확정 요청 안에서 세션을 다시 읽으면
     * {@code SPRING_SECURITY_CONTEXT}에 ROLE_USER 컨텍스트가 들어 있다.
     * 브라우저 흐름 전체는 quickstart §1 US1 수동 시나리오(실제 구글 자격 증명 필요)가 덮는다.
     */
}
