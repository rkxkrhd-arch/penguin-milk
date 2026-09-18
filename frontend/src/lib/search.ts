"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { paths } from "@/api/schema";
import { qk } from "./queryKeys";

export type SearchResult =
  paths["/api/search"]["get"]["responses"]["200"]["content"]["application/json"];
export type SearchItem = SearchResult["items"][number];
export type KeywordChip = SearchResult["matchedKeywords"][number];

type SearchQuery = paths["/api/search"]["get"]["parameters"]["query"];

/** 계약 `period` enum — 화면이 기간 문자열을 지어내지 못하게 계약에서 가져온다. */
export type SearchPeriod = NonNullable<SearchQuery["period"]>;
export type SearchCountry = NonNullable<SearchQuery["country"]>;
export type SearchIndustry = NonNullable<SearchQuery["industry"]>;

/** 계약 `minLength: 2` · 006 FR-001. 이 길이 미만이면 서버를 부르지 않는다. */
export const MIN_QUERY_LENGTH = 2;

/** 계약 `maxLength: 50`. 서버도 400으로 막지만 입력에서 먼저 잘라 준다. */
export const MAX_QUERY_LENGTH = 50;

/**
 * 기간 칩 4개 — 계약 `period` enum과 1:1. 배열 순서가 화면 순서다(넓은 것부터).
 *
 * <p>라벨을 화면에 흩어 놓지 않는 이유: 기간이 하나 늘면 칩과 서버 검증이 함께 늘어야 한다.
 * 값의 주인은 계약이고 `SearchPeriod`가 그것을 타입으로 강제한다 — 계약에 없는 값을 여기
 * 적으면 타입이 먼저 깨진다.
 */
export const PERIODS: readonly { value: SearchPeriod; label: string }[] = [
  { value: "all", label: "전체" },
  { value: "3m", label: "3개월" },
  { value: "1m", label: "1개월" },
  { value: "1w", label: "1주" },
] as const;

/**
 * 필터 상태 — 006 FR-005·FR-007·FR-014.
 *
 * <p><b>`null`이 "전체"다.</b> 빈 문자열을 쓰지 않는다 — `country=`가 쿼리에 실려 나가면 서버가
 * 계약 enum에 없는 값으로 400을 낸다. 없음은 <b>파라미터를 안 보내는 것</b>으로만 표현한다.
 *
 * @property companyId 002 종목 상세에서 진입한 스코프(FR-014). 진입 시에만 걸리고 해제할 수 있다
 * @property date 추이 막대 클릭이 채운다(FR-007 — 그래프 자체는 US3 `S15P21E103-126`).
 *   <b>`period`보다 우선</b>이라 서버가 기간을 무시한다. 그래서 화면도 둘을 함께 강조하지 않는다
 */
export type SearchFilterState = {
  period: SearchPeriod;
  country: SearchCountry | null;
  industry: SearchIndustry | null;
  companyId: number | null;
  date: string | null;
  /**
   * 과거 모의투자 세션에서 들어올 때 그 주차의 종료일(FR-017 · 009 FR-053).
   *
   * <p><b>나머지 넷과 성질이 다르다.</b> 사용자가 고르는 필터가 아니라 그 시점 이후를 막는
   * 장치라서 화면에 칩이 없고, `전체 해제`에도 지워지지 않는다({@link clearedFilters}).
   */
  asOf: string | null;
};

/** 기본 전체(FR-005). */
export const NO_FILTERS: SearchFilterState = {
  period: "all",
  country: null,
  industry: null,
  companyId: null,
  date: null,
  asOf: null,
};

/**
 * 필터를 전부 해제한다. <b>기준 시점만 남는다.</b>
 *
 * <p>`NO_FILTERS`를 그대로 넣으면 세션 안에서 `전체 해제`를 누른 순간 기준 시점이 사라져
 * <b>2020년 세션을 보던 사람 앞에 2026년 기사가 뜬다.</b> 이 기능이 막으려던 바로 그 장면이
 * 해제 버튼 하나로 뚫린다.
 *
 * <p>세션 밖에서는 `asOf`가 `null`이라 `NO_FILTERS`와 같은 것을 돌려준다.
 */
export function clearedFilters(filters: SearchFilterState): SearchFilterState {
  return { ...NO_FILTERS, asOf: filters.asOf };
}

