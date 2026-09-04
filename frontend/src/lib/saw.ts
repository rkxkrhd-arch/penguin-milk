import type { components } from "@/api/schema";

type Saw = components["schemas"]["Saw"];

/**
 * 확인 항목 4개 (003 FR-007 · 004 FR-020) — **키와 라벨의 단일 출처.**
 *
 * <p>순서가 곧 표시 순서다. `MyOrdersList`(주문 목록)와 `TradeResultDialog`(체결 결과)가
 * <b>같은 네 항목을 각자</b> 적어 두고 있었다 — 계약 `Saw`에 항목이 늘면 한쪽만 늘어나고,
 * 사용자는 같은 체크리스트가 화면마다 다른 것을 본다.
 *
 * <p>표기까지 갈려 있었다: 주문 목록은 lucide `Check`/`X`, 결과 다이얼로그는 `✓`/`✗` 문자였다.
 * 후자는 <b>글꼴이 정하는 모양</b>이라 OS마다 크기가 다르고 `currentColor`도 보장되지 않는다
 * (`AGENTS.md §6`이 이모지를 금지한 것과 같은 이유다). 아이콘은 `SawChecklist`가 소유한다.
 */
export const SAW_ITEMS: ReadonlyArray<{ key: keyof Saw; label: string }> = [
  { key: "news", label: "뉴스" },
  { key: "chart", label: "차트" },
  { key: "volume", label: "거래량" },
  { key: "fin", label: "재무" },
] as const;

export type { Saw };
