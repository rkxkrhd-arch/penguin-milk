"use client";

import { useCallback, useState } from "react";
import { api, ApiError } from "@/api/client";
import type { components } from "@/api/schema";

type OrderPreview = components["schemas"]["OrderPreview"];
type OrderResult = components["schemas"]["OrderResult"];
type Side = components["schemas"]["Side"];
type Saw = components["schemas"]["Saw"];

/**
 * 주문 흐름 한 사이클(T036, FR-008·009) —
 * 패널 `매수/매도` → {@link OrderFlow.open}(`POST /api/orders/preview`) → 확인 다이얼로그
 * → {@link OrderFlow.confirm}(`POST /api/orders`) → 결과 다이얼로그.
 *
 * <p>`clientOrderId`는 preview가 발급한 값을 그대로 확정에 실어 보낸다 — 같은 값으로 재도착하면
 * 서버가 이중 체결 없이 원래 결과를 200으로 준다(멱등, R-02). 그래서 확정 버튼 연타도 안전하다.
 *
 * <p>`cancel`은 <b>아무 요청도 보내지 않는다</b> — 확인 다이얼로그를 닫을 뿐 잔고·보유수량은 그대로다(FR-022).
 *
 * @param onExecuted 체결 성공 직후. **호출부가 여기서 `invalidateAfterTrade`를 부른다**
 *                  (`OrderPanel` 참고, AGENTS.md §4) — 이 훅은 캐시 무효화를 스스로 하지 않는다.
 *                  소유자를 하나로 두려는 것이다: 훅과 호출부가 각자 부르면 두 번 무효화된다.
 */
export interface OrderFlow {
  preview: OrderPreview | null;
  result: OrderResult | null;
  pending: boolean;
  error: ApiError | null;
  open: (side: Side, qty: number) => Promise<void>;
  confirm: (saw: Saw) => Promise<void>;
  cancel: () => void;
  closeResult: () => void;
  dismissError: () => void;
}

export function useOrderFlow(companyId: number, onExecuted?: () => void): OrderFlow {
  const [preview, setPreview] = useState<OrderPreview | null>(null);
  const [result, setResult] = useState<OrderResult | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  const open = useCallback(
    async (side: Side, qty: number) => {
      setPending(true);
      setError(null);
      try {
        setPreview(
          await api.post<OrderPreview>("/api/orders/preview", { companyId, side, qty }),
        );
      } catch (e) {
        // MARKET_CLOSED · INSUFFICIENT_CASH · INSUFFICIENT_QTY(409) · QUOTE/FX_UNAVAILABLE(503)
        setError(e as ApiError);
      } finally {
        setPending(false);
      }
    },
    [companyId],
  );

  const confirm = useCallback(
    async (saw: Saw) => {
      if (!preview) return;
      setPending(true);
      setError(null);
      try {
        const placed = await api.post<OrderResult>("/api/orders", {
          companyId,
          side: preview.side,
          qty: preview.qty,
          clientOrderId: preview.clientOrderId,
          saw,
        });
        setPreview(null);
        setResult(placed);
        onExecuted?.();
      } catch (e) {
        // 확정 시점 재검사에서 막힌 경우(장 마감·현금 소진 등) — 확인 다이얼로그를 열어 둔 채 사유만 보여준다
        setError(e as ApiError);
      } finally {
        setPending(false);
      }
    },
    [companyId, preview, onExecuted],
  );

  const cancel = useCallback(() => {
    setPreview(null);
    setError(null);
  }, []);

  const closeResult = useCallback(() => setResult(null), []);
  const dismissError = useCallback(() => setError(null), []);

  return { preview, result, pending, error, open, confirm, cancel, closeResult, dismissError };
}
