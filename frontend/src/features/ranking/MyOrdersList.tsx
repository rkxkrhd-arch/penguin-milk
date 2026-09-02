"use client";

import { Check, X } from "lucide-react";
import type { MyOrder } from "@/api/ranking";
import { formatSignedPct, roundedPct } from "@/lib/format";

/** 확인 항목 4개 — 서버 `saw`의 키와 화면 라벨. 순서가 곧 표시 순서다. */
const SAW_ITEMS = [
  { key: "news", label: "뉴스" },
  { key: "chart", label: "차트" },
  { key: "volume", label: "거래량" },
  { key: "fin", label: "재무" },
] as const;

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
    <section className="glass rounded-3xl p-5">
      <h2 className="mb-3 text-sm font-semibold text-ink-dim">내 주문</h2>

      {orders.length === 0 ? (
        <p className="py-4 text-center text-sm text-ink-dim">아직 주문이 없어요</p>
      ) : (
        <ul>
          {orders.map((order) => (
            <OrderRow key={order.orderId} order={order} />
          ))}
        </ul>
      )}

      {hasMore && (
        <button
          type="button"
          onClick={onMore}
          disabled={isLoadingMore}
          className="mt-3 w-full rounded-xl border border-line-faint py-2 text-sm text-ink-dim
                     transition-colors hover:border-neon-blue/60 hover:text-neon-blue disabled:opacity-50"
        >
          더 보기
        </button>
      )}
    </section>
  );
}

function OrderRow({ order }: { order: MyOrder }) {
  const sell = order.side === "sell";

  return (
    <li className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-line-faint/30 py-3 last:border-0">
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
          <span className={tone(order.t1.returnPct)}>{formatSignedPct(order.t1.returnPct)}</span>
        ) : (
          <span className="text-ink-dim">채점 대기</span>
        )}
      </span>

      <ul className="flex w-full flex-wrap gap-x-3 gap-y-1 text-xs text-ink-faint">
        <li className="sr-only">확인한 정보</li>
        {SAW_ITEMS.map((item) => (
          <li key={item.key} className="flex items-center gap-1">
            {order.saw[item.key] ? (
              <Check aria-hidden className="size-3 text-neon-emerald" />
            ) : (
              <X aria-hidden className="size-3 text-ink-faint" />
            )}
            {item.label}
            <span className="sr-only">{order.saw[item.key] ? " 확인" : " 미확인"}</span>
          </li>
        ))}
      </ul>
    </li>
  );
}

/** `2026-09-02T…` → `9/2`. 목록 안에서 연도는 잡음이다. */
function shortDate(iso: string): string {
  const date = new Date(iso);
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

/** 손익 색 — 반올림한 값으로 판정한다(`RankingRow`·`Scorecard`와 같은 규칙). */
function tone(returnPct: number): string {
  const shown = roundedPct(returnPct);
  if (shown === 0) return "text-ink-dim";
  return shown < 0 ? "text-neon-pink" : "text-neon-emerald";
}
