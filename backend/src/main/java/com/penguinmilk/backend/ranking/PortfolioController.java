package com.penguinmilk.backend.ranking;

import com.penguinmilk.backend.auth.PenguinPrincipal;
import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import com.penguinmilk.backend.ranking.dto.PortfolioResponse;
import java.util.Map;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

/**
 * {@code GET /api/users/{userId|me}/portfolio} (FR-014~016·022).
 *
 * <p><b>{@code me}는 별칭이지 다른 자원이 아니다.</b> 경로를 두 개로 나누면 응답 조립도 둘이 되고,
 * 언젠가 한쪽에만 필드가 붙는다. 여기서 세션의 id로 바꿔 <b>같은 서비스 호출</b>로 흘려보낸다 —
 * 내 id를 타인 경로로 넣어도 {@code isMe}가 참인 이유가 그것이다.
 *
 * <p>계약({@code UserIdOrMe})이 {@code integer | "me"}라 경로 변수를 문자열로 받는다. 숫자도
 * {@code me}도 아니면 400 {@code VALIDATION}이다 — 스프링의 타입 변환 실패에 맡기면 어느 파라미터가
 * 문제인지 {@code details}에 담기지 않는다.
 */
@RestController
public class PortfolioController {

    /** 계약 {@code UserIdOrMe}의 문자열 쪽 값. */
    private static final String ME = "me";

    private final PortfolioService portfolioService;

    public PortfolioController(PortfolioService portfolioService) {
        this.portfolioService = portfolioService;
    }

    @GetMapping("/api/users/{userId}/portfolio")
    public PortfolioResponse portfolio(@PathVariable("userId") String userId,
            @AuthenticationPrincipal PenguinPrincipal principal) {
        return portfolioService.view(principal.userId(), resolve(userId, principal));
    }

    private static long resolve(String userId, PenguinPrincipal principal) {
        if (ME.equals(userId)) {
            return principal.userId();
        }
        try {
            return Long.parseLong(userId);
        } catch (NumberFormatException e) {
            throw new CustomError(ErrorCode.VALIDATION, "사용자 id가 올바르지 않습니다",
                    Map.of("userId", "정수 또는 me"));
        }
    }
}
