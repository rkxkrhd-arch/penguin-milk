"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { paths } from "@/api/schema";
import { qk } from "./queryKeys";

export type SearchResult =
  paths["/api/search"]["get"]["responses"]["200"]["content"]["application/json"];
export type SearchItem = SearchResult["items"][number];
export type KeywordChip = SearchResult["matchedKeywords"][number];

/** 계약 `minLength: 2` · 006 FR-001. 이 길이 미만이면 서버를 부르지 않는다. */
export const MIN_QUERY_LENGTH = 2;

/** 계약 `maxLength: 50`. 서버도 400으로 막지만 입력에서 먼저 잘라 준다. */
export const MAX_QUERY_LENGTH = 50;

/**
 * 키워드 검색(006 US1) — 001 계약 `GET /api/search`.
 *
 * <p>한 번의 호출이 결과·매칭 칩·공출현 칩·추이·제안·종목 바로가기를 <b>전부</b> 가져온다.
 * 화면 조각마다 따로 부르지 않는 것이 계약의 의도다 — 그래야 `N건`과 목록과 그래프가 같은
 * 순간의 값을 보인다.
 *
 * <p><b>`useInfiniteQuery`인 이유</b>: 계약이 20건 단위 페이지네이션(FR-010)이고 `hasMore`를
 * 준다. 페이지를 상태로 직접 들고 결과를 누적하면 검색어가 바뀔 때 초기화를 손으로 해야 하고
 * 그걸 빼먹으면 이전 검색 결과가 뒤에 남는다. 쿼리 키가 검색어를 포함하므로 여기서는
 * 검색어가 바뀌면 페이지가 <b>자동으로</b> 처음부터다.
 *
 * <p>2자 미만이면 `enabled: false`로 아예 부르지 않는다. 서버도 400으로 막지만, 입력 중 매
 * 글자마다 400을 받으면 콘솔이 에러로 뒤덮이고 실제 문제가 묻힌다.
 */
export function useSearch(q: string) {
  const trimmed = q.trim();
  const enabled = trimmed.length >= MIN_QUERY_LENGTH && trimmed.length <= MAX_QUERY_LENGTH;

  const query = useInfiniteQuery({
    // US2(필터)가 붙으면 키에 필터를 더한다 — 지금 키에 없으면 필터를 바꿔도 같은 캐시를 본다
    queryKey: qk.search(trimmed),
    queryFn: ({ pageParam }) =>
      api.get<SearchResult>(`/api/search?q=${encodeURIComponent(trimmed)}&page=${pageParam}`),
    initialPageParam: 0,
    getNextPageParam: (last: SearchResult) => (last.hasMore ? last.page + 1 : undefined),
    enabled,
  });

  const pages = query.data?.pages ?? [];
  const first = pages[0];

  return {
    /**
     * 첫 페이지의 메타(칩·건수·추이·바로가기)에 <b>누적된 행</b>을 얹은 것.
     * 칩과 건수는 페이지마다 같으므로 첫 페이지 것을 쓴다 — 매 페이지가 같은 값을 다시 보내는
     * 계약이라, 뒤 페이지 값으로 덮으면 같은 값을 덮는 헛일이 된다.
     */
    result: first ? { ...first, items: pages.flatMap((page) => page.items) } : undefined,
    error: query.error,
    // enabled=false면 TanStack은 isLoading이 아니라 isPending을 세운다. 호출조차 없는 상태를
    // "불러오는 중"으로 보고하면 화면이 영원히 스켈레톤에 머문다(001 Header가 겪은 것과 같다).
    isLoading: enabled && query.isLoading,
    canSearch: enabled,
    hasMore: query.hasNextPage,
    isLoadingMore: query.isFetchingNextPage,
    loadMore: query.fetchNextPage,
    refetch: query.refetch,
  };
}
