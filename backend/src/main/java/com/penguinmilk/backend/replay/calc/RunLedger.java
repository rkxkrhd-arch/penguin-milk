package com.penguinmilk.backend.replay.calc;

import com.penguinmilk.backend.wallet.Order;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 회차의 주문을 주차 순서로 다시 돌려 <b>그 주차 끝의 현금과 보유 수량</b>을 만든다(009 FR-043 · S78).
 *
 * <p>왜 저장하지 않고 다시 계산하는가: 주차별 자산 스냅샷을 표로 두면 커서와 표가 어긋날 자리가 하나
 * 더 생긴다(헌법 V). 주문은 append-only라 언제 다시 돌려도 같은 답이 나오고, 회차의 주문 수는 많아야
 * 수십 건이다.
 *
 * <p>현금은 {@code settleKrw}로 움직인다 — 매수는 {@code amount + fee} 출금, 매도는 {@code amount − fee − tax}
 * 입금. 체결 코어({@code OrderPlacement.settle})가 지갑에 적용한 것과 같은 수다.
 */
public final class RunLedger {

    private RunLedger() {
    }

    /** 어느 주차 끝의 상태. {@code qtyByCompany}는 보유가 남은 종목만 담는다. */
    public record Snapshot(long cashKrw, Map<Long, Integer> qtyByCompany) {
    }

    /**
     * @param orders   회차의 주문 전부(체결 순). {@code replayWeek}가 없는 주문은 없어야 하지만, 있으면 건너뛴다
     * @param seedKrw  시작 현금
     * @param uptoWeek 이 주차까지의 주문만 반영한다(포함)
     */
    public static Snapshot upTo(List<Order> orders, long seedKrw, int uptoWeek) {
        long cash = seedKrw;
        Map<Long, Integer> qty = new LinkedHashMap<>();
        for (Order o : orders) {
            Integer week = o.getReplayWeek();
            if (week == null || week > uptoWeek) {
                continue;
            }
            boolean sell = "sell".equals(o.getSide());
            if (sell) {
                cash += o.getAmountKrw() - o.getFeeKrw() - o.getTaxKrw();
                qty.merge(o.getCompanyId(), -o.getQty(), Integer::sum);
            } else {
                cash -= o.getAmountKrw() + o.getFeeKrw();
                qty.merge(o.getCompanyId(), o.getQty(), Integer::sum);
            }
        }
        qty.values().removeIf(q -> q <= 0);
        return new Snapshot(cash, qty);
    }

    /** 종목별 {@code [매수 합계, 매도 합계]} — {@code Scorecard.contributions}의 첫 인자. */
    public static Map<Long, long[]> tradedByCompany(List<Order> orders) {
        Map<Long, long[]> traded = new LinkedHashMap<>();
        for (Order o : orders) {
            long[] pair = traded.computeIfAbsent(o.getCompanyId(), k -> new long[] {0L, 0L});
            if ("sell".equals(o.getSide())) {
                pair[1] += o.getAmountKrw();
            } else {
                pair[0] += o.getAmountKrw();
            }
        }
        return traded;
    }
}
