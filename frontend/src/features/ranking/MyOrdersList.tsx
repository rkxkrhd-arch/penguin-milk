"use client";

import type { MyOrder } from "@/api/ranking";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { DataRow } from "@/components/ui/Row";
import { SawChecklist } from "@/components/ui/SawChecklist";
import { SectionCard } from "@/components/ui/Surface";
import { formatSignedPct } from "@/lib/format";
import { pctTone } from "@/lib/tone";

/**
 * 내 주문 목록 (FR-020, `spec/screens.md` 성적표).
 *
 * <p><b>확인 체크리스트가 주문마다 붙는 것이 이 목록의 요점이다.</b> "무엇을 보고 샀나"가
 * 주문 옆에 남아 있어야 성적표의 확인율이 추상적인 수가 아니라 자기 기록으로 읽힌다.
 *
 * <p><b>채점 대기를 0%로 쓰지 않는다.</b> 아직 T+1 종가가 없다는 것과 성과가 0이라는 것은
 * 다르고, 사용자가 그 둘을 구분할 수 있어야 한다.
 */
export function MyOrdersList({
  orders,
  hasMore,
  onMore,
  isLoadingMore = false,
}: {
  orders: MyOrder[];
  hasMore: boolean;
  onMore: () => void;
  isLoadingMore?: boolean;
}) {
  return (
    <SectionCard title="내 주문">
      {orders.length === 0 ? (
        <EmptyState message="아직 주문이 없어요" />
      ) : (
        <ul>
          {orders.map((order) => (
            <OrderRow key={order.orderId} order={order} />
          ))}
        </ul>
      )}

      {hasMore && (
        <Button
          variant="outline"
          fullWidth
          onClick={onMore}
          disabled={isLoadingMore}
          className="mt-3"
        >
          더 보기
        </Button>
      )}
    </SectionCard>
  );
}

function OrderRow({ order }: { order: MyOrder }) {
  const sell = order.side === "sell";

  return (
    <DataRow>
      <span className="num text-xs text-ink-faint">{shortDate(order.executedAt)}</span>
      <span className="font-semibold text-ink">{order.company.name}</span>
      <span className={`text-sm ${sell ? "text-neon-blue" : "text-neon-pink"}`}>
        {sell ? "매도" : "매수"}
      </span>
      <span className="num text-sm text-ink-dim">
        {order.qty}주 @ {order.priceLocal.toLocaleString()}
      </span>

      <span className="ml-auto num text-sm">
        {order.t1.status === "scored" && order.t1.returnPct !== null ? (
          <span className={pctTone(order.t1.returnPct)}>{formatSignedPct(order.t1.returnPct)}</span>
        ) : (
          <span className="text-ink-dim">채점 대기</span>
        )}
      </span>

      <SawChecklist saw={order.saw} className="w-full" />
    </DataRow>
  );
}

/** `2026-09-02T…` → `9/2`. 목록 안에서 연도는 잡음이다. */
function shortDate(iso: string): string {
  const date = new Date(iso);
  return `${date.getMonth() + 1}/${date.getDate()}`;
}
