"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@/api/client";
import { invalidateAfterTrade } from "@/lib/queryKeys";
import { useRequireLogin } from "@/lib/useRequireLogin";
import { useOrderPanel } from "@/lib/trade";
import type { components } from "@/api/schema";
import { DualCurrency } from "./DualCurrency";
import { TradeConfirmDialog } from "./TradeConfirmDialog";
import { TradeResultDialog } from "./TradeResultDialog";
import { useOrderFlow } from "./useOrderFlow";
import { hhmmKst, price, won } from "./format";

type Side = components["schemas"]["Side"];
type Saw = components["schemas"]["Saw"];

const NOTHING_SEEN: Saw = { news: false, chart: false, volume: false, fin: false };

/**
 * 종목 상세의 주문 패널(T033·T048, FR-001·003·004, screens.md S5).
 *
 * <ul>
 *   <li>매수/매도 토글 · 수량 스테퍼(정수, 하한 1) · `MAX`(위탁수수료 포함 최대 수량은 서버가 준다)</li>
 *   <li>장이 닫혀 있으면 주문 버튼 비활성 + `장 마감 · 다음 개장 HH:MM (한국시간)`.
 *       1분 폴링이라 화면을 열어 둔 채 개장하면 곧 활성으로 바뀐다</li>
 *   <li>비로그인(`cashKrw === null`)이면 확인 다이얼로그를 <b>열지 않고</b> 로그인 유도 이벤트만 쏜다(FR-020, C2)</li>
 * </ul>
 *
 * @param saw 이번 방문에서 사용자가 실제로 본 정보 4항목(FR-007). 002가 상세 화면의 상호작용
 *            신호를 넘겨줄 때까지는 전부 {@code false}로 둔다(research.md R-12).
 */
