"use client";

import { useQuery } from "@tanstack/react-query";
import {
  newsApi,
  type CountryCode,
  type CountryTopics,
  type NewsGlobe,
  type NewsHeadlines,
  type NewsOverlaps,
  type TopicReport,
  type TrendingKeywords,
} from "@/api/news";
import { qk } from "./queryKeys";

/**
 * 뉴스 페이지(005)의 데이터 계층 — 화면은 `api.get`을 직접 부르지 않고 이 훅들을 지난다
 * (AGENTS.md §4). 쿼리 키는 전부 `qk`에서 가져오며 인라인 배열을 쓰지 않는다.
 *
 * **훅을 셋으로 나누는 것이 의도다.** 하나로 묶으면 레포트 조회 실패가 지구본까지 죽인다 —
 * 001 FR-029는 *"실패한 영역만"*을 요구한다. 셋이면 죽는 것도 하나뿐이고,
 * 지구본은 툴팁 건수만 `—`가 된 채 계속 돌아간다.
 *
 * `staleTime`을 올리지 않는다 — `makeQueryClient`의 기본이 "항상 신선"이고,
 * 하루 한 번 바뀌는 데이터라도 그 기본을 화면 쪽에서 되돌릴 이유가 없다.
 * 배치가 도는 순간 새로고침 없이 오늘 것이 들어오는 편이 낫다.
 */

/** 지구본 5개국 + 오늘 토픽 건수 (FR-003·004). 비로그인도 열린다(FR-018). */
export function useNewsGlobe() {
  return useQuery<NewsGlobe>({
    queryKey: qk.newsGlobe,
    queryFn: () => newsApi.globe(),
  });
}

/**
 * 선택한 국가의 오늘 토픽 (FR-008·009).
 *
 * **국가가 키에 들어간다**(T006) — 상수 키를 쓰면 5개국이 캐시 한 칸을 공유해서,
 * 독일을 열어 둔 채 미국을 누르면 미국 응답이 오기 전까지 독일 카드가 그대로 보인다.
 *
 * `country`가 `null`이면 조회하지 않는다 — 국가를 고르기 전에는 부를 대상이 없다.
 */
export function useCountryTopics(country: CountryCode | null) {
  return useQuery<CountryTopics>({
    queryKey: qk.newsTopics(country ?? ""),
    queryFn: () => newsApi.countryTopics(country as CountryCode),
    enabled: country !== null,
  });
}

/** 토픽 레포트 (FR-012~016). `topicId`가 없으면 조회하지 않는다. */
export function useTopicReport(topicId: number | null) {
  return useQuery<TopicReport>({
    queryKey: qk.topic(topicId ?? 0),
    queryFn: () => newsApi.report(topicId as number),
    enabled: topicId !== null,
  });
}

/**
 * 오늘의 헤드라인 (FR-037) — 기사가 가장 많이 붙은 토픽 상위 N건.
 *
 * <p><b>`useCountryTopics`로 만들 수 없다.</b> 그쪽은 `country`가 필수이고 응답에 기사 수가
 * 없다. 5개국을 따로 불러 합쳐도 <b>정렬 기준 자체가 어느 응답에도 없어서</b> 순위를 매길 수
 * 없다 — 그래서 경로가 따로 있다.
 *
 * <p>비로그인도 열린다(FR-018). 0건이면 빈 배열이고 화면이 카드를 숨긴다.
 */
export function useNewsHeadlines(limit = 3) {
  return useQuery<NewsHeadlines>({
    queryKey: qk.newsHeadlines(limit),
    queryFn: () => newsApi.headlines(limit),
  });
}

/**
 * 오늘의 겹침 (FR-024).
 *
 * **업종 통계는 여기 없다** — `useNewsGlobe()`가 이미 `industries[]`를 실어 온다.
 * 따로 조회하면 같은 날 카드의 건수와 툴팁의 건수가 어긋난다(SC-007과 같은 이유).
 */
export function useNewsOverlaps() {
  return useQuery<NewsOverlaps>({
    queryKey: qk.newsOverlaps,
    queryFn: () => newsApi.overlaps(),
  });
}

/** 최근 7일 급증 키워드 (FR-025). 데이터·쿼리는 006 소유이고 005는 화면만 갖는다. */
export function useTrendingKeywords(limit = 5) {
  return useQuery<TrendingKeywords>({
    queryKey: qk.trendingKeywords(limit),
    queryFn: () => newsApi.trending(limit),
  });
}
