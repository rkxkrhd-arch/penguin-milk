/**
 * 성능 예산 계측.
 *
 * - **`shell:ready`** — 화면 진입 → 내비가 인증·기준환율을 반영 (001 SC-009 ①)
 * - **`asset:ready`** — 화면 진입 → 지갑 요약 카드가 금액 표시, p95 1초 (001 SC-009 ② · 001 SC-009)
 * - **`panel:ready`** — 국가 클릭 → 브리핑 패널 표시 p95 1초 (005 SC-001 · T079)
 * - **`news-date:ready`** — 날짜 변경 → 그 날짜의 토픽 건수가 지구본에 보이기까지 p95 1초 (009 SC-004 · S32)
 * - **`news:ready`·`screener:ready`·`detail:ready`·`topic:ready`** — 화면 진입 → 그 화면이
 *   데이터를 처음 그린 순간. **예산이 아니라 전후 비교용이다** (S15P21E103-226)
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

/** 009 SC-004 — 날짜를 바꾼 순간에서 그 날짜의 답이 지구본에 그려지기까지. 005 SC-001과 같은 예산이다. */
const DATE_START = "news-date:change";
const DATE_ENTRY = "news-date:ready";

/** 009 SC-016 — 주차 전진에서 그 주차 화면 네 가지가 보이기까지. */
const WEEK_START = "replay-week:advance";
const WEEK_ENTRY = "replay-week:ready";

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
 * 화면마다 **빈 스켈레톤이 물러난 시각** (S15P21E103-226).
 *
 * 공개 데이터를 서버에서 미리 조회하는 것이 값을 하는지 판정하려면 지금 수치를 먼저 알아야
 * 하는데, **그것을 재는 수단이 없었다.** `shell:ready`는 셸을, `asset:ready`는 지갑을 보고,
 * FCP·LCP는 무엇이 그려졌는지를 말하지 않는다 — 뉴스 화면은 지구본이 먼저 칠해지므로 카드가
 * 전부 비어 있어도 LCP는 빠르게 찍힌다.
 *
 * **예산이 아니다.** 통과·실패를 가르는 값이 없고, 같은 조건에서 잰 전후 두 수치를 견주는
 * 데만 쓴다. 그래서 `note`에 예산 대신 무엇을 재는 값인지를 적는다.
 */
const SCREEN_NOTE = "빈 스켈레톤 시간 · S15P21E103-226";

export const SCREEN_ENTRY = {
  news: "news:ready",
  screener: "screener:ready",
  detail: "detail:ready",
  topic: "topic:ready",
} as const;

export type ScreenEntry = (typeof SCREEN_ENTRY)[keyof typeof SCREEN_ENTRY];

/**
 * 이 문서를 연 주소 — **모듈이 처음 평가될 때 한 번 붙잡는다.**
 *
 * <p>`location.search`를 나중에 읽으면 안 된다. 화면이 조건을 바꿀 때마다 `replace`로
 * 주소를 갈아 끼우므로(`app/stocks/page.tsx`) 그때 읽은 값은 <b>지금 보고 있는 화면</b>이지
 * <b>이 문서를 연 주소</b>가 아니다. 아래 `markScreenReady`가 묻는 것은 뒤엣것이다.
 */
const ENTRY_SEARCH =
  typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).toString();

/**
 * 화면이 데이터를 처음 그린 순간 한 번 호출한다.
 *
 * ⚠️ **기준점이 navigationStart라 그 주소를 직접 열었을 때만 뜻이 있다**(`measureOnce`).
 * `/news`에서 링크를 눌러 `/stocks`로 가면 `screener:ready`는 **뉴스를 연 시각부터** 잰 값이
 * 된다. 재는 절차가 매번 주소를 직접 여는 것은 그래서다.
 *
 * ### `when`이 생긴 이유 (2026-09-16)
 *
 * 목록과 상세가 **한 주소**가 되면서(`app/stocks/page.tsx`) 한 번의 문서 로드 안에서 둘 다
 * 그려질 수 있게 됐다. `/stocks`를 열어 목록을 훑다가 종목을 고르면 `detail:ready`가 찍히는데,
 * 그 값에는 **사용자가 목록을 훑어본 시간이 통째로 들어 있다.** 화면은 멀쩡해 보이고 대시보드의
 * 숫자만 조용히 부풀어 오른다 — 눈으로는 못 잡는 종류다.
 *
 * 그래서 부르는 쪽이 *"이 값이 지금 뜻이 있는가"*를 함께 넘긴다. 판정 자체는
 * {@link openedWith}가 돕는다.
 */
