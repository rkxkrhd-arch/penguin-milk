package com.penguinmilk.backend.auth;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.authentication.logout.SecurityContextLogoutHandler;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * 로그아웃(T072, FR-008) — <b>이 세션만</b> 끝낸다.
 *
 * <p>다른 기기의 세션은 그대로 둔다. 노트북에서 로그아웃했다고 휴대폰까지 풀리면 사용자가
 * 의도하지 않은 일이 벌어진다(spec Assumptions). 모든 기기를 한 번에 끊는 것은 탈퇴뿐이다(FR-009).
 *
 * <p>경로가 {@code POST}인 이유는 CSRF 때문이다. GET 로그아웃은 {@code <img src>} 하나로
 * 남의 세션을 끊을 수 있다 — POST여야 CSRF 토큰 검사(R-13)의 보호를 받는다.
 */
@RestController
public class AuthController {

    private final SecurityContextLogoutHandler logoutHandler;

    public AuthController(SecurityContextLogoutHandler logoutHandler) {
        this.logoutHandler = logoutHandler;
    }

    @PostMapping("/api/auth/logout")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void logout(HttpServletRequest request, HttpServletResponse response) {
        logoutHandler.logout(request, response, SecurityContextHolder.getContext().getAuthentication());
    }
}
