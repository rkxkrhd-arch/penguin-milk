"use client";

import { useState } from "react";
import type { components } from "@/api/schema";
import { ApiError } from "@/api/client";
import type { OrderResult } from "@/api/replay";
import { Button } from "@/components/ui/Button";
import { AmountRow } from "@/components/ui/Stat";
import { price, rate, won } from "@/features/trade/format";
import { useExecuteReplayOrder, useReplayOrderPanel } from "@/lib/replay";
import type { Saw } from "@/lib/saw";

type CompanyRef = components["schemas"]["CompanyRef"];
type Side = components["schemas"]["Side"];

/** 거래일이 하루도 없는 주차의 안내(FR-030). 문구는 스펙 카피 그대로다. */
export const NOT_TRADABLE_MESSAGE = "이 주에는 거래일이 없어 매매할 수 없습니다";

/**
 * 세션 주문 상자 (009 FR-030·FR-034·FR-039 · S63).
 *
 * <p><b>1차 `features/trade/OrderPanel`을 그대로 쓰지 못했다.</b> 그 패널은 안에서 실시간 주문 패널
 * (`useOrderPanel` → `/api/companies/{id}/order-panel`)과 실시간 시세 스토어(`useQuote`)를 읽는다 —
 * 세션이 부르면 안 되는 바로 그 열일곱 곳 중 둘이다(FR-037 · SC-011). 그래서 조작(매수/매도·수량·MAX)은
 * 같은 모양으로 다시 세운다.
 *
 * <p>현재가 자리에 <b>주차 종가</b>가 오고 환율도 <b>주차 시점 환율</b>이다(FR-039). 둘 다 응답이
 * 들고 온다.
 *
 * <h2>확인 다이얼로그가 없다 (2026-09-17 오너 요청)</h2>
 * <b>`매수`·`매도`를 누르면 그 자리에서 체결된다.</b> 1차 주문이 확인 단계를 두는 이유는 체결가가
 * 5초마다 움직이기 때문인데(`useOrderFlow`), 세션의 체결가는 그 주차 종가 하나로 고정이라 값이
 * 달라질 수 없는 것을 한 번 더 묻는 단계가 된다. 주차마다 여러 종목을 사고파는 화면에서 클릭만
 * 두 배가 되어 걷어냈다.
 *
 * <p>견적 자체는 여전히 부른다 — 확정에 필요한 멱등 키가 거기서 나온다(`useExecuteReplayOrder`).
 *
 * <p><b>체결 결과는 이 상자가 그리지 않는다.</b> 성공하면 {@link onExecuted}로 넘기고, 부르는 쪽이
 * 오버레이를 닫은 뒤 결과를 띄운다 — 닫히는 상자 안에서 다이얼로그를 열면 그 상자와 함께 사라진다.
 *
 * <p>거래일이 없는 주차(`tradable=false`)는 상자를 열 수 없다 — 부르는 쪽이 `매매` 버튼을 내리고
 * {@link NOT_TRADABLE_MESSAGE}를 적는다. 여기서도 한 번 더 막는 것은 응답이 그 사이 바뀌었을 때다.
 */
