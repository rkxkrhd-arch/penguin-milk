"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { components } from "@/api/schema";
import { ingestQuote } from "./quotes/quoteStore";
import { qk } from "./queryKeys";

export type OrderPanelData = components["schemas"]["OrderPanel"];
export type OrderPreviewData = components["schemas"]["OrderPreview"];
type Side = components["schemas"]["Side"];

/** 개폐 전환을 1분 안에 반영한다(T048, FR-004 · SC-003). */
export const ORDER_PANEL_POLL_MS = 60_000;

/**
 * 확인 창을 열어 둔 동안의 견적 갱신 주기.
 *
 * <p>시세 파이프라인의 마이크로배치가 5초다(008 FR-008) — 그보다 자주 물어도 같은 값이 온다.
 *
 * <p><b>011이 시세를 상시 연결로 바꿨지만 여기는 그대로 폴링이다.</b> 견적은 현재가가 아니라
 * <b>서버가 수수료와 환율까지 얹어 계산한 결과</b>이고, 그 계산을 화면이 대신할 수 없다(헌법 III).
 * 확인 창이 열려 있는 짧은 동안만 도는 것이라 상시 통로를 열 이유도 없다.
 */
export const ORDER_PREVIEW_POLL_MS = 5_000;

/**
 * 확인 창이 들고 있는 주문 — 방향과 수량. 가격은 견적이 준다.
 *
 * `attempt`는 주문 버튼을 누른 횟수다(`qk.companyOrderPreview` 주석 참고).
 */
export type PreviewOrder = { side: Side; qty: number; attempt: number };

/**
 * 주문 패널 데이터 (003 FR-001·003·004) — 화면은 `api.get`을 직접 부르지 않는다(AGENTS.md §4).
 *
 * <p>데스크톱 우측 열 패널과 모바일 하단 CTA 바가 **같은 키를 공유한다.** 둘이 각자 조회하면
 * 한 화면에서 현재가가 갈릴 수 있고, 체결 후 무효화도 한쪽만 듣는다. 키가 `qk.company(id)`
 * 아래라 `invalidateAfterTrade` 한 번에 둘 다 갱신된다.
 *
 * <p>폴링은 개장 전환용이다 — 화면을 열어 둔 채 장이 열리면 1분 안에 버튼이 활성으로 바뀐다.
 */
export function useOrderPanel(companyId: number) {
  return useQuery<OrderPanelData>({
    queryKey: qk.companyOrderPanel(companyId),
    /*
     * 응답의 현재가를 시세 스토어에도 넣는다 — 상세 응답과 같은 이유다(`lib/stocks.ts`).
     * 이 패널이 60초마다 들고 오는 값과 5초 폴링이 들고 오는 값이 섞여도, `mergeQuote`가
     * `asOf`로 가려내므로 60초짜리 낡은 값이 최신 값을 덮지 않는다.
     */
    queryFn: async () => {
      const panel = await api.get<OrderPanelData>(`/api/companies/${companyId}/order-panel`);
      if (panel.quote) ingestQuote(panel.quote);
      return panel;
    },
    refetchInterval: ORDER_PANEL_POLL_MS,
  });
}

/**
 * 확인 다이얼로그의 견적 (003 FR-008) — **창을 열어 둔 동안 시세를 따라간다.**
 *
 * <p><b>가격만 따로 갱신하지 않는 이유.</b> 다이얼로그의 주문금액·위탁수수료·증권거래세·
 * 총 입금액·주문 후 현금이 전부 이 한 응답에서 나온다(`FeeBreakdown`). 가격 줄만 새 값으로
 * 갈면 아래 금액들은 옛 가격의 것으로 남아, 한 화면 안에서 서로 맞지 않는 숫자가 된다.
 * 견적을 통째로 다시 받아야 다섯 줄이 같은 시각을 가리킨다.
 *
 * <p><b>POST인데 `useQuery`인 이유.</b> `/api/orders/preview`는 계약이 "체결하지 않는다"고
 * 못 박은 조회다 — 본문이 필요해 POST일 뿐 부작용이 없다. 폴링·재시도·창 포커스 갱신을
 * 손으로 짜지 않으려고 쿼리에 얹는다(AGENTS.md §0: 직접 `useEffect` + `useState` 금지).
 *
 * <p><b>`gcTime: 0`</b> — 창을 닫으면 견적을 버린다. 남겨 두면 다시 열었을 때 지난 가격이
 * 한 프레임 먼저 뜨고, 확인 창에서 그 한 프레임은 "본 것과 다른 값"이다.
 *
 * @param paused 확정 요청이 날아가는 동안 `true`. 그 사이 폴링이 돌면 사용자가 누른 견적과
 *               다른 `clientOrderId`로 화면이 갈아끼워져, 처리 중인 금액이 눈앞에서 바뀐다.
 */
export function useOrderPreview(
  companyId: number,
  order: PreviewOrder | null,
  { paused = false }: { paused?: boolean } = {},
) {
  return useQuery<OrderPreviewData>({
    queryKey: qk.companyOrderPreview(
      companyId,
      order?.side ?? "buy",
      order?.qty ?? 0,
      order?.attempt ?? 0,
    ),
    queryFn: () => {
      // `enabled`가 막아 주지만, 키에 방향·수량이 들어 있어 계약을 여기서도 지켜 둔다.
      if (!order) throw new Error("주문 없이 견적을 부를 수 없다");
      return api.post<OrderPreviewData>("/api/orders/preview", {
        companyId,
        side: order.side,
        qty: order.qty,
      });
    },
    enabled: order !== null,
    refetchInterval: paused ? false : ORDER_PREVIEW_POLL_MS,
    // 탭이 뒤에 있으면 돌지 않는다 — 아무도 보지 않는 창 때문에 견적을 계속 발급할 이유가 없다.
    refetchIntervalInBackground: false,
    gcTime: 0,
  });
}
