package com.penguinmilk.backend.user;

import com.penguinmilk.backend.auth.AuthStatus;
import com.penguinmilk.backend.auth.PenguinPrincipal;
import com.penguinmilk.backend.auth.SessionPrincipalRefresher;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.authentication.logout.SecurityContextLogoutHandler;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * 닉네임 검사·확정(T042). 계약 {@code /api/users/**}.
 * 확정은 구글 인증만 마친 세션(ROLE_PENDING)이 부르는 유일한 상태 변경 경로다 — SecurityConfig가 열어 둔다(T043).
 * 확정 뒤 세션 principal을 ROLE_USER로 갈아 끼워 재로그인 없이 보호 경로로 넘어가게 한다
 * (DB는 RegistrationService, 세션은 SessionPrincipalRefresher — 컨트롤러는 둘을 잇기만 한다).
 */
@RestController
public class UserController {

    /** 형식 자체는 NicknameService가 최종 판정한다 — 여기서는 본문 누락만 거른다. */
    public record NicknameRequest(@NotBlank String nickname) {
    }

    private final NicknameService nicknameService;
    private final RegistrationService registrationService;
    private final WithdrawalService withdrawalService;
    private final SessionPrincipalRefresher sessionPrincipalRefresher;
    private final SecurityContextLogoutHandler logoutHandler;

    public UserController(NicknameService nicknameService, RegistrationService registrationService,
            WithdrawalService withdrawalService, SessionPrincipalRefresher sessionPrincipalRefresher,
            SecurityContextLogoutHandler logoutHandler) {
        this.nicknameService = nicknameService;
        this.registrationService = registrationService;
        this.withdrawalService = withdrawalService;
        this.sessionPrincipalRefresher = sessionPrincipalRefresher;
        this.logoutHandler = logoutHandler;
    }

    @GetMapping("/api/users/nickname-available")
    public NicknameService.Availability nicknameAvailable(@RequestParam String nickname) {
        return nicknameService.check(nickname);
    }

    @PostMapping("/api/users/me/nickname")
    @ResponseStatus(HttpStatus.CREATED)
    public AuthStatus confirmNickname(@Valid @RequestBody NicknameRequest body,
            @AuthenticationPrincipal PenguinPrincipal principal,
            HttpServletRequest request, HttpServletResponse response) {
        User user = registrationService.confirmNickname(principal.googleSub(), body.nickname());
        sessionPrincipalRefresher.confirm(principal, user.getId(), user.getNickname(), request, response);
        return AuthStatus.of(user.getId(), user.getNickname());
    }

    /**
     * 탈퇴(T072, FR-009). "되돌릴 수 없습니다" 확인 단계는 화면이 맡는다 — 여기 오면 이미 결정된 것이다.
     *
     * <p>서비스가 다른 기기 세션까지 지우지만, <b>지금 이 세션은 여기서 한 번 더 무효화한다.</b>
     * Spring Session은 요청이 끝날 때 그 요청이 쓰던 세션을 Redis에 다시 저장한다 —
     * 무효화 표시가 없으면 방금 지운 세션이 마지막 순간에 되살아난다(계정 없는 로그인 상태).
     */
    @DeleteMapping("/api/users/me")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void withdraw(@AuthenticationPrincipal PenguinPrincipal principal,
            HttpServletRequest request, HttpServletResponse response) {
        withdrawalService.withdraw(principal.userId());
        logoutHandler.logout(request, response, SecurityContextHolder.getContext().getAuthentication());
    }
}
