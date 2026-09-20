"use client";

import { useSyncExternalStore } from "react";

/**
 * `wide`(1440~)인가 — **CSS로 감추는 것만으로는 부족한 자리가 쓴다.**
 *
 * <p>주식 화면은 폭에 따라 <b>무엇을 마운트할지</b>가 갈린다(`app/stocks/page.tsx`).
 * `hidden wide:block`으로 감추기만 하면 좁은 화면에서도 그 트리가 서서 조회를 하고, 화면에
 * 닿지도 않는 응답을 모바일이 받아 간다. 폭을 아는 쪽이 정해야 한다.
 *
 * <p>`useSyncExternalStore`인 것은 `AGENTS.md §8`이 정한 자리다 — 서버는 화면 폭을 모르므로
 * 렌더 중에 `matchMedia`를 읽으면 첫 렌더가 어긋나고, effect에서 `setState`로 때우면 렌더가
 * 한 번 더 돈다. 서버 스냅샷은 <b>`false`</b>다(폭을 모르면 넓다고 보지 않는다).
 *
 * <p><b>기준값을 여기 적지 않는다.</b> `globals.css`의 `--breakpoint-wide`를 그대로 읽으므로
 * 화면의 `wide:` 클래스들과 <b>같은 한 값</b>을 본다 — 숫자를 옮겨 적으면 토큰을 고치는 날
 * 한쪽만 낡은 값에 남아, 열이 둘인데 폭은 하나인 어긋남이 된다.
 */
const WIDE_FALLBACK = "1440px";

/**
 * 토큰을 읽은 것만 기억해 둔다 — `getComputedStyle`이 렌더마다 도는 것을 막으려는 것이고,
 * **`MediaQueryList` 자체를 들고 있지는 않는다.** 들고 있으면 그 객체가 만들어진 시점의
 * 화면을 영영 돌려준다(테스트에서 폭을 바꿔도 첫 값이 남았다).
 */
let wideMedia: string | null = null;

function wideMediaQuery(): MediaQueryList {
  wideMedia ??= `(min-width: ${
    getComputedStyle(document.documentElement).getPropertyValue("--breakpoint-wide").trim() ||
    WIDE_FALLBACK
  })`;
  return window.matchMedia(wideMedia);
}

export function useIsWide(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const query = wideMediaQuery();
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    },
    () => wideMediaQuery().matches,
    () => false,
  );
}
