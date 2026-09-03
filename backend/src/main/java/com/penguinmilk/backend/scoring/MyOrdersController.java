package com.penguinmilk.backend.scoring;

import com.penguinmilk.backend.auth.PenguinPrincipal;
import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import com.penguinmilk.backend.scoring.dto.MyOrdersResponse;
import java.util.Map;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * {@code GET /api/users/me/orders} — 성적표의 주문 목록 (FR-019·020).
 *
 * <p>경로에 {@code me}가 박혀 있다. 포트폴리오처럼 {@code {userId}}를 받고 본인인지 검사하는
 * 방식이 아니라 <b>남을 가리킬 수 있는 파라미터를 만들지 않는</b> 쪽으로 갔다 — 체결 이력은
 * 열람 권한을 판정할 일 자체가 없는 정보다(헌법 VII).
 *
 * <p><b>{@code page}를 {@code @Min}으로 검사하지 않는다.</b> 파라미터 제약 위반은
 * {@code ConstraintViolationException}으로 나오고 001 {@code GlobalExceptionHandler}는 그것을
 * 매핑하지 않아 <b>500</b>이 된다(실제로 그렇게 나왔다). 그 매핑을 001에 추가하는 것은 이 MR의
 * 범위를 넘고, 여기서 직접 던지면 계약의 {@code details}까지 채울 수 있다 —
 * {@code PortfolioController}가 {@code userId}를 푸는 방식과 같은 결이다.
 */
@RestController
public class MyOrdersController {

    private final MyOrdersService myOrdersService;

    public MyOrdersController(MyOrdersService myOrdersService) {
        this.myOrdersService = myOrdersService;
    }

    @GetMapping("/api/users/me/orders")
    public MyOrdersResponse myOrders(
            @RequestParam(name = "page", defaultValue = "0") int page,
            @AuthenticationPrincipal PenguinPrincipal principal) {
        if (page < 0) {
            throw new CustomError(ErrorCode.VALIDATION, "페이지는 0부터입니다", Map.of("page", "0 이상"));
        }
        return myOrdersService.myOrders(principal.userId(), page);
    }
}
