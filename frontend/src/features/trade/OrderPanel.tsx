"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@/api/client";
import { DualCurrency } from "@/components/shell/DualCurrency";
import { Button } from "@/components/ui/Button";
import { AmountRow } from "@/components/ui/Stat";
import { Surface } from "@/components/ui/Surface";
import { invalidateAfterTrade } from "@/lib/queryKeys";
import { useRequireLogin } from "@/lib/useRequireLogin";
import { useOrderPanel } from "@/lib/trade";
import { useQuote } from "@/lib/quotes/useQuote";
import type { components } from "@/api/schema";

import { TradeConfirmDialog } from "./TradeConfirmDialog";
import { TradeResultDialog } from "./TradeResultDialog";
import { useOrderFlow } from "./useOrderFlow";
import { hhmmKst, price, won } from "./format";
import { useSawNewsTopicIds, useSawValue } from "./SawScope";

type Side = components["schemas"]["Side"];
type Saw = components["schemas"]["Saw"];

// 확인 4항목의 기본값은 `SawScope`가 컨텍스트로 준다 — 종목 상세 밖에서는 전부 꺼진 값이 온다.

/** `saw`를 밖에서 넘긴 자리의 토픽 id — 아래 참고. */
const NO_TOPICS: readonly number[] = Object.freeze([]);

/**
 * 종목 상세의 주문 패널(T033·T048, FR-001·003·004, screens.md S5).
 *
 * <ul>
 *   <li>매수/매도 토글 · 수량 스테퍼(정수, 하한 1) · `MAX`(위탁수수료 포함 최대 수량은 서버가 준다)</li>
 *   <li>장이 닫혀 있어도 <b>매매할 수 있다</b>(003 FR-004, 2026-09-17 개정). 버튼은 그대로 두고
 *       `다음 개장 HH:MM (한국시간)`만 안내한다. 무슨 값으로 체결되는지는 확인 다이얼로그가 말한다</li>
 *   <li>비로그인(`cashKrw === null`)이면 확인 다이얼로그를 <b>열지 않고</b> 로그인 유도 이벤트만 쏜다(FR-020, C2)</li>
 * </ul>
 *
 * @param saw 이번 방문에서 사용자가 실제로 본 정보 4항목(FR-007). 넘기지 않으면
 *            {@code SawScope}가 컨텍스트로 준 값을 쓴다 — 판정은 {@code useSawWatch}가 한다
 *            (research.md R-12).
 */
