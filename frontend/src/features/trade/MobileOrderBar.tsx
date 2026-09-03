"use client";

import { useState } from "react";
import type { components } from "@/api/schema";
import { useOrderPanel } from "@/lib/trade";
import { DialogShell } from "@/components/shell/DialogShell";
import { DualCurrency } from "./DualCurrency";
import { OrderPanel } from "./OrderPanel";

type Side = components["schemas"]["Side"];
type Saw = components["schemas"]["Saw"];

/**
 * 모바일 주문 진입점(T081, `screens.md S5`·§8 S5b) — 하단 고정 CTA 바 72px → 바텀시트.
 *
 * <p><b>세로 스택 맨 아래에 주문 패널을 두지 않는 이유</b>(스펙의 결정): 모바일에서 상세는
 * 헤더 → 차트 → 캡션 → 뉴스 → 지표로 이어져 주문이 첫 화면에서 두 화면 아래(y≈1700)에 놓인다.
 * 그래서 바를 화면에 고정하고, 탭하면 패널을 시트로 올린다.
 *
 * <p>바에는 <b>현재가와 매도/매수</b>만 둔다. 수량·비용·확인은 시트 안의
 * {@link OrderPanel}이 그대로 맡는다 — 같은 패널이 데스크톱 우측 열에도 서 있고,
 * 둘은 `useOrderPanel`의 같은 쿼리 키를 공유하므로 현재가가 갈리지 않는다.
 *
 * <p>`lg:` 이상에서는 렌더하지 않는다. 그 폭에서는 `StockDetailShell`의 우측 열이 패널을 직접 세운다.
 */
export function MobileOrderBar({ companyId, saw }: { companyId: number; saw?: Saw }) {
  const [side, setSide] = useState<Side | null>(null);
  const { data: panel } = useOrderPanel(companyId);

  const us = panel?.quote?.currency === "USD";
  const priceLocal = panel?.quote?.price ?? 0;
  const priceKrw = us ? priceLocal * (panel?.fx?.rate ?? 1) : priceLocal;

  return (
    <>
      {/*
       * z-30은 헤더/푸터 층이다(screens.md §3). 다이얼로그(40)·컷인(45)보다 아래라
       * 시트가 열리면 바가 그 밑으로 들어간다.
       * `StockDetailShell`이 `pb-[72px]`로 본문 끝에 이만큼 자리를 비워 둬서 마지막 줄을 덮지 않는다.
       */}
      <div className="glass fixed inset-x-0 bottom-0 z-30 flex h-[72px] items-center gap-3 px-4 lg:hidden">
        <div className="min-w-0 grow">
          <p className="text-xs text-ink-faint">현재가</p>
          {panel?.quote ? (
            <DualCurrency krw={priceKrw} usdAmount={us ? priceLocal : null} />
          ) : (
            <p className="text-sm text-ink-faint">—</p>
          )}
        </div>

        {(["sell", "buy"] as const).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setSide(s)}
            className={`shrink-0 rounded-xl px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-40 ${
              s === "sell" ? "bg-neon-pink" : "bg-neon-blue"
            }`}
          >
            {s === "sell" ? "매도" : "매수"}
          </button>
        ))}
      </div>

      {/*
       * 시트를 닫는 것은 아무것도 바꾸지 않는다 — 확인 다이얼로그의 `취소`와 같은 규약(FR-022).
       * 패널을 `side`가 있을 때만 마운트해 닫을 때 수량·상태가 초기화되게 둔다.
       */}
      {side && (
        <DialogShell title={side === "sell" ? "매도" : "매수"} onDismiss={() => setSide(null)}>
          <OrderPanel companyId={companyId} saw={saw} initialSide={side} />
        </DialogShell>
      )}
    </>
  );
}
