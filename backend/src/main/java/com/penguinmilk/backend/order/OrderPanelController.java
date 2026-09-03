package com.penguinmilk.backend.order;

import com.penguinmilk.backend.auth.PenguinPrincipal;
import com.penguinmilk.backend.order.dto.OrderPanelResponse;
import org.springframework.lang.Nullable;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

/**
 * {@code GET /api/companies/{companyId}/order-panel} — 주문 패널 요약(FR-001·003·004, T028).
 * 비로그인 허용({@code SecurityConfig} permitAll GET {@code /api/companies/**}) — 서비스가 principal 유무로
 * 로그인 전용 필드를 채운다. 컨트롤러는 서비스만 주입한다(헌법 VI).
 */
@RestController
public class OrderPanelController {

    private final OrderPanelService orderPanelService;

    public OrderPanelController(OrderPanelService orderPanelService) {
        this.orderPanelService = orderPanelService;
    }

    @GetMapping("/api/companies/{companyId}/order-panel")
    public OrderPanelResponse orderPanel(@PathVariable long companyId,
            @Nullable @AuthenticationPrincipal PenguinPrincipal principal) {
        return orderPanelService.panel(companyId, principal);
    }
}
