package com.penguinmilk.backend.user;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.Mockito;

/**
 * T039 — 닉네임 형식·중복 판정(FR-004, R-08).
 * 형식은 Constants.NICKNAME_PATTERN 하나가 진실이고 DB CHECK·계약 Nickname 스키마와 같은 값이다.
 * 중복은 대소문자를 무시한다(ux_users_nickname_ci).
 */
class NicknameServiceTest {

    private final UserRepository userRepository = Mockito.mock(UserRepository.class);
    private final NicknameService service = new NicknameService(userRepository);

    /** 형식 위반은 DB를 보지 않는다 — 디바운스 입력마다 조회가 나가지 않게. */
    @ParameterizedTest
    @ValueSource(strings = {"a", "1234567890123", "펭 귄", "펭귄!", "", " ", "pengu-in"})
    void rejectsMalformedNicknameWithoutTouchingDb(String nickname) {
        NicknameService.Availability result = service.check(nickname);

        assertThat(result.available()).isFalse();
        assertThat(result.reason()).isEqualTo(NicknameService.REASON_FORMAT);
        verify(userRepository, Mockito.never()).existsByNicknameIgnoreCase(anyString());
    }

    @Test
    void rejectsNullNicknameAsFormat() {
        assertThat(service.check(null))
                .isEqualTo(new NicknameService.Availability(false, NicknameService.REASON_FORMAT));
    }

    @ParameterizedTest
    @ValueSource(strings = {"한글abc12", "펭귄", "abcdefghijkl", "펭귄우유12345"})
    void acceptsWellFormedNickname(String nickname) {
        when(userRepository.existsByNicknameIgnoreCase(nickname)).thenReturn(false);

        assertThat(service.check(nickname)).isEqualTo(new NicknameService.Availability(true, null));
    }

    @Test
    void reportsTakenWhenNicknameExists() {
        when(userRepository.existsByNicknameIgnoreCase("penguin1")).thenReturn(true);

        NicknameService.Availability result = service.check("penguin1");

        assertThat(result.available()).isFalse();
        assertThat(result.reason()).isEqualTo(NicknameService.REASON_TAKEN);
    }

    /** 대소문자만 다른 닉네임도 중복이다 — 판정을 리포지토리의 IgnoreCase 조회에 맡긴다. */
    @Test
    void duplicateCheckIgnoresCase() {
        when(userRepository.existsByNicknameIgnoreCase("PENGUIN1")).thenReturn(true);

        assertThat(service.check("PENGUIN1").available()).isFalse();
        verify(userRepository).existsByNicknameIgnoreCase("PENGUIN1");
    }
}
