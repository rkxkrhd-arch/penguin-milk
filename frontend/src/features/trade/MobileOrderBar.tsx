"use client";

import { useState } from "react";
import type { components } from "@/api/schema";
import { useOrderPanel } from "@/lib/trade";
import { useQuote } from "@/lib/quotes/useQuote";
import { DialogShell } from "@/components/shell/DialogShell";
import { DualCurrency } from "@/components/shell/DualCurrency";
import { Button } from "@/components/ui/Button";

import { OrderPanel } from "./OrderPanel";

type Side = components["schemas"]["Side"];

/**
 * 모바일 주문 진입점(T081, `screens.md S5`·§8 S5b) — 하단 고정 CTA 바 72px → 바텀시트.
 *
 * <p><b>세로 스택 맨 아래에 주문 패널을 두지 않는 이유</b>(스펙의 결정): 모바일에서 상세는
 * 헤더 → 차트 → 캡션 → 뉴스 → 지표로 이어져 주문이 첫 화면에서 두 화면 아래(y≈1700)에 놓인다.
 * 그래서 바를 화면에 고정하고, 탭하면 패널을 시트로 올린다.
 *
 * <p>바에는 <b>현재가와 매도/매수</b>만 둔다. 수량·비용·확인은 시트 안의
 * {@link OrderPanel}이 그대로 맡는다 — 같은 패널이 데스크톱 우측 열에도 서 있고,
 * 둘은 현재가를 같은 시세 스토어에서 읽으므로 갈리지 않는다(`lib/quotes/quoteStore.ts`).
 *
 * <p>`lg:` 이상에서는 렌더하지 않는다. 그 폭에서는 `StockDetailShell`의 우측 열이 패널을 직접 세운다.
 */
export function MobileOrderBar({ companyId }: { companyId: number }) {
  const [side, setSide] = useState<Side | null>(null);
  const { data: panel } = useOrderPanel(companyId);

  /*
   * 현재가는 시세 스토어에서 읽는다 — 시트 안의 `OrderPanel`과 헤더도 같은 스토어를 보므로
   * 셋이 언제나 같은 값을 그린다. 스토어가 비어 있으면 패널 응답의 값으로 떨어진다.
   */
  const live = useQuote(companyId);
  const quote = live.quote ?? panel?.quote;

  const us = quote?.currency === "USD";
  const priceLocal = quote?.price ?? 0;
  const priceKrw = us ? priceLocal * (panel?.fx?.rate ?? 1) : priceLocal;

  return (
    <>
      {/*
       * z-30은 헤더/푸터 층이다(screens.md §3). 다이얼로그(40)·컷인(45)보다 아래라
       * 시트가 열리면 바가 그 밑으로 들어간다.
       * `StockDetailShell`이 `pb-[72px]`로 본문 끝에 이만큼 자리를 비워 둬서 마지막 줄을 덮지 않는다.
       */}
      {/*
       * `data-tour`는 5단계의 **대비책**이다(001 FR-042). 주 대상인 우측 주문 패널은
       * `hidden lg:block`이라 이 바가 서는 폭에서는 DOM에 없고, 대비책이 없으면 오버레이가
       * 2초 찾다 포기해 **딤도 말풍선도 없는 상태로 멈춘다** — 말풍선이 없으니 `다음`도
       * 없어서 스스로 넘어갈 수 없다. 이 바와 그 패널은 `lg`에서 정확히 갈리므로
       * (`lg:hidden` ↔ `hidden lg:block`) 둘 중 하나는 언제나 있다.
       */}
      <div
        data-tour="order-mobile"
        className="glass fixed inset-x-0 bottom-0 z-30 flex h-[72px] items-center gap-3 px-4 lg:hidden"
      >
        <div className="min-w-0 grow">
          {/*
           * 마감 중에는 이 값이 실시간이 아니다(003 FR-004). 라벨을 그대로 두면 바가 "현재가"라고
           * 말하는 동안 확인 창은 다른 이름으로 말해 한 화면에서 두 이름이 선다. 판정은 서버가 준
           * `priceBasis`를 그대로 쓴다 — 개폐에서 다시 유도하지 않는다.
           *
           * "종가"가 아니라 "마지막 체결가"다. 국내장은 마감 뒤에도 시간외단일가로 값이 움직여서,
           * 그 구간에는 정규장 종가와 다른 가격에 체결된다(`TradeConfirmDialog` 주석에 실측).
           */}
          <p className="text-xs text-ink-faint">
            {panel?.priceBasis === "close" ? "마지막 체결가" : "현재가"}
          </p>
          {quote ? (
            <DualCurrency krw={priceKrw} usd={us ? priceLocal : null} variant="inline" />
          ) : (
            <p className="text-sm text-ink-faint">—</p>
          )}
        </div>

        {(["sell", "buy"] as const).map((s) => (
          <Button
            key={s}
            variant={s === "sell" ? "danger" : "primary"}
            onClick={() => setSide(s)}
            className="shrink-0"
          >
            {s === "sell" ? "매도" : "매수"}
          </Button>
        ))}
      </div>

      {/*
       * 시트를 닫는 것은 아무것도 바꾸지 않는다 — 확인 다이얼로그의 `취소`와 같은 규약(FR-022).
       * 패널을 `side`가 있을 때만 마운트해 닫을 때 수량·상태가 초기화되게 둔다.
       */}
      {side && (
        <DialogShell title={side === "sell" ? "매도" : "매수"} onDismiss={() => setSide(null)}>
          <OrderPanel companyId={companyId} initialSide={side} />
        </DialogShell>
      )}
    </>
  );
}
