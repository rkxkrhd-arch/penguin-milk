"use client";

import type { components } from "@/api/schema";
import { StaleFxBadge } from "@/components/shell/StaleFxBadge";
import { CutInLayer } from "./CutInLayer";
import { DialogShell } from "@/components/shell/DialogShell";
import { FeeBreakdown } from "./FeeBreakdown";
import { price, rate } from "./format";

type OrderResult = components["schemas"]["OrderResult"];
type Saw = components["schemas"]["Saw"];

const SAW_LABELS: ReadonlyArray<[keyof Saw, string]> = [
  ["news", "뉴스"],
  ["chart", "차트"],
  ["volume", "거래량"],
  ["fin", "재무"],
];

/**
 * 체결 결과 다이얼로그(T035·T044, FR-009·011).
 * 잔여현금·총 출금액은 {@link FeeBreakdown}이 낸다 — 확인 다이얼로그와 같은 줄 구성이라
 * 사용자가 "예상 → 실제"를 같은 자리에서 대조할 수 있다.
 *
 * <p>{@link CutInLayer}는 <b>여기에만</b> 붙는다(확인 다이얼로그엔 안 붙음, screens.md S7 ②).
 * 이미지가 없어도 이 다이얼로그는 정상 동작한다(FR-018).
 */
export function TradeResultDialog({
  result,
  onClose,
}: {
  result: OrderResult;
  onClose: () => void;
}) {
  const currency = result.company.currency;
  const sell = result.side === "sell";

  return (
    <>
      <DialogShell
        title={sell ? "매도 체결" : "매수 체결"}
        footer={
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-xl bg-neon-blue px-4 py-2.5 font-semibold text-white"
          >
            확인
          </button>
        }
      >
        <p className="text-sm text-ink-dim">
          <span className="font-semibold text-ink">{result.company.name}</span>{" "}
          {result.qty}주 × {price(result.priceLocal, currency)}
        </p>

        <FeeBreakdown costs={result} side={result.side} currency={currency} />

        {result.fx && (
          <p className="flex flex-wrap items-center gap-2 text-sm text-ink-faint">
            <span>적용 환율 {rate(result.fx.rate)}</span>
            {result.fx.stale && <StaleFxBadge />}
          </p>
        )}

        <div className="flex items-baseline justify-between text-sm">
          <span className="text-ink-dim">보유수량</span>
          <span className="font-mono tabular-nums text-ink">
            {result.qtyBefore} → <b>{result.qtyAfter}</b>
          </span>
        </div>

        <section className="rounded-xl bg-void-2 p-3">
          <p className="text-xs text-ink-faint">확인한 정보</p>
          <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {SAW_LABELS.map(([key, label]) => (
              <li key={key} className={result.saw[key] ? "text-ink" : "text-ink-faint"}>
                {result.saw[key] ? "✓" : "✗"} {label}
              </li>
            ))}
          </ul>
        </section>
      </DialogShell>

      <CutInLayer cutInKey={result.cutIn?.key ?? null} />
    </>
  );
}
