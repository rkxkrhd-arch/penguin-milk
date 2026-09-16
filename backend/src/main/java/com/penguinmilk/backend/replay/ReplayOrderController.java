package com.penguinmilk.backend.replay;

import com.penguinmilk.backend.auth.PenguinPrincipal;
import com.penguinmilk.backend.order.dto.ConfirmRequest;
import com.penguinmilk.backend.order.dto.OrderPreviewResponse;
import com.penguinmilk.backend.order.dto.OrderResultResponse;
import com.penguinmilk.backend.order.dto.PreviewRequest;
import com.penguinmilk.backend.replay.dto.ReplayOrderPanel;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 세션 주문 경로(009 FR-030·FR-034·FR-039 · S60).
 *
 * <p>요청·응답 몸통은 1차 주문과 같은 타입이다 — 체결 다이얼로그를 그대로 쓰고 주차 표기만 더한다(FR-034).
 * 경로만 다르다: 1차 {@code POST /api/orders}는 실시간 값을 읽으므로 세션이 그 경로를 타면 안 된다(FR-036).
 */
@RestController
@Tag(name = "replay")
public class ReplayOrderController {

    private final ReplayOrderService service;

    public ReplayOrderController(ReplayOrderService service) {
        this.service = service;
    }

    @GetMapping("/api/replay/sessions/{sessionId}/order-panel")
    @Operation(summary = "세션 주문 패널 — 주차 종가·주차 환율·플레이 지갑 현금·보유·최대 수량")
    public ReplayOrderPanel panel(@PathVariable("sessionId") long sessionId,
            @RequestParam("companyId") long companyId, @AuthenticationPrincipal PenguinPrincipal principal) {
        return service.panel(principal.userId(), sessionId, companyId);
    }

    @PostMapping("/api/replay/sessions/{sessionId}/orders/preview")
    @Operation(summary = "세션 주문 확인 — 주차 종가·주차 환율로 예상 비용 + 중복 방지 식별자")
    public OrderPreviewResponse preview(@PathVariable("sessionId") long sessionId,
            @Valid @RequestBody PreviewRequest req, @AuthenticationPrincipal PenguinPrincipal principal) {
        return service.preview(principal.userId(), sessionId, req);
    }

    @PostMapping("/api/replay/sessions/{sessionId}/orders")
    @Operation(summary = "세션 주문 확정 — 그 주차 종가로 즉시 전량 체결, 체결 시각은 주차 종료일")
    public ResponseEntity<OrderResultResponse> place(@PathVariable("sessionId") long sessionId,
            @Valid @RequestBody ConfirmRequest req, @AuthenticationPrincipal PenguinPrincipal principal) {
        ReplayOrderService.PlacedResult result = service.place(principal.userId(), sessionId, req);
        return ResponseEntity.status(result.created() ? HttpStatus.CREATED : HttpStatus.OK).body(result.body());
    }
}
