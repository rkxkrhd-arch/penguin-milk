"use client";

import { keepPreviousData, useQuery, type UseQueryResult } from "@tanstack/react-query";
import { useState } from "react";
import {
  newsApi,
  type CountryCode,
  type CountryTopics,
  type NewsCoverage,
  type NewsDayStatus,
  type NewsGlobe,
  type NewsHeadlines,
  type NewsOverlaps,
  type TopicReport,
  type TrendingKeywords,
} from "@/api/news";
import { qk } from "./queryKeys";

/**
 * 뉴스 페이지(005 · 009 US2)의 데이터 계층 — 화면은 `api.get`을 직접 부르지 않고 이 훅들을 지난다
 * (AGENTS.md §4). 쿼리 키는 전부 `qk`에서 가져오며 인라인 배열을 쓰지 않는다.
 *
 * **훅을 나누는 것이 의도다.** 하나로 묶으면 레포트 조회 실패가 지구본까지 죽인다 —
 * 001 FR-029는 *"실패한 영역만"*을 요구한다. 나뉘어 있으면 죽는 것도 하나뿐이고,
 * 지구본은 툴팁 건수만 `—`가 된 채 계속 돌아간다.
 *
 * `staleTime`을 올리지 않는다 — `makeQueryClient`의 기본이 "항상 신선"이고,
 * 하루 한 번 바뀌는 데이터라도 그 기본을 화면 쪽에서 되돌릴 이유가 없다.
 * 배치가 도는 순간 새로고침 없이 오늘 것이 들어오는 편이 낫다.
 *
 * ### 날짜는 한 함수를 지난다 (009 S25 · `plan-serving.md §S7`)
 *
 * 지구본·토픽·헤드라인·겹침 넷이 같은 `date=`를 받는다(계약 `AsOfDate`). 넷이 각자 URL을 조립하면
 * 하나가 날짜를 빠뜨려도 컴파일은 되고, 화면은 **지구본은 3월 12일인데 헤드라인은 오늘**을 그린다.
 * 그래서 `newsQuery()`가 쿼리 문자열을 만들고 **요청 URL과 쿼리 키가 그 문자열 하나를 나눠 쓴다** —
 * 006 검색의 `searchParams()`가 이미 쓰는 형태다.
 */

/**
 * 경로 파라미터와 날짜를 쿼리 문자열로. <b>요청 URL과 캐시 키가 이 함수 하나를 공유한다.</b>
 *
 * <p><b>`date`가 `null`이면 싣지 않는다.</b> `date=`를 빈 값으로 보내면 서버가 400을 내고, 오늘
 * 날짜를 채워 보내면 자정을 넘긴 탭이 어제를 "오늘"로 계속 붙든다. 없음은 <b>파라미터가 없는
 * 것</b>으로만 표현한다 — 그래야 아무것도 조작하지 않은 요청이 1차와 글자 하나까지 같다(FR-009).
 *
 * <p>`date`가 맨 뒤에 붙는다. 앞의 파라미터가 무엇이든 `…&date=` 꼴이라 로그에서 날짜를 찾기 쉽다.
 */
export function newsQuery(params: Record<string, string>, date: string | null): string {
  const query = new URLSearchParams(params);
  if (date !== null) query.set("date", date);
  return query.toString();
}

/**
 * 날짜를 받는 네 훅이 돌려주는 모양. `UseQueryResult`를 그대로 내보내지 않는 이유는 아래
 * `useKeepPrepared`가 `data`를 바꿔 끼우기 때문이다 — 유니언 타입을 스프레드하면 `data`의 타입이
 * 상태마다 갈려 소비처가 매번 좁혀야 한다.
 *
 * @property data 화면에 그릴 것. 미생성 날짜에서는 <b>직전에 보던 준비된 응답</b>이다(FR-013)
 * @property dayStatus <b>지금 고른 날짜</b>의 준비 여부. `data`와 다른 날짜를 말할 수 있다 —
 *   그것이 이 필드가 따로 있는 이유다
 * @property isPlaceholderData 다른 날짜의 값을 임시로 보이는 중인가. 새 날짜의 답이 도착한 순간을
 *   재는 데 쓴다(SC-004)
 */
export type DatedQuery<T> = {
  data: T | undefined;
  dayStatus: NewsDayStatus | undefined;
  isPending: boolean;
  isError: boolean;
  isPlaceholderData: boolean;
  error: Error | null;
  refetch: UseQueryResult<T>["refetch"];
};

type Dated = { dayStatus: NewsDayStatus };

