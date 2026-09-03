"use client";

import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";

/**
 * 구글 로그인으로 보내는 주소 (001 FR-007 · 001 FR-012).
 *
 * **`returnTo`에는 경로와 쿼리를 함께 담는다.** 내비 하단 로그인과 뉴스 화면의 로그인 유도
 * 카드가 같은 주소를 만들어야 해서 한곳에 두었다 — 두 벌이 되면 한쪽만 쿼리를 빠뜨린다.
 */
export function loginHref(pathname: string, search: string): string {
  return `/oauth2/authorization/google?returnTo=${encodeURIComponent(`${pathname}${search}`)}`;
}

const NO_SUBSCRIBE = () => () => {};

/**
 * 서버 렌더에서는 경로만, 하이드레이션 후에는 쿼리까지 담는다.
 *
 * `useSearchParams()`를 쓰면 Suspense 경계가 필요해지고 그 아래 트리가 통째로 클라이언트
 * 렌더로 내려간다(`AGENTS.md §8`). 쿼리 하나 때문에 서버 렌더된 내비를 버릴 이유가 없다.
 * effect에서 `setState` 하는 방식은 렌더를 한 번 더 돌리므로 `useSyncExternalStore`를 쓴다.
 * 구독은 없다 — 경로가 바뀌면 `usePathname`이 어차피 리렌더를 일으키고 그때 다시 읽는다.
 */
export function useLoginHref(): string {
  const pathname = usePathname() ?? "/";
  const search = useSyncExternalStore(
    NO_SUBSCRIBE,
    () => window.location.search,
    () => "",
  );
  return loginHref(pathname, search);
}