export function OrderPanel({
  companyId,
  saw = NOTHING_SEEN,
  initialSide = "buy",
}: {
  companyId: number;
  saw?: Saw;
  initialSide?: Side;
}) {
  const [side, setSide] = useState<Side>(initialSide);
  const [qty, setQty] = useState(1);
  const queryClient = useQueryClient();

  // 조회는 `lib/trade`의 훅을 지난다 — 화면이 `api.get`을 직접 부르지 않는다(AGENTS.md §4).
  // 모바일 CTA 바(T081)와 같은 키를 쓰므로 한 화면에서 현재가가 갈리지 않고,
  // 키가 `qk.company(id)` 아래라 체결 직후 무효화에도 함께 따라온다.
  const { data: panel, error } = useOrderPanel(companyId);
  const panelError = error instanceof ApiError ? error : null;

  // 체결 뒤에는 이 패널만이 아니라 헤더 총자산·주문내역·랭킹·포트폴리오가 함께 낡는다.
  // 키를 손으로 나열하지 않고 한 곳(invalidateAfterTrade)에 모아 둔다 — 한 줄 빠지면
  // 헤더에 옛날 잔고가 남고, 그건 diff에 안 보인다 (AGENTS.md §4).
  const flow = useOrderFlow(companyId, () => invalidateAfterTrade(queryClient, companyId));

  // 진입은 자유롭고 **동작만** 로그인을 요구한다(001 AU-06 "로그인 없이 체험").
  const requireLogin = useRequireLogin();

  if (!panel) {
    return (
      <section className="glass rounded-2xl p-4 text-sm text-ink-faint">
        {panelError ? panelError.message : "주문 정보를 불러오는 중…"}
      </section>
    );
  }

  const loggedIn = panel.cashKrw !== null;
  const us = panel.quote?.currency === "USD";
  const fxRate = panel.fx?.rate ?? 1;
  const holding = panel.holdingQty ?? 0;
  const maxBuyQty = panel.maxBuyQty ?? 0;
  const limit = side === "buy" ? maxBuyQty : holding;

  const amountLocal = (panel.quote?.price ?? 0) * qty;
  const amountKrw = us ? amountLocal * fxRate : amountLocal;

  const tradable = panel.market.open && panel.quote !== null && (!us || panel.fx !== null);
  const canSubmit = tradable && qty >= 1 && (!loggedIn || limit >= qty);

  // 로그인 판정과 이벤트 발행을 화면이 직접 하지 않는다(001 useRequireLogin) —
  // 로그인돼 있지 않으면 확인 다이얼로그를 열지 않고 로그인 다이얼로그가 뜬다(C2).
  const submit = () => requireLogin.run(() => void flow.open(side, qty));

  return (
    <section className="glass flex flex-col gap-4 rounded-2xl p-4">
      {/* 매수 / 매도 */}
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-void-2 p-1">
        {(["buy", "sell"] as const).map((s) => (
          <button
            key={s}
            type="button"
            // 배경색만으로 선택을 알리지 않는다(AGENTS.md §6) — 스크린리더에는 이게 유일한 신호다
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

      {/* 수량 스테퍼 + MAX */}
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
          className="w-full rounded-xl border border-glass-border bg-glass py-2 text-center font-mono tabular-nums text-ink"
        />
        <Stepper label="수량 늘리기" onClick={() => setQty((n) => n + 1)}>
          +
        </Stepper>
        <button
          type="button"
          onClick={() => setQty(Math.max(1, limit))}
          disabled={!loggedIn || limit < 1}
          className="rounded-xl border border-glass-border px-3 py-2 text-sm font-semibold text-ink-dim disabled:opacity-40"
        >
          MAX
        </button>
      </div>

      {/* 예상 금액 — 원화 크게, 달러 작게(병기는 DualCurrency가 소유한다, AGENTS.md §5) */}
      <DualCurrency krw={amountKrw} usdAmount={us ? amountLocal : null} layout="stack" />

      {/* 요약 */}
      <dl className="flex flex-col gap-1 text-sm">
        <Summary label="가용현금" value={loggedIn ? won(panel.cashKrw!) : "—"} />
        <Summary label="보유수량" value={loggedIn ? `${holding}주` : "—"} />
        <Summary
          label="최대매수"
          value={loggedIn ? (maxBuyQty > 0 ? `${maxBuyQty}주` : "잔고가 부족합니다") : "—"}
        />
        {panel.quote && (
          <Summary label="현재가" value={price(panel.quote.price, panel.quote.currency)} />
        )}
      </dl>

      <button
        type="button"
        onClick={submit}
        disabled={!canSubmit || flow.pending}
        className={`rounded-xl px-4 py-3 font-semibold text-white disabled:opacity-40 ${
          side === "sell" ? "bg-neon-pink" : "bg-neon-blue"
        }`}
      >
        {side === "buy" ? "매수" : "매도"}
      </button>

      {!panel.market.open && (
        <p className="text-center text-sm text-ink-faint">
          장 마감
          {panel.market.nextOpenAt && ` · 다음 개장 ${hhmmKst(panel.market.nextOpenAt)} (한국시간)`}
        </p>
      )}
      {panel.quote === null && (
        <p className="text-center text-sm text-ink-faint">현재가를 불러오지 못했습니다 · 다시 시도</p>
      )}
      {flow.error && !flow.preview && (
        <p className="text-center text-sm text-neon-pink">{flow.error.message}</p>
      )}

      {flow.preview && (
        <TradeConfirmDialog
          preview={flow.preview}
          pending={flow.pending}
          error={flow.error}
          onCancel={flow.cancel}
          onConfirm={() => void flow.confirm(saw)}
        />
      )}
      {flow.result && <TradeResultDialog result={flow.result} onClose={flow.closeResult} />}
    </section>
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

function Summary({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between">
      <dt className="text-ink-faint">{label}</dt>
      <dd className="font-mono tabular-nums text-ink-dim">{value}</dd>
    </div>
  );
}