/**
 * 필터가 하나라도 걸려 있는가.
 *
 * <p>0건일 때 <b>무엇을 안내할지</b>가 여기서 갈린다. 필터가 걸려 있으면 "필터를 해제해
 * 보세요"이고, 없으면 다른 키워드 제안이다(FR-009). 필터 때문에 0건인데 다른 키워드를
 * 제안하면, 걷어내면 결과가 있는데 엉뚱한 곳을 가리키는 안내가 된다.
 *
 * <p><b>기준 시점은 세지 않는다.</b> 이 함수가 답하는 물음은 "해제할 것이 있는가"인데
 * `asOf`는 해제 대상이 아니다({@link clearedFilters}). 세면 세션 안에서 `1개월` 창이 사건 창
 * 밖으로 나가 0건이 됐을 때 <b>풀 수 없는 것을 풀라고 안내하게 된다.</b>
 *
 * <p>서버 쪽 `SearchFilters.any()`는 반대로 기준 시점을 센다. 그쪽이 답하는 물음은 "급증
 * 키워드를 제안해도 되는가"이고, 2020년을 보는 사람에게 2026년 키워드를 권할 수는 없다.
 */
export function hasFilters(filters: SearchFilterState): boolean {
  return (
    filters.period !== "all" ||
    filters.country !== null ||
    filters.industry !== null ||
    filters.companyId !== null ||
    filters.date !== null
  );
}

/**
 * 검색어와 필터를 쿼리 문자열로. <b>요청 URL과 캐시 키가 이 함수 하나를 공유한다.</b>
 *
 * <p>둘을 따로 만들면 갈린다 — 키에 필터가 빠지면 필터를 바꿔도 <b>같은 캐시</b>를 보여
 * 화면이 그대로이고, URL에 빠지면 서버가 필터를 못 받는다. 한 함수에서 나오면 그럴 수 없다.
 *
 * <p>`page`는 여기 없다. 페이지가 키에 들어가면 `useInfiniteQuery`가 페이지마다 다른 쿼리로
 * 갈라져 누적이 깨진다 — 페이지는 그 훅의 `pageParam`이 맡는다.
 */
export function searchParams(q: string, filters: SearchFilterState): string {
  const params = new URLSearchParams({ q });
  if (filters.period !== "all") params.set("period", filters.period);
  if (filters.country) params.set("country", filters.country);
  if (filters.industry) params.set("industry", filters.industry);
  if (filters.companyId !== null) params.set("companyId", String(filters.companyId));
  if (filters.date) params.set("date", filters.date);
  if (filters.asOf) params.set("asOf", filters.asOf);
  return params.toString();
}

/**
 * `?asOf=` 진입값을 기준 시점으로 바꾼다(FR-017).
 *
 * <p><b>`companyIdOrNull`과 반대로 판정한다.</b> 그쪽은 값이 이상하면 스코프 없이 열었다 —
 * 스코프는 덤이고 없으면 전체에서 찾으면 되기 때문이다. 기준 시점은 덤이 아니라 <b>그
 * 시점 이후를 막는 장치</b>라서, 조용히 버리면 세션에서 들어온 사람에게 현재 기사가 뜬다.
 * 그래서 값이 이상하면 <b>그대로 서버에 넘겨 400을 받는다</b> — 요란하게 실패하는 쪽이 낫다.
 *
 * <p>그러므로 이 함수가 하는 일은 판정이 아니라 <b>빈 값 정리</b>뿐이다. `?asOf=`처럼 값이
 * 없는 경우만 없는 것으로 친다.
 */
export function asOfOrNull(raw: string | null): string | null {
  const value = raw?.trim() ?? "";
  return value === "" ? null : value;
}

