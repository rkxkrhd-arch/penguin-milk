package com.penguinmilk.backend.user;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.oidcLogin;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.penguinmilk.backend.auth.PenguinPrincipal;
import com.penguinmilk.backend.common.config.Constants;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import com.penguinmilk.backend.wallet.Wallet;
import com.penguinmilk.backend.wallet.WalletRepository;
import java.time.Instant;
import java.util.List;
import java.util.Map;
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

    @Autowired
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
                        .with(csrf())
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
                        .with(csrf())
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
                        .with(csrf())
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
                        .with(csrf())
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
                        .with(csrf())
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
                .andExpect(jsonPath("$.available").value(true));

        mvc.perform(get("/api/users/nickname-available").param("nickname", "a"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.available").value(false))
                .andExpect(jsonPath("$.reason").value(NicknameService.REASON_FORMAT));
    }
}