export function markScreenReady(entry: ScreenEntry, when = true): void {
  if (!when) return;
  measureOnce(entry, SCREEN_NOTE);
}

/**
 * 이 문서를 연 주소에 그 파라미터가 있었나 — `detail:ready`가 뜻을 갖는 조건이다.
 *
 * <p>`/stocks?company=42`를 직접 열었으면 참이고, `/stocks`를 연 뒤 종목을 고른 것이면
 * 거짓이다. 뒤엣것에서 재면 <b>훑어본 시간까지 포함된 값</b>이 나간다(위 §`when`이 생긴 이유).
 */
export function openedWith(param: string): boolean {
  return new URLSearchParams(ENTRY_SEARCH).has(param);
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

/**
 * 날짜를 바꾼 순간 (009 SC-004 · S32). `◀ ▶`·달력·`오늘로`·구간 칩 어느 쪽으로 바꿔도 같은
 * 지점에서 잰다 — 화면의 `go()` 하나가 부른다. `markPanelClick`과 같은 이유로 바꿀 때마다 다시 잰다.
 */
export function markDateChange(): void {
  if (!enabled()) return;
  try {
    performance.clearMarks(DATE_START);
    performance.clearMeasures(DATE_ENTRY);
    performance.mark(DATE_START);
  } catch {
    // User Timing이 없는 환경에서 화면을 깨뜨릴 이유가 없다.
  }
}

/**
 * 그 날짜의 답이 지구본에 실제로 그려진 순간. **임시로 보이던 직전 날짜 값이 물러난 시점**이다 —
 * 날짜를 바꾼 직후에도 화면에는 값이 있지만(`keepPreviousData`) 그것은 아직 답이 아니다.
 *
 * 예산을 넘으면 `◀ ▶`의 양옆 날짜를 `prefetchQuery`로 미리 받는 것이 다음 수단이다. 지금 걸지
 * 않는 이유는 `markPanelReady`와 같다 — 실측이 예산 안이면 그건 순수한 낭비다.
 */
export function markDateReady(): void {
  if (!enabled()) return;
  try {
    if (performance.getEntriesByName(DATE_START, "mark").length === 0) return;
    performance.measure(DATE_ENTRY, DATE_START);
    const ms = performance.getEntriesByName(DATE_ENTRY, "measure")[0]?.duration ?? 0;
    console.info(`[perf] ${DATE_ENTRY} ${ms.toFixed(0)}ms (예산 1000ms · 009 SC-004)`);
  } catch {
    // 같은 이유
  }
}

/**
 * `다음 주로`를 누른 순간 (009 SC-016 · S70).
 *
 * <p><b>날짜 전환과 같은 모양이고 이유도 같다</b>(`markDateChange`) — 여러 번 일어나는 동작이라
 * 누를 때마다 다시 잰다. 재는 구간은 <b>전진 요청부터 그 주차 화면 네 가지가 그려지기까지</b>이고,
 * 전진 응답만 오면 끝이 아니다 — 주차 화면은 그 뒤 `GET .../week`를 한 번 더 받는다.
 */
export function markWeekAdvance(): void {
  if (!enabled()) return;
  try {
    performance.clearMarks(WEEK_START);
    performance.clearMeasures(WEEK_ENTRY);
    performance.mark(WEEK_START);
  } catch {
    // User Timing이 없는 환경에서 화면을 깨뜨릴 이유가 없다.
  }
}

/**
 * 그 주차의 네 가지가 실제로 그려진 순간.
 *
 * <p>예산(1초)을 넘으면 다음 수단은 <b>토픽 조회를 미리 만드는 것</b>이다(plan-serving S3 — 넷 중 셋은
 * 인덱스 있는 범위 조회라 여유가 있다고 보고 롤업 표를 만들지 않았다). 지금 만들지 않는 이유는
 * `markPanelReady`와 같다 — 실측이 예산 안이면 그 표는 순수한 중복이고, 원천이 바뀌었을 때
 * 어느 쪽이 진실인지 판정할 자리가 없어진다.
 */
export function markWeekReady(): void {
  if (!enabled()) return;
  try {
    if (performance.getEntriesByName(WEEK_START, "mark").length === 0) return;
    performance.measure(WEEK_ENTRY, WEEK_START);
    const ms = performance.getEntriesByName(WEEK_ENTRY, "measure")[0]?.duration ?? 0;
    console.info(`[perf] ${WEEK_ENTRY} ${ms.toFixed(0)}ms (예산 1000ms · 009 SC-016)`);
  } catch {
    // 같은 이유
  }
}
