/**
 * 성능 예산 계측.
 *
 * - **`shell:ready`** — 화면 진입 → 헤더 자산·기준환율 p95 1초 (001 SC-009 · T063)
 * - **`panel:ready`** — 국가 클릭 → 브리핑 패널 표시 p95 1초 (005 SC-001 · T079)
 *
 * 상시 켜 두는 계측이 아니다. `?perf=1`이나 `NEXT_PUBLIC_PERF=1`일 때만 기록한다 —
 * User Timing 엔트리는 지우지 않으면 계속 쌓여서, 재는 행위가 재려는 대상을 느리게 만든다.
 */
const ENTRY = "shell:ready";

/** 005 SC-001 — 국가 클릭에서 패널이 카드를 그리기까지. */
const PANEL_START = "panel:click";
const PANEL_ENTRY = "panel:ready";

function enabled(): boolean {
  if (typeof window === "undefined" || typeof performance === "undefined") return false;
  if (process.env.NEXT_PUBLIC_PERF === "1") return true;
  return new URLSearchParams(window.location.search).has("perf");
}

/**
 * 헤더가 자산·환율을 실제로 그린 순간 한 번 호출한다.
 * 기준점은 navigationStart(= performance.now()의 0)이라 별도 mark를 찍지 않아도 된다.
 */
export function markShellReady(): void {
  if (!enabled()) return;
  if (performance.getEntriesByName(ENTRY, "measure").length > 0) return; // 첫 도달만 잰다
  try {
    performance.measure(ENTRY);
    const ms = performance.getEntriesByName(ENTRY, "measure")[0]?.duration ?? 0;
    // 계측 플래그를 켠 사람에게 보여주는 것이 목적이다.
    console.info(`[perf] ${ENTRY} ${ms.toFixed(0)}ms (예산 1000ms · SC-009)`);
  } catch {
    // User Timing이 없는 환경에서 화면을 깨뜨릴 이유가 없다.
  }
}

/** 테스트·재측정용. */
export function resetShellReady(): void {
  if (typeof performance?.clearMeasures === "function") performance.clearMeasures(ENTRY);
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
