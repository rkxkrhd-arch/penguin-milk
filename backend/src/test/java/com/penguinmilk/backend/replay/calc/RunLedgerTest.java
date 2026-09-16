package com.penguinmilk.backend.replay.calc;

import static org.assertj.core.api.Assertions.assertThat;

import com.penguinmilk.backend.wallet.Order;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 009 S78 — 주문을 주차까지 되돌려 그때의 현금·보유를 만든다. 체결 코어가 지갑에 적용한 수와 같다. */
class RunLedgerTest {

    private static Order order(long companyId, String side, int qty, long amount, long fee, long tax, int week) {
        return Order.record(1L, 1L, companyId, side, qty, new BigDecimal("100"), BigDecimal.ONE, amount, fee, tax,
                false, false, false, false, List.of(), null, null, UUID.randomUUID(),
                OffsetDateTime.parse("2020-03-13T16:00:00-04:00"), week);
    }

    private static final List<Order> ORDERS = List.of(
            order(7L, "buy", 10, 1_000_000L, 1_000L, 0L, 1),
            order(8L, "buy", 5, 500_000L, 500L, 0L, 2),
            order(7L, "sell", 10, 1_100_000L, 1_100L, 30L, 3));

    @Test
    @DisplayName("1주차까지 — 매수 총 출금액(amount + fee)만큼 현금이 줄고 보유 10주")
    void afterWeekOne() {
        RunLedger.Snapshot s = RunLedger.upTo(ORDERS, 10_000_000L, 1);

        assertThat(s.cashKrw()).isEqualTo(10_000_000L - 1_001_000L);
        assertThat(s.qtyByCompany()).containsExactly(Map.entry(7L, 10));
    }

    @Test
    @DisplayName("3주차까지 — 매도 총 입금액(amount − fee − tax)이 들어오고 전량 매도 종목은 사라진다")
    void afterWeekThree() {
        RunLedger.Snapshot s = RunLedger.upTo(ORDERS, 10_000_000L, 3);

        assertThat(s.cashKrw()).isEqualTo(10_000_000L - 1_001_000L - 500_500L + 1_098_870L);
        assertThat(s.qtyByCompany()).containsExactly(Map.entry(8L, 5));
    }

    @Test
    @DisplayName("종목별 매수·매도 합계 — 기여도의 첫 인자 모양 그대로")
    void tradedByCompany() {
        Map<Long, long[]> traded = RunLedger.tradedByCompany(ORDERS);

        assertThat(traded.get(7L)).containsExactly(1_000_000L, 1_100_000L);
        assertThat(traded.get(8L)).containsExactly(500_000L, 0L);
    }
}
