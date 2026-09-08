package com.penguinmilk.backend.ranking;

import com.penguinmilk.backend.auth.PenguinPrincipal;
import com.penguinmilk.backend.ranking.dto.RankingResponse;
import com.penguinmilk.backend.ranking.dto.UserSearchResponse;
import com.penguinmilk.backend.ranking.dto.UserSuggestResponse;
import org.springframework.lang.Nullable;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * {@code GET /api/ranking} — 상위 N + 내 주변 ±3 (FR-001~005·012).
 *
 * <p><b>조회는 로그인 없이도 열려 있다</b>(FR-005 개정, AU-06). 남의 순위를 보는 것은 뉴스·주식
 * 열람과 같은 성질이고, 로그인이 필요한 것은 <b>그 표에 자기 행으로 서는 것</b>과 라이벌 등록이다.
 * 그래서 {@code principal}이 없을 수 있고, 그때 서비스는 {@code me}·{@code around}를 비운다.
 *
 * <p><b>검색·자동완성은 그대로 로그인 전용이다.</b> 그 둘은 순위표를 보는 경로가 아니라
 * 라이벌로 등록할 상대를 찾는 경로라서다(FR-024·025) — {@code SecurityConfig}가 401로 막는다.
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
            @AuthenticationPrincipal @Nullable PenguinPrincipal principal) {
        return rankingService.board(viewerId(principal), tab);
    }

    /**
     * 순위표를 보고 있는 사람의 userId — 없으면 {@code null}.
     *
     * <p><b>두 상태를 하나로 묶는다.</b> 비로그인이면 {@code principal} 자체가 없고, 구글 인증만
     * 마친 상태({@code ROLE_PENDING})면 {@code principal}은 있으나 {@code userId}가 없다.
     * 순위표에서 둘의 차이는 없다 — 어느 쪽도 표에 자기 행이 없다.
     */
    @Nullable
    private static Long viewerId(@Nullable PenguinPrincipal principal) {
        return principal == null ? null : principal.userId();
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
     * <p><b>로그인은 필요하다</b> — 순위표 자체는 열려 있지만(AU-06) 이 경로는 다르다.
     * 제안은 라이벌로 등록할 상대를 고르라고 내미는 목록이고, 등록은 로그인한 사람만 한다.
     */
    @GetMapping("/api/ranking/suggest")
    public UserSuggestResponse suggestUsers(@RequestParam(name = "q") String q) {
        return rankingService.suggest(q);
    }
}
