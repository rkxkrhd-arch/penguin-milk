/**
 * 성능 예산 계측.
 *
 * - **`shell:ready`** — 화면 진입 → 내비가 인증·기준환율을 반영 (001 SC-009 ①)
 * - **`asset:ready`** — 화면 진입 → 지갑 요약 카드가 금액 표시, p95 1초 (001 SC-009 ② · 001 SC-009)
 * - **`panel:ready`** — 국가 클릭 → 브리핑 패널 표시 p95 1초 (005 SC-001 · T079)
 *
 * **예산이 둘로 나뉜 이유**(001 SC-009): 001 SC-009는 원래 "헤더 자산·기준환율"을 한 덩어리로
 * 재고 있었는데, 009가 헤더를 좌측 내비로 옮기면서 내비가 지갑을 부르지 않게 되었다.
 * 그래서 셸이 자리를 잡는 시점과 금액이 그려지는 시점이 갈라졌다.
 * **1초 예산은 `asset:ready`가 이어받고, 그것은 뉴스 화면에서만 측정된다** — 적용 범위가
 * 전 화면에서 뉴스 화면으로 줄어든 것이며 009가 그 축소를 명시적으로 승인했다.
 *
 * 상시 켜 두는 계측이 아니다. `?perf=1`이나 `NEXT_PUBLIC_PERF=1`일 때만 기록한다 —
 * User Timing 엔트리는 지우지 않으면 계속 쌓여서, 재는 행위가 재려는 대상을 느리게 만든다.
 */
const ENTRY = "shell:ready";

/** 001 SC-009 ② — 지갑 요약 카드가 금액을 실제로 그린 순간. */
const ASSET_ENTRY = "asset:ready";

/** 005 SC-001 — 국가 클릭에서 패널이 카드를 그리기까지. */
const PANEL_START = "panel:click";
const PANEL_ENTRY = "panel:ready";

function enabled(): boolean {
  if (typeof window === "undefined" || typeof performance === "undefined") return false;
  if (process.env.NEXT_PUBLIC_PERF === "1") return true;
  return new URLSearchParams(window.location.search).has("perf");
}

/**
 * 첫 도달만 재는 공통 처리. 기준점은 navigationStart(= `performance.now()`의 0)이라
 * 별도 mark를 찍지 않아도 된다.
 */
function measureOnce(entry: string, note: string): void {
  if (!enabled()) return;
  if (performance.getEntriesByName(entry, "measure").length > 0) return; // 첫 도달만 잰다
  try {
    performance.measure(entry);
    const ms = performance.getEntriesByName(entry, "measure")[0]?.duration ?? 0;
    // 계측 플래그를 켠 사람에게 보여주는 것이 목적이다.
    console.info(`[perf] ${entry} ${ms.toFixed(0)}ms (${note})`);
  } catch {
    // User Timing이 없는 환경에서 화면을 깨뜨릴 이유가 없다.
  }
}

/** 내비가 인증·환율을 실제로 반영한 순간 한 번 호출한다(001 SC-009 ①). */
export function markShellReady(): void {
  measureOnce(ENTRY, "001 SC-009 ①");
}

/**
 * 지갑 요약 카드가 금액을 실제로 그린 순간 한 번 호출한다(001 SC-009 ② · 001 SC-009).
 *
 * **뉴스 화면에서만 불린다.** 다른 화면에는 금액이 없으므로 잴 것도 없다.
 */
export function markAssetReady(): void {
  measureOnce(ASSET_ENTRY, "예산 1000ms · SC-009");
}

/** 테스트·재측정용. */
export function resetShellReady(): void {
  if (typeof performance?.clearMeasures === "function") {
    performance.clearMeasures(ENTRY);
    performance.clearMeasures(ASSET_ENTRY);
  }
}

/**
 * 국가를 클릭한 순간 (005 SC-001 · T079).
 *
 * **클릭마다 다시 잰다** — `shell:ready`와 달리 여러 번 일어나는 동작이고,
 * 나라를 바꿔 가며 누를 때마다의 지연이 관심사다.
 */
export function markPanelClick(): void {
  if (!enabled()) return;
  try {
    performance.clearMarks(PANEL_START);
    performance.clearMeasures(PANEL_ENTRY);
    performance.mark(PANEL_START);
  } catch {
    // User Timing이 없는 환경에서 화면을 깨뜨릴 이유가 없다.
  }
}

/**
 * 패널이 카드를 실제로 그린 순간.
 *
 * 예산을 넘으면 국가 **호버** 시 `queryClient.prefetchQuery(qk.newsTopics(code))`를 거는 것이
 * 다음 수단이다(T079). 지금 걸지 않는 이유: 호버만 해도 5개국을 전부 받게 되고,
 * 실측이 예산 안이면 그건 순수한 낭비다.
 */
export function markPanelReady(): void {
  if (!enabled()) return;
  try {
    if (performance.getEntriesByName(PANEL_START, "mark").length === 0) return;
    performance.measure(PANEL_ENTRY, PANEL_START);
    const ms = performance.getEntriesByName(PANEL_ENTRY, "measure")[0]?.duration ?? 0;
    console.info(`[perf] ${PANEL_ENTRY} ${ms.toFixed(0)}ms (예산 1000ms · 005 SC-001)`);
  } catch {
    // 같은 이유
  }
}
