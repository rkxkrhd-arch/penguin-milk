package com.penguinmilk.backend.ranking;

import com.penguinmilk.backend.auth.PenguinPrincipal;
import com.penguinmilk.backend.ranking.dto.RankingResponse;
import com.penguinmilk.backend.ranking.dto.UserSearchResponse;
import com.penguinmilk.backend.ranking.dto.UserSuggestResponse;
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

    /**
     * {@code GET /api/ranking/search?q=} — 닉네임 부분 일치 (FR-010·011).
     *
     * <p>표에 보이는 것은 상위 10명과 내 주변 ±3뿐이라, 그 밖의 사람은 라이벌로 등록할 방법이
     * 없었다. 이 경로가 그 사람을 화면에 올려 준다 — 등록·해제는 {@code /api/rivals} 그대로다.
     *
     * <p>{@code q}는 필수다. 빠지면 Spring이 던지고 {@code GlobalExceptionHandler}가
     * {@code VALIDATION}(400)으로 바꾼다 — 길이 검증은 서비스가 같은 코드로 한다.
     */
    @GetMapping("/api/ranking/search")
    public UserSearchResponse searchUsers(
            @RequestParam(name = "q") String q,
            @AuthenticationPrincipal PenguinPrincipal principal) {
        return rankingService.search(principal.userId(), q);
    }

    /**
     * {@code GET /api/ranking/suggest?q=} — 입력 중 닉네임 자동완성 (FR-010·011).
     *
     * <p>검색과 <b>같은 화면의 다른 순간</b>이다: 이건 타이핑하는 동안, 저건 사람을 고른 뒤.
     * 그래서 응답도 다르다 — 여기는 이름만, 저기는 순위표와 같은 행.
     *
     * <p>로그인은 필요하다. 제안이 내미는 것도 결국 다른 사용자의 닉네임이라
     * 랭킹과 같은 문을 지난다(FR-005).
     */
    @GetMapping("/api/ranking/suggest")
    public UserSuggestResponse suggestUsers(@RequestParam(name = "q") String q) {
        return rankingService.suggest(q);
    }
}
