"use client";

import type { ReactNode } from "react";
import { ApiError } from "@/api/client";
import { RetryCard } from "./RetryCard";
import { EmptyState } from "@/components/ui/EmptyState";

/**
 * 영역별 상태 3종 — 스켈레톤 / 오류 / 빈 상태 (T011 · 002 FR-028).
 *
 * <p><b>`components/stock/`에서 여기로 올렸다</b>(2026-09-04). 002가 만들었지만 지금은
 * 004 랭킹·포트폴리오, 005 뉴스·브리핑 패널, 006 검색까지 <b>열 곳</b>이 쓴다 — 화면 하나가
 * 아니라 전역이 공유하는 것은 `components/shell/`이다(`AGENTS.md §10`).
 *
 * **한 영역이 실패해도 나머지는 산다**(001 FR-029). 상세 화면은 헤더·차트·뉴스·지표가
 * 각각 조회하므로(`@/lib/stocks`), 실패를 화면 전체로 올리면 지표 하나 때문에 차트가 사라진다.
 *
 * ⚠️ **오류 문구를 002가 다시 쓰지 않는다.** 001 `shell/RetryCard`를 감싸기만 한다 —
 * `일시적으로 불러올 수 없습니다 · 다시 시도`는 `RETRY_MESSAGE` 상수 하나가 소유하며,
 * 화면마다 다른 말이 나오면 사용자는 다른 고장으로 읽는다(FR-029 · AGENTS.md §3).
 *
 * ### 왜 `error`·`hasData`를 통째로 받는가
 *
 * 처음에는 `isError: boolean` 하나만 받았는데 두 가지가 조용히 깨졌다.
 *
 * ① **이미 화면에 있는 값을 지웠다.** TanStack Query는 성공한 뒤 재조회가 실패하면
 *    `data`를 남긴 채 `status`를 `error`로 올린다. `makeQueryClient`가 `staleTime: 0` +
 *    `refetchOnWindowFocus`라 **탭을 나갔다 오는 것만으로 재조회가 돈다** — 그때 한 번
 *    끊기면 잘 보이던 48종목이 통째로 오류 카드로 바뀐다. 값이 있으면 지키는 게 맞다.
 *
 * ② **다시 눌러도 안 되는 버튼을 줬다.** `/api/companies/{id}`는 404를 선언하고
 *    (`retryable: false`) `queryClient`는 그래서 자동 재시도를 하지 않는데, 화면만 재시도
 *    버튼을 내밀었다. `api/client.ts`가 *"`retryable`이면 호출자가 RetryCard로 다시 시도"*로
 *    정해 놨으므로 그 판단을 하려면 `error` 객체가 필요하다.
 */
export function AreaState({
  isPending,
  error,
  hasData = false,
  empty,
  onRetry,
  skeleton,
  children,
}: {
  isPending: boolean;
  /** `useQuery`의 `error`를 그대로 넘긴다. `retryable` 판단에 쓴다. */
  error?: Error | null;
  /** 이미 화면에 그릴 값이 있는가 (`data !== undefined`). 있으면 배경 재조회 실패로 지우지 않는다. */
  hasData?: boolean;
  /**
   * 빈 상태. **문구와 조건을 한 덩어리로 받는다** — 따로 두면 조건만 주고 문구를 빼먹어
   * 빈 `<p>`가 그려진다. 문구는 스펙(`screens.md §7`)이 영역마다 정해 놓은 것을 쓴다.
   */
  empty?: { when: boolean; message: string };
  onRetry?: () => void;
  /** 그 영역의 모양을 닮은 스켈레톤. 생략하면 자리만 비워 둔다. */
  skeleton?: ReactNode;
  children: ReactNode;
}) {
  // 값이 없는 실패만 영역을 대체한다. 값이 있는 실패는 낡은 값을 지키고 조용히 넘긴다(①).
  if (error && !hasData) {
    // NETWORK처럼 ApiError가 아닌 것은 재시도 가능으로 본다 — client.ts가 그렇게 만든다.
    const retryable = error instanceof ApiError ? error.retryable : true;
    return <RetryCard onRetry={retryable ? onRetry : undefined} />;
  }

  if (isPending) return <>{skeleton ?? null}</>;

  if (empty?.when) {
    return <EmptyState message={empty.message} />;
  }

  return <>{children}</>;
}

/*
 * `Skeleton`을 여기서 재수출하지 않는다 — 이 모듈이 `"use client"`라서 재수출만 해도
 * 서버 컴포넌트가 클라이언트 참조를 잡는다. 쓰는 쪽이 `@/components/ui/Skeleton`에서
 * 직접 가져온다.
 */
