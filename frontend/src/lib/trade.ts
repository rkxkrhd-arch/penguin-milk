"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { components } from "@/api/schema";
import { qk } from "./queryKeys";

export type OrderPanelData = components["schemas"]["OrderPanel"];

/** 개폐 전환을 1분 안에 반영한다(T048, FR-004 · SC-003). */
export const ORDER_PANEL_POLL_MS = 60_000;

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
    queryFn: () => api.get<OrderPanelData>(`/api/companies/${companyId}/order-panel`),
    refetchInterval: ORDER_PANEL_POLL_MS,
  });
}
