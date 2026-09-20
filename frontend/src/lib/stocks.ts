"use client";

import { useQuery } from "@tanstack/react-query";
import {
  DEFAULT_RANGE,
  stocksApi,
  type ChartRange,
  type Chart,
  type CompanyDetail,
  type CompanyMetrics,
  type CompanyTopics,
  type Screener,
  type ScreenerQuery,
} from "@/api/stocks";
import { ingestQuote } from "./quotes/quoteStore";
import { qk } from "./queryKeys";

/**
 * 주식 페이지(002)의 데이터 계층 — 화면은 `api.get`을 직접 부르지 않고 이 훅들을 지난다
 * (AGENTS.md §4). 쿼리 키는 전부 `qk`에서 가져오며 인라인 배열을 쓰지 않는다.
 *
 * **영역별로 훅이 따로인 것이 의도다.** FR-028이 *"어떤 조회가 실패하면 그 영역만
 * 다시 시도"*를 요구하므로, 상세 화면을 한 번의 조회로 묶으면 지표 하나가 죽을 때
 * 차트까지 사라진다. 훅이 넷이면 죽는 것도 하나뿐이다.
 *
 * `staleTime`을 올리지 않는다 — `makeQueryClient`의 기본이 "항상 신선"이고,
 * 시세가 섞인 화면에서 그 기본을 화면 쪽에서 되돌리면 낡은 현재가가 보인다.
 * 환율처럼 서버가 캐시하는 값만 예외이고 그건 `useFx()`가 이미 처리한다.
 */

/**
 * 스크리너 (FR-001~007). 필터가 키에 들어가 탭 전환이 각각 캐시된다.
 * 필터가 없으면 `undefined`를 넘겨 `["companies"]`로 떨어뜨린다 — `{}`를 그대로 주면
 * 같은 요청이 `["companies",{}]`와 `["companies"]` 두 항목으로 갈린다.
 */
export function useScreener(query: ScreenerQuery = {}) {
  const filters = Object.keys(query).length > 0 ? query : undefined;
  return useQuery<Screener>({
    queryKey: qk.companies(filters),
    queryFn: () => stocksApi.screener(query),
  });
}

/**
 * 상세 헤더 (FR-008·012·013).
 * 키는 `qk.companyDetail`이다 — `qk.company(id)`는 **하위 6개의 이름공간**이라
 * 거기에 응답을 담으면 체결 후 무효화·낙관적 갱신이 상세 캐시를 덮어쓴다.
 */
export function useCompanyDetail(companyId: number | null) {
  return useQuery<CompanyDetail>({
    /*
     * **고른 종목이 없으면 돌지 않는다.** 종목 목록(`ScreenerRail`)이 "보고 있는 종목의
     * 업종"을 알려고 이 훅을 부르는데, 목록만 보고 있을 때는 그 종목이 없다. `enabled`가
     * 없으면 `/api/companies/0`이 나가 404가 된다.
     *
     * 꺼져 있는 쿼리도 키는 있어야 하므로 `0`을 쓴다 — 그 키로는 아무것도 저장되지 않는다.
     */
    enabled: companyId !== null,
    queryKey: qk.companyDetail(companyId ?? 0),
    /*
     * 응답이 들고 온 현재가를 시세 스토어에도 넣는다 — **REST 응답도 폴링·소켓과 같은 병합
     * 규칙을 지나게 하려는 것이다**(`lib/quotes/merge.ts`). 이 호출이 늦게 도착해서 이미
     * 반영된 더 최신 값을 덮어쓰는 일이 여기서 막힌다.
     *
     * `useEffect`로 응답을 감시하지 않는다(AGENTS.md §0) — 값이 도착하는 자리가 여기다.
     */
    queryFn: async () => {
      const detail = await stocksApi.detail(companyId as number);
      /*
       * 계약은 `quote`를 필수로 두었지만 없는 경우를 막아 둔다. 여기서 터지면 `queryFn`이
       * 통째로 실패해 **헤더가 오류 카드로 바뀐다** — 시세 하나 때문에 종목명·52주·업종까지
       * 사라지는 것은 FR-028이 말한 "영역별 실패"와 정반대다.
       */
      if (detail.quote) ingestQuote(detail.quote);
      return detail;
    },
  });
}

/** 차트 (FR-009~011). MA·거래량 평균·급증 판정은 서버가 이미 계산해 보낸다. */
export function useCompanyChart(companyId: number, range: ChartRange = DEFAULT_RANGE) {
  return useQuery<Chart>({
    queryKey: qk.companyChart(companyId, range),
    queryFn: () => stocksApi.chart(companyId, range),
  });
}

/**
 * 관련 토픽 (FR-014~017). **핀·관련 뉴스·겹침 캡션이 이 하나를 나눠 쓴다** —
 * 셋을 따로 조회하면 같은 화면에서 핀과 뉴스 목록이 다른 집합이 될 수 있다.
 */
export function useCompanyTopics(companyId: number, range: ChartRange = DEFAULT_RANGE) {
  return useQuery<CompanyTopics>({
    queryKey: qk.companyTopics(companyId, range),
    queryFn: () => stocksApi.topics(companyId, range),
  });
}

/** 참고 지표 7종 (FR-019~023). 항상 7개가 오고, 무엇을 감출지는 화면이 정한다(FR-023a). */
export function useCompanyMetrics(companyId: number) {
  return useQuery<CompanyMetrics>({
    queryKey: qk.companyMetrics(companyId),
    queryFn: () => stocksApi.metrics(companyId),
  });
}
