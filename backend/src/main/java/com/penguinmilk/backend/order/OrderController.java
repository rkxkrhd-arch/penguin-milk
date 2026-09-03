package com.penguinmilk.backend.order;

import com.penguinmilk.backend.auth.PenguinPrincipal;
import com.penguinmilk.backend.order.dto.ConfirmRequest;
import com.penguinmilk.backend.order.dto.OrderPreviewResponse;
import com.penguinmilk.backend.order.dto.OrderResultResponse;
import com.penguinmilk.backend.order.dto.PreviewRequest;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * {@code POST /api/orders/preview} · {@code POST /api/orders}(FR-008·022~025, T029).
 * 컨트롤러는 서비스만 주입하고 상태를 정하지 않는다(헌법 VI·R-06) — 에러 HTTP 상태는
 * {@code ErrorCode}가, 성공은 신규 {@code 201}/재도착 {@code 200}만 여기서 가른다.
 *
 * <p>비로그인/닉네임 미확정은 {@code SecurityConfig}가 {@code 401}/{@code 403}으로 막는다(C2).
 */
@RestController
public class OrderController {

    private final OrderService orderService;

    public OrderController(OrderService orderService) {
        this.orderService = orderService;
    }

    @PostMapping("/api/orders/preview")
    public OrderPreviewResponse preview(@Valid @RequestBody PreviewRequest req,
            @AuthenticationPrincipal PenguinPrincipal principal) {
        return orderService.preview(req, principal);
    }

    @PostMapping("/api/orders")
    public ResponseEntity<OrderResultResponse> place(@Valid @RequestBody ConfirmRequest req,
            @AuthenticationPrincipal PenguinPrincipal principal) {
        OrderService.PlacedResult result = orderService.place(req, principal);
        return ResponseEntity
                .status(result.created() ? HttpStatus.CREATED : HttpStatus.OK)
                .body(result.body());
    }
}
