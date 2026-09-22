import { api } from "./client";
import type { components, paths } from "./schema";

/**
 * 002 소유 경로 5개의 타입 바인딩 (T009 · `specs/002-stock-page/contracts/README.md §1`).
 *
 * **여기는 HTTP 계층이다** — 화면은 이 함수를 직접 부르지 않고 `@/lib/stocks`의 훅을 지난다
 * (AGENTS.md §4·§10). 훅을 따로 둔 이유는 쿼리 키(`qk`)와 무효화 단위를 한곳에 모으기 위해서다.
 *
 * ⚠️ **`/api/fx/usdkrw`·`/api/quotes/{id}`를 여기에 넣지 않는다**(헌법 III).
 * 환율은 `CompanyDetail.fx`·`priceKrw`로 받고, 프론트에서 따로 환산이 필요하면
 * `@/lib/fx`의 `useFx()` 하나만 쓴다. 두 갈래가 생기면 같은 종목의 원화가 화면마다 어긋난다.
 *
 * ⚠️ **시세도 마찬가지로 여기 없다.** 실시간 현재가는 `@/lib/quotes`가 소유하고 화면은
 * `useQuote()` 하나만 지난다(2026-09-13, `contracts/README.md §2026-09-13`). 이 모듈의
 * `detail()`이 들고 온 `quote`도 그 스토어를 지나므로, 현재가의 출처는 여전히 하나다.
 *
 * ⚠️ `/api/companies/{id}/order-panel`도 없다 — **003 소유**다. 002는 영역만 확보하고
 * 호출하지 않는다(FR-025).
 */

/*
 * 응답 타입은 전부 `paths[...]`에서 뽑는다. 손으로 쓴 인터페이스를 두면 계약이 바뀌어도
 * 조용히 통과하고, 화면에서 undefined로 터진다 — `gen:api` 직후 여기서 깨지는 것이 맞다.
 */
export type Screener =
  paths["/api/companies"]["get"]["responses"]["200"]["content"]["application/json"];
export type CompanyDetail =
  paths["/api/companies/{companyId}"]["get"]["responses"]["200"]["content"]["application/json"];
export type Chart =
  paths["/api/companies/{companyId}/chart"]["get"]["responses"]["200"]["content"]["application/json"];
export type CompanyTopics =
  paths["/api/companies/{companyId}/topics"]["get"]["responses"]["200"]["content"]["application/json"];
export type CompanyMetrics =
  paths["/api/companies/{companyId}/metrics"]["get"]["responses"]["200"]["content"]["application/json"];

/** `2W | 1M | 3M | 6M | 1Y` — 차트와 토픽이 **같은 파라미터를 공유한다**(백엔드 `ChartRangeParam`). */
export type ChartRange = components["parameters"]["ChartRange"];
export type ScreenerQuery = NonNullable<paths["/api/companies"]["get"]["parameters"]["query"]>;

/*
 * `CompanyCard`·`Bar`·`TopicRow`·`Metric` 같은 하위 스키마는 **쓰는 컴포넌트가 생길 때**
 * 그때 재수출한다(T044·T045·T054…). 미리 늘어놓으면 무엇이 실제로 필요한지 모른 채
 * 추측한 별칭이 남고, 어긋난 추측은 고쳐지지 않고 복사된다.
 * 응답 타입에서 `data.items[number]`로 좁히면 대개 별칭이 필요하지도 않다.
 */

/*
 * 기본값은 **계약의 `default:`를 그대로 옮긴 것**이다(`openapi.yaml` ChartRange).
 * 화면이 제 나름의 기본값을 만들면 서버가 무엇을 줄지와 화면이 무엇을 강조할지가 갈린다.
 * 탭의 기본 선택(시장 `국내`·정렬 `많이 오른 순`)은 계약이 아니라 화면 규칙이라
 * 여기 두지 않는다 — T044 소관.
 */
export const DEFAULT_RANGE: ChartRange = "3M";

/** undefined인 값은 아예 붙이지 않는다 — `?industry=undefined`가 서버에 가면 400이다. */
function queryString(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) search.set(key, String(value));
  }
  const encoded = search.toString();
  return encoded ? `?${encoded}` : "";
}

export const stocksApi = {
  /** 스크리너 — 업종 × 시장 × 정렬 (FR-001~007). 필터를 생략하면 전체를 받는다. */
  screener: (query: ScreenerQuery = {}) => api.get<Screener>(`/api/companies${queryString(query)}`),

  /** 상세 헤더 — 현재가·등락률·52주·기준환율 (FR-008·012·013). */
  detail: (companyId: number) => api.get<CompanyDetail>(`/api/companies/${companyId}`),

  /** 일봉 + MA20/60 + 거래량 20일 평균·급증 (FR-009~011). 파생 값은 서버가 계산해 준다. */
  chart: (companyId: number, range: ChartRange = DEFAULT_RANGE) =>
    api.get<Chart>(`/api/companies/${companyId}/chart${queryString({ range })}`),

  /** 관련 토픽 — **관련 뉴스·겹침 캡션의 단일 원천**이다(FR-015~017). 둘을 따로 조회하지 않는다. */
  topics: (companyId: number, range: ChartRange = DEFAULT_RANGE) =>
    api.get<CompanyTopics>(`/api/companies/${companyId}/topics${queryString({ range })}`),

  /** 참고 지표 7종 + 업종 평균 + 툴팁 3줄 (FR-019~023). 항상 7개가 온다. */
  metrics: (companyId: number) => api.get<CompanyMetrics>(`/api/companies/${companyId}/metrics`),
};
