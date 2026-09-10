"use client";

import { useSyncExternalStore } from "react";

/**
 * 구글 애널리틱스 4 (gtag.js) — 측정 ID와 동의 상태.
 *
 * **동의 전에는 gtag.js를 아예 부르지 않는다.** 구글 동의 모드(Consent Mode)의
 * `denied` 기본값만 걸고 태그를 띄우는 방법도 있지만, 그렇게 하면 쿠키만 안 심을 뿐
 * 페이지 주소와 IP는 그대로 구글에 나간다. IP는 개인정보이므로 사전 동의를 요구하는
 * 국내 기준에서는 그 핑도 수집이다. 그래서 켜고 끄는 축을 **스크립트를 부르는지 여부**
 * 하나로 뒀다 — 거부하면 구글로 나가는 요청이 0건이다.
 *
 * 광고 신호(`ad_*`)는 동의해도 계속 `denied`다. 이 서비스는 광고를 돌리지 않으므로
 * 받을 이유가 없는 값이고, 받아 두면 나중에 "왜 이게 켜져 있나"를 아무도 답하지 못한다.
 */
export const GA_MEASUREMENT_ID = "G-0B3WJ251Y0";

/**
 * 프로덕션 빌드에서만 보낸다.
 *
 * `pnpm dev`로 띄운 화면까지 집계에 들어가면 우리가 하루에 새로고침한 횟수가 실제 방문자
 * 수를 덮는다. 이 값은 빌드 때 상수로 치환되므로 개발 빌드에는 스크립트 태그 자체가
 * 문서에 남지 않는다.
 *
 * **`NEXT_PUBLIC_ANALYTICS=1`이면 개발 서버에서도 붙는다** — 연결을 확인할 때 쓴다.
 * `lib/perf`의 `NEXT_PUBLIC_PERF`와 같은 성격의 스위치이고, 기본값은 꺼짐이다.
 * ⚠️ **켜면 localhost에서 나간 것도 실제 속성에 그대로 쌓인다.** 확인이 끝나면 끈다.
 */
export const ANALYTICS_ENABLED =
  process.env.NODE_ENV === "production" || process.env.NEXT_PUBLIC_ANALYTICS === "1";

/** 사용자가 고른 값. **아직 안 고른 상태(`null`)와 거부는 다르다** — 전자만 배너를 띄운다. */
export type AnalyticsConsent = "granted" | "denied";

const STORAGE_KEY = "consent:analytics";

/**
 * 동의로 **치지 않는다**. 저장된 값이 없거나 아는 값이 아니면 `null`이다.
 *
 * 이 함수가 조용히 `"granted"`로 기울면 배너를 띄우기도 전에 수집이 시작된다.
 * 그래서 아는 문자열 둘만 통과시킨다.
 */
function readStored(): AnalyticsConsent | null {
  if (typeof window === "undefined") return null;
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return stored === "granted" || stored === "denied" ? stored : null;
  } catch {
    // 사파리 사생활 보호 모드처럼 저장이 막힌 브라우저 — 매번 다시 묻는 것이 유일한 손해다.
    return null;
  }
}

const listeners = new Set<() => void>();

/**
 * `getSnapshot`은 부를 때마다 같은 값을 돌려줘야 한다(React가 무한 루프로 읽는다).
 * `localStorage`를 매번 읽지 않고 여기 담아 두고, 바뀔 때만 갈아 끼운다.
 */
let cached: AnalyticsConsent | null | undefined;

function refresh(): void {
  cached = readStored();
  for (const listener of listeners) listener();
}

/** 다른 탭에서 고른 것도 따라간다 — `lib/auth`가 세션에 쓰는 방식과 같다. */
const onStorage = (event: StorageEvent) => {
  if (event.key !== null && event.key !== STORAGE_KEY) return;
  refresh();
};

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener("storage", onStorage);
  };
}

function getSnapshot(): AnalyticsConsent | null {
  if (cached === undefined) cached = readStored();
  return cached;
}

/** 서버에는 저장소가 없다 — 아직 안 고른 것으로 본다. */
const getServerSnapshot = (): AnalyticsConsent | null => null;

export const analyticsConsentStore = { subscribe, getSnapshot, getServerSnapshot };

/** 배너의 두 버튼이 부른다. 철회 UI가 생기면 같은 함수에 `"denied"`를 주면 된다. */
export function setAnalyticsConsent(value: AnalyticsConsent): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, value);
  } catch {
    // 저장이 막혀도 이번 방문 동안은 고른 값을 지킨다.
  }
  refresh();
}

/** 동의했을 때만 참이다. **모르는 값·거부·아직 안 고름은 전부 거짓이다.** */
export function consentAllowsAnalytics(consent: AnalyticsConsent | null): boolean {
  return consent === "granted";
}

/** 테스트용 — 모듈에 남은 캐시를 비운다. */
export function resetAnalyticsConsentCache(): void {
  cached = undefined;
}

/**
 * 지금 동의 상태. 배너와 태그가 같은 값을 본다 — 버튼을 누른 순간 배너가 사라지고
 * 태그가 붙는 것이 한 번의 렌더로 끝난다.
 *
 * 서버에는 저장소가 없어 값이 갈리므로 `useSyncExternalStore`를 쓴다. effect에서
 * `setState`로 때우면 렌더가 한 번 더 돈다(`AGENTS.md` §8).
 */
export function useAnalyticsConsent(): AnalyticsConsent | null {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