/**
 * 미생성 날짜의 답이 와도 <b>직전에 보던 날짜를 지우지 않는다</b>(009 FR-013 · 수용 시나리오 3).
 *
 * <p>`placeholderData: keepPreviousData`만으로는 모자라다. 그것은 <b>답이 오기 전까지</b>만 이전 값을
 * 보이고, 미생성 날짜도 200으로 답이 <b>온다</b>(계약 `AsOfDate` — 404가 아니다). 답이 오는 순간
 * 다섯 나라가 0건인 지구본으로 바뀌어 화면이 통째로 비고, 그 위에 안내 한 줄만 남는다. 스펙이
 * 막으려는 것이 정확히 그 화면이다.
 *
 * <p>그래서 <b>마지막으로 준비돼 있던 응답</b>을 따로 들고, 지금 응답이 미생성이면 그것을 대신
 * 내놓는다. 준비된 것이 한 번도 없었으면(주소로 미생성 날짜에 바로 들어온 경우) 지금 응답을 그대로
 * 준다 — 다섯 나라 목록은 그 안에도 있어서 화면이 완전히 비지는 않는다.
 *
 * <p><b>`scope`가 바뀌면 든 것을 버린다.</b> 국가별 토픽은 나라마다 다른 답이라, 독일의 준비된
 * 카드를 들고 있다가 미국의 미생성 답에 그것을 내놓으면 미국 패널에 독일 뉴스가 선다.
 *
 * <p>렌더 중에 자기 상태를 고치는 것은 React가 "이전 렌더의 값에서 파생"하라고 정한 형태다
 * (`useRef`를 렌더 중에 쓰는 것이 금지이고, 이펙트에서 `setState`하면 렌더가 한 번 더 돈다 —
 * AGENTS.md §8). 조건이 붙어 있어 갱신은 새 답이 온 렌더에서 한 번뿐이다.
 */
function useKeepPrepared<T extends Dated>(
  result: UseQueryResult<T>,
  scope: string,
): DatedQuery<T> {
  const [kept, setKept] = useState<{ scope: string; data: T } | null>(null);
  const current = result.data;
  const keptHere = kept !== null && kept.scope === scope ? kept.data : undefined;
  /*
   * `dayStatus`가 없으면 준비된 것으로 본다. 계약은 필수 필드지만 이 필드는 009가 더한 것이라,
   * 프론트만 먼저 배포된 순간의 서버(1차 응답)나 그 모양으로 남아 있는 테스트 픽스처가 화면을
   * 통째로 죽이면 안 된다 — 그 응답은 "오늘"이고 오늘은 준비된 날이다.
   */
  const prepared = current !== undefined && current.dayStatus?.prepared !== false;

  if (current !== undefined && prepared && current !== keptHere) {
    setKept({ scope, data: current });
  }

  const shown = current !== undefined && !prepared && keptHere !== undefined ? keptHere : current;

  return {
    data: shown,
    dayStatus: current?.dayStatus,
    isPending: result.isPending,
    isError: result.isError,
    isPlaceholderData: result.isPlaceholderData,
    error: result.error,
    refetch: result.refetch,
  };
}

/**
 * 지구본 5개국 + 그 날 토픽 건수 (FR-003·004 · 009 FR-011). 비로그인도 열린다(FR-018).
 *
 * <p>`date`가 `null`이면 오늘이고 요청에 `date`가 실리지 않는다(FR-009). 날짜를 바꾸는 동안은
 * 직전 날짜의 값을 그대로 보인다(`keepPreviousData`) — 지구본이 매번 비었다가 채워지면 나라 다섯
 * 개의 건수가 0으로 깜빡인다.
 */
export function useNewsGlobe(date: string | null = null): DatedQuery<NewsGlobe> {
  const query = newsQuery({}, date);
  const result = useQuery<NewsGlobe>({
    queryKey: qk.newsGlobe(query),
    queryFn: () => newsApi.globe(query),
    placeholderData: keepPreviousData,
  });
  return useKeepPrepared(result, "globe");
}

/**
 * 선택한 국가의 그 날 토픽 (FR-008·009 · 009 FR-011).
 *
 * **국가가 키에 들어간다**(T006) — 상수 키를 쓰면 5개국이 캐시 한 칸을 공유해서,
 * 독일을 열어 둔 채 미국을 누르면 미국 응답이 오기 전까지 독일 카드가 그대로 보인다.
 *
 * <p><b>이전 값을 보이는 것은 같은 나라의 다른 날짜일 때만이다.</b> `keepPreviousData`를 그대로
 * 걸면 위의 함정이 다른 문으로 돌아온다 — 미국을 누른 순간 독일 카드가 "임시 값"으로 선다.
 * 그래서 직전 쿼리의 키에서 나라를 읽어 같은 나라일 때만 넘겨받는다. 나라가 바뀌면 스켈레톤이다.
 *
 * `country`가 `null`이면 조회하지 않는다 — 국가를 고르기 전에는 부를 대상이 없다.
 */
