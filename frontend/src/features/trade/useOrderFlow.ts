"use client";

import { useCallback, useState } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import { api, ApiError } from "@/api/client";
import type { components } from "@/api/schema";
import { useOrderPreview, type PreviewOrder } from "@/lib/trade";

type OrderPreview = components["schemas"]["OrderPreview"];
type OrderResult = components["schemas"]["OrderResult"];
type OrderConfirm = components["schemas"]["OrderConfirm"];
type Side = components["schemas"]["Side"];
type Saw = components["schemas"]["Saw"];

/**
 * 견적과 확정이 어디로 가는가 (009 FR-034 · S63).
 *
 * <p>1차 주문과 세션 주문은 <b>경로가 다르고 흐름은 같다</b> — 패널 → 확인 → 확정 → 결과.
 * 계약이 두 경로를 나눈 이유는 세션 경로가 실시간 현재가·현재 환율을 읽지 않게 하려는 것이고
 * (`openapi.yaml` replay 배너), 화면 쪽에서는 그 차이가 "어느 URL을 부르나"뿐이다. 그래서 흐름을
 * 두 벌로 만들지 않고 <b>목적지만 주입</b>한다. 주지 않으면 1차 그대로다.
 *
 * <p>`usePreview`가 훅인 이유: 1차 견적은 창을 열어 둔 동안 5초 폴링이고 세션 견적은 폴링하지
 * 않는다 — 그 차이는 쿼리 옵션에 있어 함수 하나로는 갈 수 없다. 이름이 `use`로 시작하는 것은
 * 규칙(rules-of-hooks)이 그 호출을 훅으로 보게 하려는 것이고, 실제로도 렌더마다 조건 없이 불린다.
 */
export interface OrderEndpoints {
  usePreview: (
    companyId: number,
    order: PreviewOrder | null,
    options: { paused: boolean },
  ) => UseQueryResult<OrderPreview, Error>;
  place: (companyId: number, body: OrderConfirm) => Promise<OrderResult>;
}

/** 1차 주문 — `POST /api/orders/preview` · `POST /api/orders`. 기본값이다. */
const LIVE_ENDPOINTS: OrderEndpoints = {
  usePreview: useOrderPreview,
  place: (_companyId, body) => api.post<OrderResult>("/api/orders", body),
};

/**
 * 주문 흐름 한 사이클(T036, FR-008·009) —
 * 패널 `매수/매도` → {@link OrderFlow.open} → 확인 다이얼로그(`POST /api/orders/preview`)
 * → {@link OrderFlow.confirm}(`POST /api/orders`) → 결과 다이얼로그.
 *
 * <p><b>견적은 창이 열려 있는 동안 계속 갱신된다</b>(`useOrderPreview`, 5초). 이 훅은 그 견적을
 * 스스로 들고 있지 않고 쿼리에서 읽는다 — 한 데이터의 소유자는 하나여야 하고(AGENTS.md §4),
 * 요청→응답으로 오는 것의 소유자는 쿼리 캐시다. 여기 상태로 복사해 두면 폴링이 캐시를 갱신해도
 * 사본은 그대로여서 **확인 시트가 지난 가격으로 체결을 보여주는** 그 사고가 다시 난다.
 *
 * <p>`clientOrderId`는 <b>확정 버튼을 누른 시점의 견적 것</b>을 실어 보낸다. 폴링이 새 견적을
 * 받을 때마다 값이 갈리므로, 사용자가 마지막으로 본 금액과 같은 것을 확정해야 한다.
 * 같은 값으로 재도착하면 서버가 이중 체결 없이 원래 결과를 200으로 준다(멱등, R-02) —
 * 확정 버튼 연타는 그래서 안전하고, 이 폴링이 그 보장을 건드리지 않는다.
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
  /**
   * **확정 요청 중이거나 첫 견적을 기다리는 중.** 폴링 갱신은 여기 들어오지 않는다 —
   * 들어오면 5초마다 확정 버튼이 깜빡이며 비활성이 된다.
   */
  pending: boolean;
  error: ApiError | null;
  /**
   * 마지막 갱신이 실패했다 — 화면의 금액은 **마지막으로 받은 견적** 그대로다.
   * 값이 살아 있으므로 실패를 빨간 에러로 올리지 않고 다이얼로그가 한 줄로 알린다(FR-029).
   */
  refreshFailed: boolean;
  open: (side: Side, qty: number) => void;
  /**
   * 체결을 확정한다. {@code newsTopicIds}는 그 방문에서 눌러서 연 토픽(003 FR-007) —
   * {@code saw.news}가 참이어도 목록을 훑기만 했으면 비어 있다.
   */
  confirm: (saw: Saw, newsTopicIds: readonly number[]) => Promise<void>;
  cancel: () => void;
  closeResult: () => void;
  dismissError: () => void;
}

