package com.penguinmilk.backend.auth;

import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 공유 계약 ① 인증 상태 — 비로그인이어도 200. 응답에 실명·이메일·프로필 이미지 없음(헌법 VII).
 * 응답 형태(AuthStatus·UserRef)는 닉네임 확정 응답(T042)과 같은 레코드를 쓴다.
 */
@RestController
public class AuthStatusController {

    @GetMapping("/api/auth/me")
    public AuthStatus me() {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication == null || !authentication.isAuthenticated()
                || !(authentication.getPrincipal() instanceof PenguinPrincipal principal)) {
            return AuthStatus.ANONYMOUS;
        }
        return AuthStatus.of(principal);
    }
}
