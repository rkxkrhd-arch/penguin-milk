package com.penguinmilk.backend.wallet;

import org.springframework.data.jpa.repository.JpaRepository;

/** 읽기 전용 — 체결 저장은 003. */
public interface OrderRepository extends JpaRepository<Order, Long> {

    long countByUserId(Long userId);
}