export function OrderPanel({
  companyId,
  saw: sawProp,
  initialSide = "buy",
}: {
  companyId: number;
  /** 넘기지 않으면 `SawScope`가 컨텍스트로 준 값을 쓴다. */
  saw?: Saw;
  initialSide?: Side;
}) {
  // 훅은 조건 없이 부른다 — `sawProp ?? useSawValue()`로 쓰면 prop이 있을 때 훅이 건너뛰어
  // 렌더마다 훅 순서가 달라진다.
  const watched = useSawValue();
  const watchedTopicIds = useSawNewsTopicIds();
  const saw = sawProp ?? watched;
  /*
   * `saw`를 밖에서 넘기는 것은 **판정 전체를 대신하겠다**는 뜻이다. 그때 토픽 id만 컨텍스트에서
   * 끌어오면 넘겨받은 4항목과 어긋난 짝이 서버로 간다 — `news: false`인데 연 기사가 둘인 식이다.
   */
  const newsTopicIds = sawProp ? NO_TOPICS : watchedTopicIds;
  const [side, setSide] = useState<Side>(initialSide);
  const [qty, setQty] = useState(1);
  const queryClient = useQueryClient();

  // 조회는 `lib/trade`의 훅을 지난다 — 화면이 `api.get`을 직접 부르지 않는다(AGENTS.md §4).
  // 모바일 CTA 바(T081)와 같은 키를 쓰므로 한 화면에서 현재가가 갈리지 않고,
  // 키가 `qk.company(id)` 아래라 체결 직후 무효화에도 함께 따라온다.
  const { data: panel, error } = useOrderPanel(companyId);
  const panelError = error instanceof ApiError ? error : null;

  /*
   * 현재가만 시세 스토어에서 읽는다(`lib/quotes/quoteStore.ts`). 이 패널의 폴링은 60초이고
   * 그것은 **개폐 전환을 따라가려고** 둔 주기라(FR-004 · SC-003) 시세에는 너무 느리다.
   * 같은 화면의 헤더도 같은 스토어를 보므로 두 현재가가 갈리지 않는다.
   *
   * ⚠️ 훅은 조건 없이 부른다 — 아래 `if (!panel)`보다 위에 있어야 한다.
   */
  const live = useQuote(companyId);

  // 체결 뒤에는 이 패널만이 아니라 헤더 총자산·주문내역·랭킹·포트폴리오가 함께 낡는다.
  // 키를 손으로 나열하지 않고 한 곳(invalidateAfterTrade)에 모아 둔다 — 한 줄 빠지면
  // 헤더에 옛날 잔고가 남고, 그건 diff에 안 보인다 (AGENTS.md §4).
  const flow = useOrderFlow(companyId, () => invalidateAfterTrade(queryClient, companyId));

  // 진입은 자유롭고 **동작만** 로그인을 요구한다(001 AU-06 "로그인 없이 체험").
  const requireLogin = useRequireLogin();

  if (!panel) {
    return (
      <Surface as="section" className="text-sm text-ink-faint">
        {panelError ? panelError.message : "주문 정보를 불러오는 중…"}
      </Surface>
    );
  }

  const loggedIn = panel.cashKrw !== null;
  // 스토어가 비어 있으면 패널 응답이 들고 온 값을 쓴다 — 캐시 적중으로 그린 렌더가 그 자리다.
  const quote = live.quote ?? panel.quote;
  const us = quote?.currency === "USD";
  const fxRate = panel.fx?.rate ?? 1;
  const holding = panel.holdingQty ?? 0;
  const maxBuyQty = panel.maxBuyQty ?? 0;
  const limit = side === "buy" ? maxBuyQty : holding;

  const amountLocal = (quote?.price ?? 0) * qty;
  const amountKrw = us ? amountLocal * fxRate : amountLocal;

  /*
   * **매매 가능 여부와 최대 수량은 서버 응답 그대로 둔다.**
   *
   * `maxBuyQty`는 서버가 자기 시세로 계산한 값이라 스토어의 더 최신 가격과 미세하게 어긋날 수
   * 있다. 그래도 화면에서 다시 계산하지 않는다 — 그러면 서버와 다른 판정 기준이 하나 더 생기고,
   * 최종 판정은 어차피 `POST /api/orders`가 서버에서 다시 한다(FR-010).
   * 위의 예상 금액은 어림값이고, 확정 금액은 `OrderPreview`가 통째로 다시 받아 온다.
   */
  /*
   * **장 마감은 더 이상 매매를 막지 않는다**(003 FR-004, 2026-09-17 개정). 닫혀 있으면 그 시장에서
   * 마지막으로 거래된 가격에 체결되므로, 남는 조건은 "체결할 값이 있는가" 하나다 — 현재가와,
   * 미국이면 환율.
   *
   * 개폐 판정은 사라지지 않고 **안내**로 간다(아래 `market.open`). 지금 보는 값이 실시간인지
   * 아닌지를 말하지 않은 채 거래를 열면 사용자는 자기가 보던 숫자가 실시간인 줄 알고 확정한다.
   */
  const tradable = panel.quote !== null && (!us || panel.fx !== null);
  const canSubmit = tradable && qty >= 1 && (!loggedIn || limit >= qty);

  // 로그인 판정과 이벤트 발행을 화면이 직접 하지 않는다(001 useRequireLogin) —
  // 로그인돼 있지 않으면 확인 다이얼로그를 열지 않고 로그인 다이얼로그가 뜬다(C2).
  const submit = () => requireLogin.run(() => flow.open(side, qty));

  return (
    <Surface as="section" className="flex flex-col gap-4">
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
          className="num w-full rounded-xl border border-glass-border bg-glass py-2 text-center text-ink"
        />
        <Stepper label="수량 늘리기" onClick={() => setQty((n) => n + 1)}>
          +
        </Stepper>
        <Button
          variant="outline"
          onClick={() => setQty(Math.max(1, limit))}
          disabled={!loggedIn || limit < 1}
          className="font-semibold"
        >
          MAX
        </Button>
      </div>

      {/* 예상 금액 — 원화 크게, 달러 작게(병기는 DualCurrency가 소유한다, AGENTS.md §5) */}
      <DualCurrency krw={amountKrw} usd={us ? amountLocal : null} variant="stack" />

      {/* 요약 */}
      <dl className="flex flex-col gap-1 text-sm">
        <AmountRow label="가용현금" value={loggedIn ? won(panel.cashKrw!) : "—"} />
        <AmountRow label="보유수량" value={loggedIn ? `${holding}주` : "—"} />
        <AmountRow
          label="최대매수"
          value={loggedIn ? (maxBuyQty > 0 ? `${maxBuyQty}주` : "잔고가 부족합니다") : "—"}
        />
        {quote && <AmountRow label="현재가" value={price(quote.price, quote.currency)} />}
      </dl>

      <Button
        variant={side === "sell" ? "danger" : "primary"}
        size="lg"
        onClick={submit}
        disabled={!canSubmit || flow.pending}
      >
        {side === "buy" ? "매수" : "매도"}
      </Button>

      {/*
        마감 중에는 다음 개장만 적는다.

        `장 마감`도, 체결 금액도 여기 두지 않는다 — 패널 위쪽에 `현재가` 줄이 이미 그 숫자를
        보여 주고 있어서 바로 아래에 같은 값을 다시 적으면 한 화면에 같은 금액이 두 번 선다.
        **무슨 값으로 체결되는지는 확인 다이얼로그가 말한다**(`TradeConfirmDialog`) — 확정 직전이
        그 말이 필요한 자리이고, 그 줄은 FR-004·SC-013을 위해 남겨 두었다.
      */}
      {!panel.market.open && panel.market.nextOpenAt && (
        <p className="text-center text-sm text-ink-faint">
          다음 개장 {hhmmKst(panel.market.nextOpenAt)} (한국시간)
        </p>
      )}
      {panel.quote === null && (
        /*
          문구는 003 스펙이 정한 것이다(Acceptance 6 · Edge Cases). 종전에는 `현재가를 불러오지
          못했습니다 · 다시 시도`였는데 **다시 시도할 수단이 이 화면에 없다** — 주문 패널은 스스로
          폴링해서 값이 돌아오면 저절로 풀린다. 그리고 그 문장은 바로 위 버튼이 왜 잠겼는지를
          말해 주지 않는다. 잠긴 버튼과 이유를 한 문장으로 붙인다(2026-09-21).
        */
        <p className="text-center text-sm text-ink-faint">현재가를 불러올 수 없어 주문할 수 없습니다</p>
      )}
      {flow.error && !flow.preview && (
        <p className="text-center text-sm text-neon-pink">{flow.error.message}</p>
      )}

      {flow.preview && (
        <TradeConfirmDialog
          preview={flow.preview}
          pending={flow.pending}
          error={flow.error}
          refreshFailed={flow.refreshFailed}
          onCancel={flow.cancel}
          onConfirm={() => void flow.confirm(saw, newsTopicIds)}
        />
      )}
      {flow.result && <TradeResultDialog result={flow.result} onClose={flow.closeResult} />}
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
