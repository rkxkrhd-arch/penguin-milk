package com.penguinmilk.backend.order;

import com.penguinmilk.backend.wallet.Order;
import com.penguinmilk.backend.wallet.OrderRepository;
import java.util.Optional;
import java.util.UUID;
import org.springframework.stereotype.Component;

/**
 * 주문 멱등성(FR-008, research.md R-02). {@code POST /api/orders/preview}가 {@link #issue()}로
 * {@code clientOrderId}(UUID v4)를 발급해 확인 다이얼로그에 담고, {@code POST /api/orders}가 이를 요구한다.
 * 저장은 {@code orders.client_order_id UNIQUE}.
 *
 * <p>같은 {@code clientOrderId} 재도착이면 체결하지 않고 {@link #completedOrder(UUID)}로 원래 주문을 찾아
 * {@code 200}으로 돌려준다(신규는 {@code 201}). INSERT 경합({@code DataIntegrityViolationException})은
 * {@code OrderService.place()}가 잡아 재조회 후 {@code 200}으로 변환한다({@code CustomError}로 감싸지 않는다).
 */
@Component
public class Idempotency {

    private final OrderRepository orderRepository;

    public Idempotency(OrderRepository orderRepository) {
        this.orderRepository = orderRepository;
    }

    /** 확인 다이얼로그 여는 시점 = 발급 시점. 1회용 — 재사용하려면 새 preview. */
    public UUID issue() {
        return UUID.randomUUID();
    }

    /** 이 {@code clientOrderId}로 이미 체결된 주문(재도착 → 200). 없으면 신규 체결(201). */
    public Optional<Order> completedOrder(UUID clientOrderId) {
        return clientOrderId == null ? Optional.empty() : orderRepository.findByClientOrderId(clientOrderId);
    }
}