export function ReplayOrderBox({
  sessionId,
  weekNo,
  company,
  saw,
  onExecuted,
}: {
  sessionId: number;
  weekNo: number;
  company: CompanyRef;
  /** 이 주차에서 확인한 것(FR-046). 뉴스는 열어 본 토픽이 있으면 참이다 — `WeekScreen` 참고. */
  saw: Saw;
  /** 체결 성공. 부르는 쪽이 오버레이를 닫고 결과를 띄운다. */
  onExecuted: (result: OrderResult) => void;
}) {
  const [side, setSide] = useState<Side>("buy");
  const [qty, setQty] = useState(1);

  const { data: panel, error } = useReplayOrderPanel(sessionId, weekNo, company.id);
  const panelError = error instanceof ApiError ? error : null;
  const execute = useExecuteReplayOrder(sessionId);
  const executeError = execute.error instanceof ApiError ? execute.error : null;

  if (!panel) {
    return (
      <p className="text-sm text-ink-faint">
        {panelError ? panelError.message : "주문 정보를 불러오는 중…"}
      </p>
    );
  }

  const us = company.currency === "USD";
  const limit = side === "buy" ? (panel.maxBuyQty ?? 0) : panel.holdingQty;
  // 매매 가능 여부와 최대 수량은 서버 응답 그대로 — 최종 판정은 어차피 서버가 다시 한다(1차와 같다).
  const tradable = panel.tradable && panel.closeLocal !== null && (!us || panel.fx !== null);
  const canSubmit = tradable && qty >= 1 && limit >= qty;

  return (
    <div className="flex flex-col gap-4">
      {/* 매수 / 매도 — 배경색만으로 선택을 알리지 않는다(AGENTS.md §6) */}
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-void-2 p-1">
        {(["buy", "sell"] as const).map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={side === s}
            onClick={() => {
              setSide(s);
              setQty(1);
            }}
            className={`rounded-lg py-2 text-sm font-semibold ${
              side === s ? "bg-glass text-ink shadow-sm" : "text-ink-faint"
            }`}
          >
            {s === "buy" ? "매수" : "매도"}
          </button>
        ))}
      </div>

      <div className="flex items-center gap-2">
        <Stepper label="수량 줄이기" onClick={() => setQty((n) => Math.max(1, n - 1))}>
          −
        </Stepper>
        <input
          type="number"
          min={1}
          step={1}
          value={qty}
          onChange={(e) => setQty(Math.max(1, Math.floor(Number(e.target.value) || 1)))}
          aria-label="수량"
          className="num sheen w-full rounded-xl border border-glass-border bg-glass py-2 text-center text-ink"
        />
        <Stepper label="수량 늘리기" onClick={() => setQty((n) => n + 1)}>
          +
        </Stepper>
        <Button
          variant="outline"
          onClick={() => setQty(Math.max(1, limit))}
          disabled={limit < 1}
          className="font-semibold"
        >
          MAX
        </Button>
      </div>

      <dl className="flex flex-col gap-1 text-sm">
        <AmountRow
          label="주차 종가"
          value={panel.closeLocal === null ? "—" : price(panel.closeLocal, company.currency)}
        />
        {us && <AmountRow label="주차 환율" value={panel.fx ? rate(panel.fx.rate) : "—"} />}
        <AmountRow label="가용현금" value={won(panel.cashKrw)} />
        <AmountRow label="보유수량" value={`${panel.holdingQty}주`} />
        <AmountRow
          label="최대매수"
          value={
            panel.maxBuyQty === null ? "—" : panel.maxBuyQty > 0 ? `${panel.maxBuyQty}주` : "잔고가 부족합니다"
          }
        />
      </dl>

      {/*
        누르면 그 자리에서 체결된다 — 확인 다이얼로그가 없다(위 문서 주석). 연타는 서버의 멱등
        키가 막지만, 요청이 도는 동안에는 눌러도 아무 일이 없게 잠가 둔다.

        ⚠️ **이름이 위 토글과 달라야 한다.** 토글도 `매수`·`매도`라 같은 이름을 쓰면 한 창에 같은
        이름의 버튼이 둘이 되고, 보조 기술로는 구분할 방법이 없다. 확인 창이 있던 동안에는 잘못
        눌러도 한 번 더 물었지만 이제는 그대로 체결되므로, **누르면 돈이 움직이는 쪽**에 동사를
        붙여 가른다.
      */}
      <Button
        variant={side === "sell" ? "danger" : "primary"}
        size="lg"
        onClick={() =>
          execute.mutate(
            { companyId: company.id, side, qty, saw },
            { onSuccess: onExecuted },
          )
        }
        disabled={!canSubmit || execute.isPending}
      >
        {execute.isPending ? "체결 중…" : side === "buy" ? "매수하기" : "매도하기"}
      </Button>

      {!panel.tradable && <p className="text-center text-sm text-ink-faint">{NOT_TRADABLE_MESSAGE}</p>}
      {panel.tradable && panel.closeLocal === null && (
        <p className="text-center text-sm text-ink-faint">이 주차의 종가가 없어 매매할 수 없습니다</p>
      )}
      {/*
        확정 시점 재검사에서 막힌 경우(현금 소진·수량 초과 등). 상자를 닫지 않고 사유만 적는다 —
        수량을 고쳐 다시 누를 수 있어야 한다.
      */}
      {executeError && <p className="text-center text-sm text-neon-pink">{executeError.message}</p>}
    </div>
  );
}

function Stepper({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="sheen h-10 w-10 shrink-0 rounded-xl border border-glass-border text-lg font-semibold text-ink-dim"
    >
      {children}
    </button>
  );
}
