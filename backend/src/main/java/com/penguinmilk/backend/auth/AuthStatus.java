package com.penguinmilk.backend.auth;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * 공유 계약 ① 인증 상태(openapi {@code AuthStatus}). /api/auth/me와 닉네임 확정 응답이 같은 형태를 쓴다.
 * 실명·이메일·프로필 이미지를 담지 않는다(헌법 VII) — 화면에 필요한 건 id와 닉네임뿐이다.
 */
@JsonInclude(JsonInclude.Include.ALWAYS)
public record AuthStatus(boolean authenticated, boolean nicknameConfirmed, UserRef user) {

    public static final AuthStatus ANONYMOUS = new AuthStatus(false, false, null);

    /** 구글 인증은 끝났지만 닉네임 미확정 — user는 아직 없다. */
    public static AuthStatus pending() {
        return new AuthStatus(true, false, null);
    }

    public static AuthStatus of(long userId, String nickname) {
        return new AuthStatus(true, true, new UserRef(userId, nickname));
    }

    public static AuthStatus of(PenguinPrincipal principal) {
        return principal.nicknameConfirmed()
                ? of(principal.userId(), principal.nickname())
                : pending();
    }
}
