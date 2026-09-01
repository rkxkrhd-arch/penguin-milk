import type { components } from "@/api/schema";
import { won } from "./format";

type Costs = components["schemas"]["Costs"];
type Side = components["schemas"]["Side"];
type Currency = components["schemas"]["Currency"];

/**
 * 예상·확인·결과 세 자리에서 같은 비용 줄을 쓴다(T006, SC-011, contracts/README.md §②).
 * 숫자는 전부 서버가 준 {@code Costs} 그대로 — 화면에서 다시 계산하지 않는다(헌법 III).
 *
 * <p>매수는 위탁수수료 1줄, 매도는 세금 1줄이 더 붙는다(국내 증권거래세 / 미국 SEC 수수료).
 * 요율까지 붙은 라벨(`위탁수수료 0.015%`)은 서버 `fees[].label`에 있으나 001 계약의
 * {@code Costs}에 `fees[]`가 없어 아직 못 쓴다 — T074 계약 정합 후 라벨을 그쪽으로 옮긴다.
 */
export function FeeBreakdown({
  costs,
  side,
  currency,
}: {
  costs: Costs;
  side: Side;
  currency: Currency;
}) {
  const sell = side === "sell";
  return (
    <dl className="flex flex-col gap-1.5 text-sm">
      <Row label="주문금액" value={won(costs.amountKrw)} />
      <Row label="위탁수수료" value={won(costs.feeKrw)} />
      {sell && (
        <Row label={currency === "USD" ? "SEC 수수료" : "증권거래세"} value={won(costs.taxKrw)} />
      )}
      <Row
        label={sell ? "총 입금액" : "총 출금액"}
        value={won(costs.settleKrw)}
        emphasis
      />
      <Row label="주문 후 현금" value={won(costs.cashAfterKrw)} />
    </dl>
  );
}

function Row({ label, value, emphasis }: { label: string; value: string; emphasis?: boolean }) {
  return (
    <div
      className={
        emphasis
          ? "flex items-baseline justify-between border-t border-glass-border pt-1.5 font-semibold text-ink"
          : "flex items-baseline justify-between text-ink-dim"
      }
    >
      <dt>{label}</dt>
      <dd className="font-mono tabular-nums">{value}</dd>
    </div>
  );
}
