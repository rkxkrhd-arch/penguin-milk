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

/**
 * 별 배경을 22개 화면에 유지할지 판정하는 게이트 (005 FR-036 · 2026-09-04 오너 조건).
 *
 * **오너가 "FCP가 너무 길면 뉴스 페이지에만"이라고 조건을 달았으므로 그 값을 그대로 잰다.**
 * 다만 별 캔버스는 첫 페인트 이후에 붙고 새 의존성도 없어서 FCP는 거의 움직이지 않을 것으로
 * 보고 있다. 실제로 위험한 것은 저사양 기기에서 **매 프레임 도는 비용**이라 그것을 함께 잰다.
 *
 * 판정: FCP 회귀 100ms 초과 또는 CPU 4배 스로틀에서 프레임 평균 8ms 초과.
 */
const FRAME_WINDOW = 120;
const FRAME_BUDGET_MS = 8;

let frameSum = 0;
let frameCount = 0;

/**
 * ⚠️ **프레임마다 부르는 함수라 판정을 한 번만 한다.** `enabled()`는 `URLSearchParams`를
 * 새로 만들므로 초당 60번 부르면 재는 행위가 재려는 대상을 느리게 만든다.
 */
let frameGate: boolean | null = null;

export function reportFrame(ms: number): void {
  if (frameGate === null) frameGate = enabled();
  if (!frameGate) return;

  frameSum += ms;
  frameCount += 1;
  if (frameCount < FRAME_WINDOW) return;

  const average = frameSum / frameCount;
  frameSum = 0;
  frameCount = 0;
  console.info(`[perf] frame ${average.toFixed(2)}ms (예산 ${FRAME_BUDGET_MS}ms · 005 FR-036)`);
}

/** FCP·LCP를 한 번 보고한다. `Providers`가 엔진과 함께 부른다. */
export function observePaint(): void {
  if (!enabled() || typeof PerformanceObserver === "undefined") return;
  try {
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        // `paint`에는 FP와 FCP가 함께 오는데 게이트가 보는 것은 FCP다.
        if (entry.entryType === "paint" && entry.name !== "first-contentful-paint") continue;
        const label = entry.entryType === "paint" ? "FCP" : "LCP";
        console.info(`[perf] ${label} ${entry.startTime.toFixed(0)}ms (005 FR-036 게이트)`);
      }
    });
    // `buffered`가 없으면 이 함수가 붙기 전에 지나간 페인트를 놓친다.
    observer.observe({ type: "paint", buffered: true });
    observer.observe({ type: "largest-contentful-paint", buffered: true });
  } catch {
    // 지원하지 않는 환경에서 화면을 깨뜨릴 이유가 없다.
  }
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
