package com.penguinmilk.backend.ranking;

import com.penguinmilk.backend.auth.PenguinPrincipal;
import com.penguinmilk.backend.ranking.dto.RankingResponse;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * {@code GET /api/ranking} — 상위 N + 내 주변 ±3 (FR-001~005·012).
 *
 * <p>로그인 전용이다(FR-005, AU-07). 비로그인 401·닉네임 미확정 403은 {@code SecurityConfig}가
 * 먼저 처리하므로 여기 오면 {@code principal}은 {@code ROLE_USER}다.
 *
 * <p>컨트롤러는 서비스만 주입한다(헌법 VI). 응답 상태를 정하지 않는다 — 잘못된 {@code tab}은
 * 서비스가 {@code VALIDATION}(400)을 던지고 {@code ErrorCode}가 상태를 가진다.
 */
@RestController
public class RankingController {

    private final RankingService rankingService;

    public RankingController(RankingService rankingService) {
        this.rankingService = rankingService;
    }

    @GetMapping("/api/ranking")
    public RankingResponse ranking(
            @RequestParam(name = "tab", defaultValue = RankingService.TAB_ALL) String tab,
            @AuthenticationPrincipal PenguinPrincipal principal) {
        return rankingService.board(principal.userId(), tab);
    }
}
