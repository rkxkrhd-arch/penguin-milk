"use client";

import type { components } from "@/api/schema";
import { StaleFxBadge } from "@/components/shell/StaleFxBadge";
import { CutInLayer } from "./CutInLayer";
import { DialogShell } from "@/components/shell/DialogShell";
import { Button } from "@/components/ui/Button";
import { SawChecklist } from "@/components/ui/SawChecklist";
import { FeeBreakdown } from "./FeeBreakdown";
import { price, rate } from "./format";

type OrderResult = components["schemas"]["OrderResult"];

/**
 * 체결 결과 다이얼로그(T035·T044, FR-009·011).
 * 잔여현금·총 출금액은 {@link FeeBreakdown}이 낸다 — 확인 다이얼로그와 같은 줄 구성이라
 * 사용자가 "예상 → 실제"를 같은 자리에서 대조할 수 있다.
 *
 * <p>{@link CutInLayer}는 <b>여기에만</b> 붙는다(확인 다이얼로그엔 안 붙음, screens.md S7 ②).
 * 이미지가 없어도 이 다이얼로그는 정상 동작한다(FR-018).
 *
 * <p><b>세션 주문은 같은 창에 주차 표기만 더한다</b>(009 FR-034 · S63). `weekLabel`이 오면 종목 줄
 * 아래에 한 줄 선다 — 컷인도 그대로 붙는다. 없으면 1차와 한 글자도 다르지 않다.
 */
export function TradeResultDialog({
  result,
  weekLabel,
  onClose,
}: {
  result: OrderResult;
  /** `3주차 · 2020-03-13 체결` — 세션 주문만 넘긴다(009 FR-034). */
  weekLabel?: string;
  onClose: () => void;
}) {
  const currency = result.company.currency;
  const sell = result.side === "sell";

  return (
    <>
      <DialogShell
        title={sell ? "매도 체결" : "매수 체결"}
        footer={
          <Button onClick={onClose} className="flex-1">
            확인
          </Button>
        }
      >
        <p className="text-sm text-ink-dim">
          <span className="font-semibold text-ink">{result.company.name}</span>{" "}
          {result.qty}주 × {price(result.priceLocal, currency)}
        </p>
        {weekLabel !== undefined && <p className="text-xs text-ink-faint">{weekLabel}</p>}

        <FeeBreakdown costs={result} side={result.side} currency={currency} />

        {result.fx && (
          <p className="flex flex-wrap items-center gap-2 text-sm text-ink-faint">
            <span>적용 환율 {rate(result.fx.rate)}</span>
            {result.fx.stale && <StaleFxBadge />}
          </p>
        )}

        <div className="flex items-baseline justify-between text-sm">
          <span className="text-ink-dim">보유수량</span>
          <span className="num text-ink">
            {result.qtyBefore} → <b>{result.qtyAfter}</b>
          </span>
        </div>

        <section className="rounded-xl bg-void-2 p-3">
          <p className="text-xs text-ink-faint">확인한 정보</p>
          <SawChecklist saw={result.saw} className="mt-1.5" />
        </section>
      </DialogShell>

      <CutInLayer cutInKey={result.cutIn?.key ?? null} />
    </>
  );
}