export function useOrderFlow(
  companyId: number,
  onExecuted?: () => void,
  /** 견적·확정의 목적지. 생략하면 1차 주문 경로다(009 FR-034 — 세션이 자기 경로를 넘긴다). */
  endpoints: OrderEndpoints = LIVE_ENDPOINTS,
): OrderFlow {
  const [order, setOrder] = useState<PreviewOrder | null>(null);
  const [result, setResult] = useState<OrderResult | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState<ApiError | null>(null);

  // 확정이 날아가는 동안에는 견적을 멈춘다 — `처리 중…` 위에서 금액이 바뀌면 사용자는
  // 무엇이 체결되는지 알 수 없다.
  const query = endpoints.usePreview(companyId, order, { paused: confirming });
  const preview = order === null ? null : (query.data ?? null);
  const previewError = query.error instanceof ApiError ? query.error : null;

  const open = useCallback((side: Side, qty: number) => {
    setConfirmError(null);
    // 누를 때마다 `attempt`를 올려 견적 키를 새로 만든다 — 방향·수량이 같으면 키가 같아,
    // 첫 견적이 실패한 뒤 같은 버튼을 다시 눌러도 쿼리가 돌지 않는다.
    setOrder((prev) => ({ side, qty, attempt: (prev?.attempt ?? 0) + 1 }));
  }, []);

  const confirm = useCallback(
    async (saw: Saw, newsTopicIds: readonly number[]) => {
      // 폴링이 돌고 있으므로 **지금 화면에 있는 견적**을 집어서 간다. 렌더 시점의 `preview`를
      // 클로저로 잡으면 그 사이 갱신된 값과 갈릴 수 있다.
      const current = query.data;
      if (!current) return;
      setConfirming(true);
      setConfirmError(null);
      try {
        const placed = await endpoints.place(companyId, {
          companyId,
          side: current.side,
          qty: current.qty,
          clientOrderId: current.clientOrderId,
          saw,
          // 계약이 `Saw` 옆의 형제 필드로 받는다 — `Saw`가 불리언 넷이라는 전제를 지킨다.
          sawNewsTopicIds: [...newsTopicIds],
        });
        setOrder(null);
        setResult(placed);
        onExecuted?.();
      } catch (e) {
        // 확정 시점 재검사에서 막힌 경우(장 마감·현금 소진 등) — 확인 다이얼로그를 열어 둔 채 사유만 보여준다
        setConfirmError(e as ApiError);
      } finally {
        setConfirming(false);
      }
    },
    [companyId, query.data, onExecuted, endpoints],
  );

  const cancel = useCallback(() => {
    setOrder(null);
    setConfirmError(null);
  }, []);

  const closeResult = useCallback(() => setResult(null), []);
  const dismissError = useCallback(() => setConfirmError(null), []);

  return {
    preview,
    result,
    // 첫 견적이 오기 전에는 다이얼로그가 아직 없다 — 그동안 패널의 주문 버튼을 잠근다.
    pending: confirming || (order !== null && query.isPending),
    // 견적이 한 번도 못 온 경우에만 에러로 올린다. 값이 있는데 갱신만 실패한 것은 `refreshFailed`다.
    error: confirmError ?? (preview === null ? previewError : null),
    refreshFailed: preview !== null && previewError !== null,
    open,
    confirm,
    cancel,
    closeResult,
    dismissError,
  };
}