/**
 * `?companyId=` 진입값을 스코프로 바꾼다(FR-014).
 *
 * <p>숫자가 아니면 <b>스코프 없이 연다.</b> 그대로 서버에 넘기면 400이 되어 <b>검색 자체가</b>
 * 실패하는데, 링크 하나가 잘못됐다고 결과 목록을 잃는 것은 나쁜 거래다 — 스코프는 덤이고
 * 없으면 전체에서 찾으면 된다.
 *
 * <p>`Number()`로 판정하지 않는다: `Number("")`는 0이고 `Number(" 1 ")`은 1이며
 * `Number("1e3")`은 1000이다. 그 셋이 조용히 통과하면 <b>엉뚱한 종목</b>의 스코프가 걸린다.
 *
 * <p>정수 표기 검사만으로는 부족하다. `"9".repeat(22)`는 `/^\d+$/`를 통과하지만 `Number()`가
 * `1e+22`가 되고, `String()`이 <b>지수 표기</b>를 내보내 `companyId=1e%2B22`로 실려 나간다.
 * 서버의 `Long` 바인딩이 깨져 <b>검색 전체가 400</b>이 된다 — 이 함수가 막겠다고 한 결과가
 * 바로 그것이다. 그래서 안전 정수 범위까지 본다(코드리뷰 2026-09-02).
 *
 * <p>라우트 파일이 아니라 여기 있는 이유: Next의 `page.tsx`는 정해진 것만 export할 수 있어
 * 헬퍼를 내보내면 빌드가 깨진다. 검색 쿼리를 만드는 다른 함수들과 같은 자리이기도 하다.
 */
export function companyIdOrNull(raw: string | null): number | null {
  if (raw === null || !/^\d+$/.test(raw)) {
    return null;
  }
  const id = Number(raw);
  return Number.isSafeInteger(id) ? id : null;
}

/**
 * 키워드 검색(006) — 001 계약 `GET /api/search`.
 *
 * <p>한 번의 호출이 결과·매칭 칩·공출현 칩·추이·제안·종목 바로가기를 <b>전부</b> 가져온다.
 * 화면 조각마다 따로 부르지 않는 것이 계약의 의도다 — 그래야 `N건`과 목록과 그래프가 같은
 * 순간의 값을 보인다.
 *
 * <p><b>`useInfiniteQuery`인 이유</b>: 계약이 20건 단위 페이지네이션(FR-010)이고 `hasMore`를
 * 준다. 페이지를 상태로 직접 들고 결과를 누적하면 검색어가 바뀔 때 초기화를 손으로 해야 하고
 * 그걸 빼먹으면 이전 검색 결과가 뒤에 남는다. 쿼리 키가 검색어와 <b>필터</b>를 함께 담으므로
 * 어느 쪽이 바뀌어도 페이지가 <b>자동으로</b> 처음부터다 — 필터를 좁혔는데 3페이지에 머물러
 * 빈 목록이 나오는 일이 없다.
 *
 * <p>2자 미만이면 `enabled: false`로 아예 부르지 않는다. 서버도 400으로 막지만, 입력 중 매
 * 글자마다 400을 받으면 콘솔이 에러로 뒤덮이고 실제 문제가 묻힌다.
 */
export function useSearch(q: string, filters: SearchFilterState = NO_FILTERS) {
  const trimmed = q.trim();
  const enabled = trimmed.length >= MIN_QUERY_LENGTH && trimmed.length <= MAX_QUERY_LENGTH;
  const query = searchParams(trimmed, filters);

  const infinite = useInfiniteQuery({
    queryKey: qk.search(query),
    queryFn: ({ pageParam }) => api.get<SearchResult>(`/api/search?${query}&page=${pageParam}`),
    initialPageParam: 0,
    getNextPageParam: (last: SearchResult) => (last.hasMore ? last.page + 1 : undefined),
    enabled,
  });

  const pages = infinite.data?.pages ?? [];
  const first = pages[0];

  return {
    /**
     * 첫 페이지의 메타(칩·건수·추이·바로가기)에 <b>누적된 행</b>을 얹은 것.
     * 칩과 건수는 페이지마다 같으므로 첫 페이지 것을 쓴다 — 매 페이지가 같은 값을 다시 보내는
     * 계약이라, 뒤 페이지 값으로 덮으면 같은 값을 덮는 헛일이 된다.
     */
    result: first ? { ...first, items: pages.flatMap((page) => page.items) } : undefined,
    error: infinite.error,
    // enabled=false면 TanStack은 isLoading이 아니라 isPending을 세운다. 호출조차 없는 상태를
    // "불러오는 중"으로 보고하면 화면이 영원히 스켈레톤에 머문다(001 Header가 겪은 것과 같다).
    isLoading: enabled && infinite.isLoading,
    canSearch: enabled,
    hasMore: infinite.hasNextPage,
    isLoadingMore: infinite.isFetchingNextPage,
    loadMore: infinite.fetchNextPage,
    refetch: infinite.refetch,
  };
}
