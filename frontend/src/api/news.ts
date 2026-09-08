import { api } from "./client";
import type { paths } from "./schema";

/**
 * 005 소유 경로 3개의 타입 바인딩 (T012 · `specs/005-news-globe/contracts/README.md §1`).
 *
 * **여기는 HTTP 계층이다** — 화면은 이 함수를 직접 부르지 않고 `@/lib/news`의 훅을 지난다
 * (AGENTS.md §4). `api/stocks.ts`와 같은 형태다.
 *
 * ⚠️ **`/api/fx/usdkrw`를 여기에 넣지 않는다** — 005는 환율을 쓰지 않는다(헌법 III).
 * 뉴스 화면에 원화 금액이 없기 때문이다. 필요해지면 `@/lib/fx`의 `useFx()` 하나만 쓴다.
 *
 * ⚠️ **`/api/search`도 없다 — 006 소유다.** US4가 만드는 것은 검색 화면이 아니라
 * 그리로 가는 **진입 아이콘**뿐이다(FR-019).
 */

/*
 * 응답 타입은 전부 `paths[...]`에서 뽑는다. 손으로 쓴 인터페이스를 두면 계약이 바뀌어도
 * 조용히 통과하고 화면에서 undefined로 터진다 — `gen:api` 직후 여기서 깨지는 것이 맞다.
 */
export type NewsGlobe =
  paths["/api/news/globe"]["get"]["responses"]["200"]["content"]["application/json"];
export type CountryTopics =
  paths["/api/news/topics"]["get"]["responses"]["200"]["content"]["application/json"];
export type TopicReport =
  paths["/api/topics/{topicId}"]["get"]["responses"]["200"]["content"]["application/json"];
export type NewsOverlaps =
  paths["/api/news/overlaps"]["get"]["responses"]["200"]["content"]["application/json"];
/** 오늘의 헤드라인 — 기사 수 상위 토픽. **국가를 넘나든다**(FR-037). */
export type NewsHeadlines =
  paths["/api/news/headlines"]["get"]["responses"]["200"]["content"]["application/json"];
export type TrendingKeywords =
  paths["/api/keywords/trending"]["get"]["responses"]["200"]["content"]["application/json"];

/** `kr | us | cn | jp | de` — 계약의 `CountryCode`. 화면이 문자열을 지어내지 못하게 한다. */
export type CountryCode = NonNullable<
  paths["/api/news/topics"]["get"]["parameters"]["query"]
>["country"];

/**
 * 지구본이 그리는 5개국의 **표시 순서**. 계약은 `minItems/maxItems: 5`만 보장하고
 * 순서는 정하지 않으므로, 폴백 목록(T031)이 매 응답마다 뒤바뀌지 않도록 여기서 고정한다.
 * 기준 통화가 KRW이므로 국내가 먼저다.
 */
export const COUNTRY_ORDER: readonly CountryCode[] = ["kr", "us", "cn", "jp", "de"] as const;

export const newsApi = {
  /** 지구본 — 5개국 × (국가 정보 + 오늘 토픽 건수). **항상 5행**이 온다(FR-003·004). */
  globe: () => api.get<NewsGlobe>("/api/news/globe"),

  /** 한 국가의 오늘 토픽 — 업종당 1건, 최대 6장(FR-008·009). */
  countryTopics: (country: CountryCode) =>
    api.get<CountryTopics>(`/api/news/topics?country=${encodeURIComponent(country)}`),

  /** 토픽 레포트 — 배지·요약·기사 그룹·키워드·영향 종목(FR-012~016). */
  report: (topicId: number) => api.get<TopicReport>(`/api/topics/${topicId}`),

  /**
   * 오늘의 헤드라인 — 기사가 가장 많이 붙은 토픽(FR-037).
   *
   * ⚠️ **`countryTopics`와 헷갈리지 않는다.** 저쪽은 한 국가의 업종당 1건이고 이쪽은
   * 국가·업종을 좁히지 않은 그 날의 상위 N건이다. 답하는 질문이 달라 경로도 다르다.
   */
  headlines: (limit = 3) => api.get<NewsHeadlines>(`/api/news/headlines?limit=${limit}`),

  /** 오늘의 겹침 — 뉴스와 거래량이 같이 튄 종목(FR-024). 없으면 빈 배열. */
  overlaps: () => api.get<NewsOverlaps>("/api/news/overlaps"),

  /**
   * 최근 7일 급증 키워드(FR-025).
   * ⚠️ **경로는 006 소유다** — 005는 화면만 갖는다. 여기 둔 것은 뉴스 첫 화면이 유일한
   * 소비자이기 때문이고, 006이 검색 화면에서 쓰기 시작하면 `api/search.ts`로 옮긴다.
   */
  trending: (limit = 5) => api.get<TrendingKeywords>(`/api/keywords/trending?limit=${limit}`),
};