export function useCountryTopics(
  country: CountryCode | null,
  date: string | null = null,
): DatedQuery<CountryTopics> {
  const query = newsQuery(country === null ? {} : { country }, date);
  const result = useQuery<CountryTopics>({
    queryKey: qk.newsTopics(query),
    queryFn: () => newsApi.countryTopics(query),
    enabled: country !== null,
    placeholderData: (previous, previousQuery) => {
      if (previousQuery === undefined) return undefined;
      const previousCountry = new URLSearchParams(String(previousQuery.queryKey[2])).get("country");
      return previousCountry === country ? previous : undefined;
    },
  });
  return useKeepPrepared(result, country ?? "");
}

/** 토픽 레포트 (FR-012~016). `topicId`가 없으면 조회하지 않는다. 날짜와 무관하다 — 토픽이 곧 그 날이다. */
export function useTopicReport(topicId: number | null) {
  return useQuery<TopicReport>({
    queryKey: qk.topic(topicId ?? 0),
    queryFn: () => newsApi.report(topicId as number),
    enabled: topicId !== null,
  });
}

/**
 * 그 날의 헤드라인 (FR-037) — 기사가 가장 많이 붙은 토픽 상위 N건.
 *
 * <p><b>`useCountryTopics`로 만들 수 없다.</b> 그쪽은 `country`가 필수이고 응답에 기사 수가
 * 없다. 5개국을 따로 불러 합쳐도 <b>정렬 기준 자체가 어느 응답에도 없어서</b> 순위를 매길 수
 * 없다 — 그래서 경로가 따로 있다.
 *
 * <p>비로그인도 열린다(FR-018). 0건이면 빈 배열이고 화면이 카드를 숨긴다.
 */
export function useNewsHeadlines(limit = 3, date: string | null = null): DatedQuery<NewsHeadlines> {
  const query = newsQuery({ limit: String(limit) }, date);
  const result = useQuery<NewsHeadlines>({
    queryKey: qk.newsHeadlines(query),
    queryFn: () => newsApi.headlines(query),
    placeholderData: keepPreviousData,
  });
  return useKeepPrepared(result, "headlines");
}

/**
 * 그 날의 겹침 (FR-024).
 *
 * **업종 통계는 여기 없다** — `useNewsGlobe()`가 이미 `industries[]`를 실어 온다.
 * 따로 조회하면 같은 날 카드의 건수와 툴팁의 건수가 어긋난다(SC-007과 같은 이유).
 */
export function useNewsOverlaps(date: string | null = null): DatedQuery<NewsOverlaps> {
  const query = newsQuery({}, date);
  const result = useQuery<NewsOverlaps>({
    queryKey: qk.newsOverlaps(query),
    queryFn: () => newsApi.overlaps(query),
    placeholderData: keepPreviousData,
  });
  return useKeepPrepared(result, "overlaps");
}

/**
 * 최근 7일 급증 키워드 (FR-025). 데이터·쿼리는 006 소유이고 005는 화면만 갖는다.
 *
 * <p><b>날짜를 받지 않는다.</b> "최근 7일"은 오늘 기준의 창이고 계약에도 `date`가 없다 — 과거
 * 날짜를 보는 동안에도 이 카드는 오늘의 키워드다. 카드 머리의 `최근 7일`이 그것을 말한다.
 */
export function useTrendingKeywords(limit = 5) {
  return useQuery<TrendingKeywords>({
    queryKey: qk.trendingKeywords(limit),
    queryFn: () => newsApi.trending(limit),
  });
}

/**
 * 열람 가능한 날짜 (009 FR-008·FR-014). 날짜 선택기가 **이것 하나만** 읽어 어느 날이 열리는지를
 * 안다 — 화면이 창 셋의 경계를 상수로 들지 않는다. 그 값은 백필이 실제로 채운 만큼이고, 채우는
 * 중인 창은 매일 늘어난다.
 */
export function useNewsCoverage() {
  return useQuery<NewsCoverage>({
    queryKey: qk.newsCoverage,
    queryFn: () => newsApi.coverage(),
  });
}
