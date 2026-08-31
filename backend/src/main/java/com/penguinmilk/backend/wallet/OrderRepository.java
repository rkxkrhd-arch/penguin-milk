package com.penguinmilk.backend.wallet;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

/** 001은 읽기 전용. 체결 저장·조회는 003. */
public interface OrderRepository extends JpaRepository<Order, Long> {

    long countByUserId(Long userId);

    /** 003 멱등(FR-008, research.md R-02) — 같은 clientOrderId 재도착이면 체결하지 않고 원래 결과를 200으로. */
    Optional<Order> findByClientOrderId(UUID clientOrderId);

    /** 003 성적표 GET /api/users/me/orders — 본인 주문만, 최신순, 페이지 20(헌법 VII). */
    List<Order> findByUserIdOrderByExecutedAtDesc(Long userId, Pageable pageable);
}
