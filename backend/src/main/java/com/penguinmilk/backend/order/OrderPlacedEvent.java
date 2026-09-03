package com.penguinmilk.backend.order;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

/**
 * {@code order.placed} 페이로드. 파티션 키는 {@code userId}(유저별 순서 보장, {@code arch/infra.md §3}).
 * 004 컨슈머가 통계·랭킹 재계산에 쓴다. 직렬화(JSON) 설정은 004와 공유하는 관심사.
 */
public record OrderPlacedEvent(
        long orderId,
        long userId,
        long walletId,
        long companyId,
        String side,
        int qty,
        BigDecimal priceLocal,
        BigDecimal fxRate,
        long amountKrw,
        long feeKrw,
        long taxKrw,
        OffsetDateTime executedAt) {
}
