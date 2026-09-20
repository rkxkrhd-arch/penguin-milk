package com.penguinmilk.backend.order;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.penguinmilk.backend.wallet.Order;
import com.penguinmilk.backend.wallet.OrderRepository;
import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

/**
 * 돈 경로 선행 테스트(헌법 IX, R-14) — {@link Idempotency}. FR-008, research.md R-02.
 * 발급된 {@code clientOrderId}는 UUID v4·유일. 재도착이면 원래 주문을 되돌려 재체결하지 않는다.
 *
 * <p>신규 {@code 201} / 재도착 {@code 200} / 경합 재조회의 <b>전체 흐름</b>은 {@code OrderServiceIT}(T022)가
 * Testcontainers로 검증한다 — 여기서는 멱등 프리미티브만.
 */
@ExtendWith(MockitoExtension.class)
class IdempotencyTest {

    @Mock
    private OrderRepository orderRepository;

    @InjectMocks
    private Idempotency idempotency;

    @Test
    void issue_produces_unique_v4_identifiers() {
        UUID a = idempotency.issue();
        UUID b = idempotency.issue();

        assertThat(a).isNotEqualTo(b);
        assertThat(a.version()).isEqualTo(4);
    }

    @Test
    void completedOrder_is_empty_when_client_order_id_not_seen() {
        UUID coid = UUID.randomUUID();
        when(orderRepository.findByClientOrderId(coid)).thenReturn(Optional.empty());

        assertThat(idempotency.completedOrder(coid)).isEmpty();
    }

    @Test
    void completedOrder_returns_the_original_order_on_re_arrival() {
        UUID coid = UUID.randomUUID();
        Order original = Order.record(1L, 1L, 1L, "buy", 3, new BigDecimal("71200"), BigDecimal.ONE,
                213_600L, 32L, 0L, true, true, true, false, List.of(7L),
                new BigDecimal("18.2"), new BigDecimal("1.4"), coid,
                java.time.OffsetDateTime.parse("2026-08-31T11:00:00+09:00"));
        when(orderRepository.findByClientOrderId(coid)).thenReturn(Optional.of(original));

        assertThat(idempotency.completedOrder(coid)).containsSame(original);
    }

    @Test
    void null_client_order_id_is_treated_as_new_without_hitting_the_repository() {
        assertThat(idempotency.completedOrder(null)).isEmpty();
        verifyNoInteractions(orderRepository);
    }
}
