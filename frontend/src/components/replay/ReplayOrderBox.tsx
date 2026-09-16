"use client";

import { X } from "lucide-react";
import { useState } from "react";
import type { components } from "@/api/schema";
import { ApiError } from "@/api/client";
import { Button } from "@/components/ui/Button";
import { AmountRow } from "@/components/ui/Stat";
import { Surface } from "@/components/ui/Surface";
import { TradeConfirmDialog } from "@/features/trade/TradeConfirmDialog";
import { TradeResultDialog } from "@/features/trade/TradeResultDialog";
import { useOrderFlow, type OrderEndpoints } from "@/features/trade/useOrderFlow";
import { price, rate, won } from "@/features/trade/format";
import { usePlaceReplayOrder, useReplayOrderPanel, useReplayOrderPreview } from "@/lib/replay";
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
 * 같은 모양으로 다시 세우고, <b>확인·결과 다이얼로그와 컷인은 1차 것을 그대로 쓴다</b>(FR-034) —
 * `useOrderFlow`에 세션 경로를 주입하고 다이얼로그에 주차 표기(`weekLabel`)만 더한다.
 *
 * <p>현재가 자리에 <b>주차 종가</b>가 오고 환율도 <b>주차 시점 환율</b>이다(FR-039). 둘 다 응답이
 * 들고 오고 화면은 곱하기 하나도 하지 않는다 — 예상 금액은 견적(`OrderPreview`)이 통째로 준다.
 *
 * <p>거래일이 없는 주차(`tradable=false`)는 상자를 열 수 없다 — 부르는 쪽이 `매매` 버튼을 내리고
 * {@link NOT_TRADABLE_MESSAGE}를 적는다. 여기서도 한 번 더 막는 것은 응답이 그 사이 바뀌었을 때다.
 */
export function ReplayOrderBox({
  sessionId,
  weekNo,
  company,
  weekLabel,
  saw,
  onClose,
}: {
  sessionId: number;
  weekNo: number;
  company: CompanyRef;
  /** `3주차 · 2020-03-13 체결` — 다이얼로그가 그대로 그린다(FR-034). */
  weekLabel: string;
  /** 이 주차에서 확인한 것(FR-046). 뉴스는 열어 본 토픽이 있으면 참이다 — `WeekScreen` 참고. */
  saw: Saw;
  onClose: () => void;
}) {
  const [side, setSide] = useState<Side>("buy");
  const [qty, setQty] = useState(1);

  const { data: panel, error } = useReplayOrderPanel(sessionId, weekNo, company.id);
  const panelError = error instanceof ApiError ? error : null;
  const place = usePlaceReplayOrder(sessionId);

  /*
   * 세션 경로 주입(FR-034). `usePreview`는 훅이라 이름이 `use`로 시작한다 — 렌더마다 조건 없이 불린다.
   * 무효화는 `usePlaceReplayOrder`가 성공 시 `invalidateAfterReplayTrade`로 한다(실시간 것과 갈라 둔다).
   */
  const endpoints: OrderEndpoints = {
    usePreview: (companyId, order) => useReplayOrderPreview(sessionId, companyId, order),
    place: (_companyId, body) => place.mutateAsync(body),
  };
  const flow = useOrderFlow(company.id, undefined, endpoints);

  if (!panel) {
    return (
      <Surface as="section" className="text-sm text-ink-faint">
        {panelError ? panelError.message : "주문 정보를 불러오는 중…"}
      </Surface>
    );
  }

  const us = company.currency === "USD";
  const limit = side === "buy" ? (panel.maxBuyQty ?? 0) : panel.holdingQty;
  // 매매 가능 여부와 최대 수량은 서버 응답 그대로 — 최종 판정은 어차피 서버가 다시 한다(1차와 같다).
  const tradable = panel.tradable && panel.closeLocal !== null && (!us || panel.fx !== null);
  const canSubmit = tradable && qty >= 1 && limit >= qty;

  return (
    <Surface as="section" aria-label={`${company.name} 주문`} className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-ink">{company.name}</p>
        <button
          type="button"
          onClick={onClose}
          aria-label="주문 닫기"
          className="rounded-lg p-1 text-ink-dim hover:bg-void-2 hover:text-ink"
        >
          <X aria-hidden className="size-4" />
        </button>
      </div>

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
          className="num w-full rounded-xl border border-glass-border bg-glass py-2 text-center text-ink"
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

      <Button
        variant={side === "sell" ? "danger" : "primary"}
        size="lg"
        onClick={() => flow.open(side, qty)}
        disabled={!canSubmit || flow.pending}
      >
        {side === "buy" ? "매수" : "매도"}
      </Button>

      {!panel.tradable && <p className="text-center text-sm text-ink-faint">{NOT_TRADABLE_MESSAGE}</p>}
      {panel.tradable && panel.closeLocal === null && (
        <p className="text-center text-sm text-ink-faint">이 주차의 종가가 없어 매매할 수 없습니다</p>
      )}
      {flow.error && !flow.preview && <p className="text-center text-sm text-neon-pink">{flow.error.message}</p>}

      {flow.preview && (
        <TradeConfirmDialog
          preview={flow.preview}
          pending={flow.pending}
          error={flow.error}
          refreshFailed={flow.refreshFailed}
          weekLabel={weekLabel}
          onCancel={flow.cancel}
          // 세션에는 `SawScope`가 없다 — 이 주차에서 본 것은 부르는 쪽이 넘긴다. 연 토픽 id는 서버가
          // `views`로 이미 갖고 있어 여기서 다시 보내지 않는다.
          onConfirm={() => void flow.confirm(saw, [])}
        />
      )}
      {flow.result && (
        <TradeResultDialog result={flow.result} weekLabel={weekLabel} onClose={flow.closeResult} />
      )}
    </Surface>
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
      className="h-10 w-10 shrink-0 rounded-xl border border-glass-border text-lg font-semibold text-ink-dim"
    >
      {children}
    </button>
  );
}
