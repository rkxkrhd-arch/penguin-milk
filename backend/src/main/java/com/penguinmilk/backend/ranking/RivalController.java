package com.penguinmilk.backend.ranking;

import com.penguinmilk.backend.auth.PenguinPrincipal;
import com.penguinmilk.backend.ranking.dto.RivalCountResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * {@code POST /api/rivals} · {@code DELETE /api/rivals/{userId}} (FR-010·011).
 *
 * <p>대상은 항상 <b>나</b>다 — 경로의 {@code userId}는 상대이고, 관계의 소유자는 세션의 사용자다.
 * 남의 라이벌 목록을 고칠 수 있는 파라미터가 없는 것이 이 컨트롤러의 성질이다(헌법 VII).
 *
 * <p>상태 코드는 계약이 정한 것만 여기 있고, 실패 상태는 {@code ErrorCode}가 가진다(헌법 VI).
 */
@RestController
public class RivalController {

    /** 계약: {@code required: [userId]}. */
    public record AddRivalRequest(@NotNull Long userId) {
    }

    private final RivalService rivalService;

    public RivalController(RivalService rivalService) {
        this.rivalService = rivalService;
    }

    @PostMapping("/api/rivals")
    @ResponseStatus(HttpStatus.CREATED)
    public RivalCountResponse add(@Valid @RequestBody AddRivalRequest body,
            @AuthenticationPrincipal PenguinPrincipal principal) {
        return rivalService.add(principal.userId(), body.userId());
    }

    @DeleteMapping("/api/rivals/{userId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void remove(@PathVariable("userId") long userId,
            @AuthenticationPrincipal PenguinPrincipal principal) {
        rivalService.remove(principal.userId(), userId);
    }
}
