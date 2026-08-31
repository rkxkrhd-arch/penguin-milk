package com.penguinmilk.backend.auth;

import com.fasterxml.jackson.annotation.JsonInclude;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 공유 계약 ① 인증 상태 — 비로그인이어도 200. 응답에 실명·이메일·프로필 이미지 없음(헌법 VII).
 */
@RestController
public class AuthStatusController {

    @JsonInclude(JsonInclude.Include.ALWAYS)
    public record UserRef(long id, String nickname) {
    }

    @JsonInclude(JsonInclude.Include.ALWAYS)
    public record AuthStatus(boolean authenticated, boolean nicknameConfirmed, UserRef user) {
    }

    @GetMapping("/api/auth/me")
    public AuthStatus me() {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication == null || !authentication.isAuthenticated()
                || !(authentication.getPrincipal() instanceof PenguinPrincipal principal)) {
            return new AuthStatus(false, false, null);
        }
        if (!principal.nicknameConfirmed()) {
            return new AuthStatus(true, false, null);
        }
        return new AuthStatus(true, true, new UserRef(principal.userId(), principal.nickname()));
    }
}
