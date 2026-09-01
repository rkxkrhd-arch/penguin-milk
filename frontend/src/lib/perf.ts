/**
 * SC-009 — 화면 진입에서 헤더의 자산·기준환율이 뜨기까지 p95 1초 (T063).
 *
 * 상시 켜 두는 계측이 아니다. `?perf=1`이나 `NEXT_PUBLIC_PERF=1`일 때만 기록한다 —
 * User Timing 엔트리는 지우지 않으면 계속 쌓여서, 재는 행위가 재려는 대상을 느리게 만든다.
 */
const ENTRY = "shell:ready";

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
