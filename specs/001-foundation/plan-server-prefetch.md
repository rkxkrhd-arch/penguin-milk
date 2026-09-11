# 서버 프리페치 + HydrationBoundary (001 데이터 계층)

공개 데이터를 서버에서 미리 조회해 첫 HTML에 실어 보내고, 브라우저에서는 그 데이터를 그대로
이어받아 쓰도록 바꾸는 작업입니다.

**`spec.md`를 고치지 않습니다.** 이 문서가 다루는 것은 같은 요구사항을 만족시키는 방법이
바뀌는 일이고, 요구사항 자체는 그대로입니다. `SC-009`(자산·기준환율 1초 이내 표시)가 이미
있으므로 측정 기준도 새로 만들지 않고 그 형태를 따릅니다.

| 항목 | 내용 |
| --- | --- |
| 대상 | `/news` · `/stocks` · `/stocks/[companyId]` · `/topics/[topicId]` |
| 건드리는 계층 | `api/client.ts` · `lib/queryClient.ts` · `lib/queries/*`(신규) · 라우트 4개 |
| 건드리지 않는 계층 | 백엔드 · 계약(`openapi.yaml`) · nginx 설정 · 컴포넌트의 표현 코드 · `spec.md` |
| 관련 규칙 | `frontend/AGENTS.md` §4(데이터) · §8(SSR/CSR 경계) · §9(테스트) |
| 관련 조항 | 001 `FR-029`(실패한 영역만 죽는다) · 001 `SC-009`(표시 예산) |
| Jira | `S15P21E103-226` |
| 커밋 범위 | `perf(001)`. 데이터 계층(`api/client.ts` · `queryClient` · `queryKeys`)과 전역 셸이 001 소유입니다 |

왜 새 스펙 번호를 만들지 않았는지 적어 둡니다. Jira에서 `spec-009`부터 `spec-014`까지가 2차
기능에 이미 배정되어 있고(`S15P21E103-60`~`-65`), 이번 변경은 새 기능이 아니라 001이 소유한
데이터 계층의 구현 방식을 바꾸는 일입니다. 그래서 001 아래에 계획 문서 하나로 둡니다.

---

## 1. 지금 상태

프론트엔드 소스 파일 가운데 107개가 `"use client"`로 시작하고, 라우트 12개 중에서 서버
컴포넌트로 남아 있는 것은 `/`(랜딩)과 `/stocks/[companyId]`의 껍데기뿐입니다.

**그런데 문제는 서버 렌더링이 없다는 점이 아닙니다.** `"use client"` 컴포넌트도 첫 요청에서는
서버가 HTML로 그려 보냅니다. 실제 문제는 **그 HTML 안에 데이터가 없다**는 것입니다. 지금은
다음 순서로 일이 벌어집니다.

```
요청 → 서버가 스켈레톤 HTML을 보냄 → JS 번들 내려받기 → 파싱·하이드레이션
     → 그제서야 useQuery가 /api/... 를 부름 → 응답 도착 → 데이터가 그려짐
```

`/news` 화면을 예로 들면 지구본·헤드라인·겹침·급증 키워드 네 건의 조회가 전부 하이드레이션이
끝난 뒤에 시작됩니다. 네트워크가 느릴수록 번들 내려받기 시간이 통째로 조회 시작 시각에
더해지므로, 사용자가 스켈레톤만 보는 구간이 길어집니다.

`makeQueryClient()`의 `staleTime`이 0이고 `refetchOnWindowFocus`가 켜져 있다는 점도 함께
기억해 두어야 합니다. 이 설정은 돈이 걸린 화면을 위한 것이고, 이번 작업의 설계에 직접
영향을 줍니다(§4.5).

### 서버에서 불러도 안전한지 먼저 확인했습니다

`SecurityConfig.PERMIT_ALL_GET`에 `/api/companies/**` · `/api/news/**` · `/api/topics/**` ·
`/api/keywords/**`가 들어 있습니다. 그리고 해당 컨트롤러들(`CompanyController` ·
`CompanyDetailController` · `ChartController` · `CompanyTopicController` · `MetricController` ·
`NewsGlobeController` · `NewsHeadlineController` · `NewsOverlapController` ·
`TopicReportController` · `TrendingKeywordController`)은 **`@AuthenticationPrincipal`을 하나도
받지 않습니다.** 따라서 응답이 세션에 따라 달라지지 않으며, 서버에서 받아 온 값을 HTML에
실어도 다른 사용자의 정보가 섞이지 않습니다.

반대로 `/api/auth/me` · `/api/wallet` · `/api/ranking`은 쿠키를 보고 응답을 만들기 때문에
이번 범위에서 제외합니다(§3).

---

## 2. 목표

1. 대상 라우트 네 곳에서 **첫 HTML에 데이터가 들어 있게** 만듭니다.
2. 그 결과로 LCP와 "빈 스켈레톤 시간"을 줄입니다. 목표치는 §6.2의 게이트에 적어 두었습니다.
3. 쿼리 키와 조회 함수가 서버와 브라우저에서 **같은 값**이도록 구조로 보장합니다. 둘이
   어긋나면 서버가 받아 온 데이터를 브라우저가 못 알아보고 똑같은 요청을 한 번 더 보냅니다.
4. 서버 조회가 실패하더라도 화면은 지금과 똑같이 동작해야 합니다.

### 하지 않는 일

- 백엔드 응답에 캐시 헤더를 붙이거나 ISR로 페이지를 캐시하지 않습니다. 종목 화면에는 시세가
  섞여 있어서, 캐시를 붙이는 판단은 별도 작업으로 다루어야 합니다.
- 세션에 딸린 데이터(인증 상태·지갑·랭킹)는 서버에서 조회하지 않습니다.
- 컴포넌트의 배치나 문구를 바꾸지 않습니다. 이번 작업에서 화면의 겉모습이 달라지는 부분은
  "스켈레톤이 보이던 시간이 줄어드는 것" 하나뿐이어야 합니다.

---

## 3. 서버에서 미리 가져올 대상

| 라우트 | 쿼리 키 | 경로 | 비고 |
| --- | --- | --- | --- |
| `/news` | `qk.newsGlobe` | `/api/news/globe` | 5개국 + 오늘 토픽 건수 |
| `/news` | `qk.newsHeadlines(3)` | `/api/news/headlines?limit=3` | 훅의 기본 인자와 같은 값 |
| `/news` | `qk.newsOverlaps` | `/api/news/overlaps` | |
| `/news` | `qk.trendingKeywords(5)` | `/api/keywords/trending?limit=5` | 훅의 기본 인자와 같은 값 |
| `/stocks` | `qk.companies({industry, sort})` | `/api/companies?industry=…&sort=…` | 주소에서 읽어 정규화한 값 |
| `/stocks/[id]` | `qk.companyDetail(id)` | `/api/companies/{id}` | |
| `/stocks/[id]` | `qk.companyChart(id, "3M")` | `/api/companies/{id}/chart?range=3M` | 응답 크기를 §6.2에서 측정합니다 |
| `/stocks/[id]` | `qk.companyTopics(id, "3M")` | `/api/companies/{id}/topics?range=3M` | |
| `/stocks/[id]` | `qk.companyMetrics(id)` | `/api/companies/{id}/metrics` | |
| `/topics/[id]` | `qk.topic(id)` | `/api/topics/{id}` | |

**제외한 것과 그 이유는 다음과 같습니다.**

- `qk.newsTopics(country)`: 사용자가 나라를 고른 뒤에 부르는 값입니다. 미리 5개국을 전부
  받아 오면 대부분 버려집니다.
- `qk.auth` · `qk.wallet` · `qk.ranking()`: 쿠키를 봐야 응답이 정해집니다. 쿠키를 서버로
  넘기는 순간 HTML이 사용자마다 달라지므로, 별도 설계가 필요합니다.
- `qk.companyOrderPanel(id)`: 003 소유이고 로그인이 필요합니다.
- `qk.fx`: 공개 경로이고 `useFx()`가 이미 `staleTime` 60초를 쓰고 있어서 중복 조회가 생기지
  않습니다. 다만 종목 상세의 원화 금액은 `CompanyDetail.fx`로 이미 오므로 이번에는 넣지
  않고, §6.2 측정에서 얻는 것이 있으면 그때 추가합니다.

---

## 4. 설계

### 4.1 쿼리 키와 조회 함수를 한 곳에서 만듭니다

서버의 `prefetchQuery`와 브라우저의 `useQuery`가 **다른 곳에서 키를 만들면 반드시 언젠가
어긋납니다.** 키가 한 글자라도 다르면 서버가 받아 온 데이터를 브라우저가 못 찾고, 화면은
지금과 똑같이 스켈레톤을 보여 준 뒤 같은 요청을 다시 보냅니다. 그런데 **이 실패는 화면이
깨지지 않기 때문에 눈으로는 알 수 없습니다.** 그래서 구조로 막습니다.

TanStack Query v5의 `queryOptions()` 헬퍼로 키와 함수를 한 덩어리로 묶고, 양쪽이 그 하나를
가져다 씁니다.

```ts
// src/lib/queries/news.ts  ("use client"를 붙이지 않습니다)
import { queryOptions } from "@tanstack/react-query";
import { newsApi } from "@/api/news";
import { qk } from "@/lib/queryKeys";

export function newsGlobeQuery() {
  return queryOptions({
    queryKey: qk.newsGlobe,
    queryFn: () => newsApi.globe(),
    staleTime: DAILY_BATCH_STALE_MS,   // §4.5
  });
}
```

```ts
// src/lib/news.ts  (지금처럼 "use client")
export function useNewsGlobe() {
  return useQuery(newsGlobeQuery());
}
```

```tsx
// src/app/news/page.tsx  (서버 컴포넌트)
await queryClient.prefetchQuery(newsGlobeQuery());
```

**`src/lib/queries/*.ts`에는 `"use client"`를 붙이지 않습니다.** 붙이면 서버 컴포넌트가 이
모듈을 가져올 때 실제 함수가 아니라 클라이언트 참조를 받게 되어 `prefetchQuery`가 동작하지
않습니다. `src/api/news.ts`와 `src/api/stocks.ts`에는 원래 이 지시문이 없으므로 그대로
가져다 쓸 수 있습니다.

만들 파일은 `src/lib/queries/news.ts`와 `src/lib/queries/stocks.ts` 두 개입니다.

### 4.2 서버에서 API를 부르는 방법

`api/client.ts`의 `apiFetch`는 `fetch("/api/...")`처럼 상대 경로를 씁니다. Node에서는 상대
경로를 해석할 기준이 없어서 그대로 두면 서버에서 오류가 납니다. 그래서 **서버에서 돌 때만
절대 오리진을 앞에 붙입니다.**

```ts
/** 브라우저에서는 빈 문자열이라 지금과 똑같이 상대 경로로 나갑니다. */
function originForRuntime(): string {
  if (typeof window !== "undefined") return "";
  return (
    process.env.INTERNAL_API_ORIGIN ??
    process.env.BACKEND_ORIGIN ??
    "http://localhost:18080"
  );
}
```

오리진을 무엇으로 둘지는 실행 환경마다 다릅니다.

| 환경 | 값 | 이유 |
| --- | --- | --- |
| `pnpm dev` | `http://localhost:18080` (기본값) | `next.config.ts`의 rewrite가 보는 곳과 같습니다 |
| compose `core` | `INTERNAL_API_ORIGIN: http://nginx` | **backend-blue를 직접 가리키면 안 됩니다.** blue-green 전환은 nginx의 upstream 파일을 바꾸는 방식이므로, nginx를 지나야 활성 색상을 따라갑니다 |

`docker-compose.yml`의 `frontend` 서비스 `environment`에 `INTERNAL_API_ORIGIN: http://nginx`를
추가합니다. nginx가 `frontend`에 `depends_on`을 걸고 있지만, frontend의 헬스체크가 보는 `/`는
랜딩이라 프리페치를 하지 않으므로 기동 순서 문제는 생기지 않습니다.

**서버 쪽 호출에는 두 가지를 더 붙입니다.**

1. **타임아웃.** `AbortSignal.timeout(1500)`을 겁니다. 백엔드가 느려질 때 SSR이 같이 매달리면,
   빨라지려고 한 작업이 오히려 화면을 늦춥니다.
2. **쿠키를 보내지 않습니다.** Node의 fetch에는 쿠키 저장소가 없어서 `credentials: "include"`가
   아무 일도 하지 않습니다. 이것은 우연히 안전한 상태이므로, **테스트로 고정합니다**(§6.1-5).
   누군가 나중에 `headers`에 `Cookie`를 넣으면 한 사용자의 응답이 담긴 HTML이 만들어집니다.

### 4.3 QueryClient를 서버와 브라우저에서 나눕니다

지금 `app/providers.tsx`는 `useState(makeQueryClient)`로 클라이언트를 만듭니다. TanStack의
Next.js 권장 구성으로 바꿉니다.

```ts
// src/lib/queryClient.ts
export function makeQueryClient(options?: { server?: boolean }) { … }

let browserQueryClient: QueryClient | undefined;

export function getQueryClient(): QueryClient {
  // 서버에서는 요청마다 새로 만듭니다. 공유하면 다른 사용자의 응답이 캐시에 남습니다.
  if (typeof window === "undefined") return makeQueryClient({ server: true });
  browserQueryClient ??= makeQueryClient();
  return browserQueryClient;
}
```

`useState` 대신 `getQueryClient()`를 쓰는 이유는 이렇습니다. 첫 렌더에서 아래 트리가
서스펜드되고 그 위에 경계가 없으면 React가 초기 렌더를 버리는데, 이때 `useState`로 만든
클라이언트도 같이 버려집니다. `/stocks`는 `useSearchParams` 때문에 Suspense 경계를 쓰고
있으므로 이 구성이 안전합니다.

`server: true`일 때는 `retry: false`를 씁니다. 서버에서 두 번 더 두드리면 그만큼 TTFB가
늘어나고, 그 지연은 사용자가 흰 화면으로 견디는 시간입니다. 브라우저 쪽 재시도 정책
(`Error.retryable`을 따르는 기존 동작)은 그대로 둡니다.

서버에서 한 요청 안에 클라이언트를 하나만 쓰도록 `react`의 `cache()`로 감싸는 방법도 있지만,
이번 범위에서는 라우트 하나가 한 번만 만들므로 도입하지 않습니다. 레이아웃에서도 프리페치를
하게 되면 그때 넣습니다.

### 4.4 라우트를 서버 컴포넌트와 화면 컴포넌트로 나눕니다

지금 `"use client"`인 페이지 파일은 내용을 그대로 옆 파일로 옮기고, `page.tsx`는 프리페치와
`HydrationBoundary`만 담당하는 서버 컴포넌트가 됩니다.

```tsx
// src/app/news/page.tsx
export default async function NewsRoute() {
  const queryClient = getQueryClient();
  await Promise.all([
    queryClient.prefetchQuery(newsGlobeQuery()),
    queryClient.prefetchQuery(newsHeadlinesQuery(3)),
    queryClient.prefetchQuery(newsOverlapsQuery()),
    queryClient.prefetchQuery(trendingKeywordsQuery(5)),
  ]);

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <NewsScreen />
    </HydrationBoundary>
  );
}
```

`Promise.all`이라 네 요청이 동시에 나가고, SSR에 더해지는 시간은 합이 아니라 가장 느린
하나입니다.

파일 이동은 다음과 같습니다.

| 라우트 | 옮길 내용 | 새 파일 |
| --- | --- | --- |
| `/news` | 지금 `page.tsx` 전체 | `src/app/news/NewsScreen.tsx` |
| `/stocks` | `StocksPage`의 `<section>` 안쪽과 `Screener` | `src/app/stocks/ScreenerScreen.tsx` |
| `/topics/[topicId]` | 지금 `page.tsx` 전체 | `src/app/topics/[topicId]/TopicReportScreen.tsx` |
| `/stocks/[companyId]` | 옮길 것이 없습니다 | 이미 서버 컴포넌트입니다 |

`/stocks`는 조금 더 손이 갑니다. 화면이 업종과 정렬을 `useSearchParams()`로 읽는데, 서버는
`searchParams` prop으로 읽습니다. **두 경로가 같은 값으로 정규화되어야 키가 맞습니다.**
그래서 정규화 함수 하나를 만들어 양쪽이 그것을 부르게 합니다.

```ts
// src/lib/screener.ts  ("use client"를 붙이지 않습니다)
export function screenerParamsFrom(raw: { industry?: string; sort?: string }) {
  return {
    industry: industryOrNull(raw.industry ?? null) ?? DEFAULT_INDUSTRY,
    sort: sortOrNull(raw.sort ?? null) ?? DEFAULT_SORT,
  };
}
```

**여기에 먼저 걸리는 문제가 하나 있습니다.** `sortOrNull` · `SORTS` · `SORT_LABEL` ·
`DEFAULT_SORT` · `DEFAULT_INDUSTRY`와 `Sort` 타입이 지금 `components/stock/ScreenerFilters.tsx`에
들어 있는데, **이 파일은 `"use client"`입니다.** 서버 컴포넌트가 `"use client"` 모듈에서
값을 가져오면 실제 함수가 아니라 클라이언트 참조를 받게 되어, 서버에서 부르는 순간 오류가
납니다. 상수도 마찬가지입니다.

그래서 이 다섯 개와 `Sort` 타입을 **`src/lib/screener.ts`로 옮기고**, `ScreenerFilters.tsx`는
거기에서 가져다 쓰면서 지금처럼 다시 내보냅니다. 그러면 기존 호출부
(`app/stocks/page.tsx` · 테스트)는 import 경로를 바꾸지 않아도 됩니다.
`industryOrNull`은 `lib/industry.ts`에 있고 그 파일에는 `"use client"`가 없으므로 그대로
쓸 수 있습니다.

키가 객체(`qk.companies({ industry, sort })`)라는 점은 걱정하지 않아도 됩니다. TanStack이
키를 해시할 때 객체의 속성 이름을 정렬하므로, 서버와 브라우저에서 속성을 적은 순서가 달라도
같은 키로 취급됩니다.

`searchParams`를 `await`하면 라우트가 동적 렌더링으로 확정되고, 동적 렌더링에서는
`useSearchParams()`가 서버에서도 실제 값을 돌려줍니다. 따라서 Suspense fallback이 아니라
목록이 그려진 HTML이 나갑니다.

`/topics/[topicId]`의 404 처리는 지금 방식을 유지합니다. 서버 조회가 404로 실패하면 그
쿼리는 `dehydrate` 결과에 담기지 않고, 브라우저가 평소대로 다시 물어본 뒤 지금과 똑같은
`EmptyState`를 그립니다.

### 4.5 `staleTime`을 어디까지 올릴지 나눕니다

**이 항목은 `frontend/AGENTS.md` §4에 적힌 기본값에 손을 대는 부분이라 따로 적습니다.**

지금 기본값은 `staleTime: 0`입니다. 이 값이면 서버가 받아 온 데이터가 하이드레이션 직후
곧바로 낡은 것으로 판정되어 브라우저가 같은 요청을 한 번 더 보냅니다. 화면에는 데이터가
이미 그려져 있으므로 **스켈레톤이 다시 보이지는 않지만**, 요청 수는 줄지 않습니다.

그래서 데이터의 성격에 따라 둘로 나눕니다.

| 데이터 | `staleTime` | 판단 근거 |
| --- | --- | --- |
| 뉴스 지구본 · 헤드라인 · 겹침 · 급증 키워드 · 토픽 레포트 | **60초** | 하루 한 번 도는 배치의 산출물입니다. AGENTS.md가 0으로 둔 이유는 "돈이 걸린 화면"인데, 이 값들에는 금액이 없습니다 |
| 스크리너 · 종목 상세 · 차트 · 참고 지표 | **0 (그대로)** | 시세가 섞여 있습니다. 서버가 그린 값은 첫 화면을 채우는 용도이고, 브라우저가 곧바로 다시 확인하는 편이 맞습니다 |

요청 수로 보면 이렇습니다. 뉴스 화면은 4건이 0건으로 줄고, 종목 화면은 4건이 그대로 4건인데
**시작 시각이 하이드레이션 이후에서 SSR 시점으로 당겨집니다.** 종목 화면에서 얻는 것은 요청
감소가 아니라 첫 화면이 채워지는 시각입니다.

`AGENTS.md` §4의 "`staleTime`은 서버가 캐시하는 값만 훅에서 올린다"는 문장에 배치 산출물을
더하는 정정이 필요합니다. **규칙을 고치기 전에 알린다는 조항이 있으므로, 이 항목은 작업
착수 전에 오너 확인을 받습니다.**

### 4.6 실패해도 화면이 살아야 합니다

`prefetchQuery`는 `fetchQuery`와 달리 **오류를 던지지 않습니다.** 그리고 `dehydrate`의 기본
설정은 성공한 쿼리만 담습니다. 따라서 백엔드가 죽어 있으면 `dehydrate` 결과가 비어 있고,
브라우저는 지금과 똑같이 스켈레톤을 그린 뒤 자기가 조회합니다. 이것이 이번 설계에서 가장
중요한 안전 장치이며, §6.1-4에서 테스트로 고정합니다.

### 4.7 빌드할 때 백엔드를 부르지 않아야 합니다

`frontend/Dockerfile`은 백엔드가 없는 환경에서 `pnpm build`를 돌립니다. 그러므로 **빌드 중에
프리페치가 실행되면 안 됩니다.**

`searchParams`나 `params`를 `await`하는 `/stocks`·`/stocks/[id]`·`/topics/[id]`는 그 자체로
동적 렌더링이 됩니다. `/news`는 그런 신호가 없으므로 `export const dynamic = "force-dynamic"`을
명시합니다. Next 15의 `fetch` 기본값이 `no-store`라 어차피 정적 생성 대상에서 빠지지만,
**의도를 코드에 남겨 두는 편이 안전합니다.**

검증은 §6.2 "빌드 안전성"에서 백엔드를 내린 채 빌드해 보는 것으로 합니다.

### 4.8 로컬에서 프로덕션 빌드를 확인할 수 있게 합니다

`next.config.ts`의 rewrites는 `NODE_ENV === "production"`이면 빈 배열을 돌려줍니다. 그래서
로컬에서 `pnpm build && pnpm start`로 띄우면 브라우저의 `/api` 호출이 전부 404가 되고,
**개선 전후를 프로덕션 빌드로 측정할 수가 없습니다.**

조건에 한 가지를 더합니다.

```ts
async rewrites() {
  // BACKEND_ORIGIN을 명시한 실행에서는 프로덕션 빌드에서도 프록시를 켭니다.
  // 컨테이너에서는 이 값을 주지 않으므로 지금 동작 그대로입니다.
  if (process.env.NODE_ENV === "production" && !process.env.BACKEND_ORIGIN) return [];
  …
}
```

컨테이너의 런타임 스테이지는 `NODE_ENV`·`PORT`·`HOSTNAME`만 설정하므로 `BACKEND_ORIGIN`이
없고, 따라서 프로덕션 동작은 바뀌지 않습니다.

**이 한 줄은 Phase 0의 `T001`입니다.** 프리페치와 상관없어 보여서 Phase 1로 미루기 쉬운데,
그러면 **개선 전 측정을 할 수가 없습니다.** 재는 방법이 "전"과 "후"에서 달라지면 두 수치를
비교할 수 없으므로 측정보다 먼저 들어가야 합니다.

---

## 5. 작업 순서

### Phase 0 · 계측과 측정 환경을 먼저 만듭니다

**개선 전 수치를 재려면 계측이 개선보다 먼저 들어가야 합니다.** 개선과 함께 계측을 넣으면
비교할 "전" 값이 없습니다.

**측정 환경도 같은 이유로 여기에 있습니다.** §4.8의 rewrite 조건은 프리페치와 무관해 보이지만,
그것이 없으면 프로덕션 빌드를 로컬에 띄워도 `/api`가 404라서 **개선 전 측정 자체를 할 수가
없습니다.** 개선과 함께 넣으면 "전"과 "후"를 다른 방법으로 재게 됩니다.

- `T001` `next.config.ts`의 rewrites 조건을 좁힙니다(§4.8). `BACKEND_ORIGIN`을 명시한
  실행에서만 프로덕션 빌드에서도 프록시를 켭니다.
- `T002` `src/lib/perf.ts`에 `SCREEN_ENTRY`와 `markScreenReady(entry)`를 추가합니다. 기존
  `measureOnce`를 그대로 쓰며, `?perf=1`에서만 기록하는 동작도 같습니다.
- `T003` 화면 네 곳에서 데이터가 처음 그려질 때 부릅니다. 진입점은 `useEffect` 안이고,
  엔트리 이름은 `news:ready` · `screener:ready` · `detail:ready` · `topic:ready`입니다.
- `T004` **이 시점에서 개선 전 측정을 수행합니다**(§6.2). 결과를 이 문서의 §7 표에 적습니다.

### Phase 1 · 데이터 계층

- `T005` `api/client.ts`: 서버 오리진 해석, 서버 타임아웃 1500ms를 넣습니다.
- `T006` `lib/queryClient.ts`: `makeQueryClient({ server })`와 `getQueryClient()`를 만듭니다.
- `T007` `app/providers.tsx`: `useState(makeQueryClient)`를 `getQueryClient()`로 바꿉니다.
- `T008` `lib/queries/news.ts` · `lib/queries/stocks.ts`를 만듭니다.
- `T009` `lib/news.ts` · `lib/stocks.ts`의 훅들이 새 팩토리를 쓰도록 바꿉니다. 훅의 공개
  시그니처는 바꾸지 않으므로 호출부는 그대로입니다.
- `T010` `docker-compose.yml`의 `frontend` 서비스에 `INTERNAL_API_ORIGIN`을 넣습니다.

### Phase 2 · 라우트 전환

라우트마다 독립이므로 하나씩 넣고 각각 확인합니다. 문제가 생기면 그 라우트만 되돌립니다.

- `T011` `/news`
- `T012` `/topics/[topicId]`
- `T013` `/stocks`. 다음 두 단계로 나눕니다.
  - `T013a` `sortOrNull` · `SORTS` · `SORT_LABEL` · `DEFAULT_SORT` · `DEFAULT_INDUSTRY`와
    `Sort` 타입을 `ScreenerFilters.tsx`에서 `src/lib/screener.ts`로 옮기고, 기존 파일은
    그것을 다시 내보냅니다. **이 단계만으로 동작이 달라지면 안 되므로 여기서 한 번
    `pnpm test`를 돌립니다.**
  - `T013b` `screenerParamsFrom`을 만들고 라우트를 전환합니다.
- `T014` `/stocks/[companyId]`

### Phase 3 · 테스트

- `T015` 자동 테스트 8종을 작성합니다(§6.1).
- `T016` 페이지 파일이 옮겨 가면서 깨지는 기존 테스트 3개의 import를 고칩니다.
  - `src/components/news/__tests__/NewsPage.test.tsx` → `@/app/news/NewsScreen`
  - `src/app/stocks/__tests__/page.test.tsx` → `../ScreenerScreen`
  - `src/app/topics/[topicId]/__tests__/page.test.tsx` → `../TopicReportScreen`

### Phase 4 · 측정과 판정

- `T017` 개선 후 측정을 같은 절차로 수행합니다.
- `T018` §6.2의 게이트로 판정하고, 통과하지 못한 항목은 §8의 대응을 적용합니다.
- `T019` `AGENTS.md` §4·§8에 이번에 정해진 규칙을 반영합니다.

---

## 6. 테스트 계획

### 6.1 자동 테스트 (vitest)

`AGENTS.md` §9가 "렌더 결과가 아니라 실제로 일어난 일을 단언한다"고 정하고 있으므로, 이번
테스트도 대부분 **호출된 경로 목록**을 봅니다. 화면이 데이터를 그렸는지만 보면, 서버 프리페치가
동작하지 않고 브라우저가 조회해도 똑같이 통과합니다.

각 항목마다 **일부러 부숴 보고 그 테스트만 빨개지는지** 확인합니다.

| # | 파일 | 무엇을 단언하는가 | 일부러 부수는 방법 |
| --- | --- | --- | --- |
| 1 | `lib/queries/__tests__/parity.test.ts` | 팩토리의 `queryKey`가 `qk`의 값과 같고, 훅이 그 팩토리를 쓴다 | 팩토리에서 키를 인라인 배열로 바꿔 본다 |
| 2 | `lib/queries/__tests__/hydration.test.tsx` | `dehydrate` 결과로 하이드레이션한 뒤 렌더하면 `api.get`이 **한 번도 불리지 않는다**(`staleTime`을 올린 뉴스 4건) | `staleTime`을 0으로 되돌려 본다 |
| 3 | 같은 파일 | 하이드레이션된 화면의 첫 렌더에 스켈레톤(`role="status"`)이 없다 | `HydrationBoundary`를 걷어 본다 |
| 4 | 같은 파일 | 서버 조회가 실패해 dehydrate 결과가 비면, 화면이 스켈레톤을 그린 뒤 자기가 조회해서 데이터를 그린다 | `prefetchQuery`를 `fetchQuery`로 바꿔 본다(오류가 위로 던져진다) |
| 5 | `api/__tests__/client.test.ts` | 서버 경로에서 나가는 `fetch`의 헤더에 `Cookie`가 없다 | `headers`에 `Cookie`를 넣어 본다 |
| 6 | 같은 파일 | 오리진 우선순위가 `INTERNAL_API_ORIGIN` → `BACKEND_ORIGIN` → 기본값이고, 브라우저에서는 상대 경로 그대로다 | 우선순위를 뒤집어 본다 |
| 7 | 같은 파일 | 서버 경로의 `fetch` init에 `signal`이 실려 있다 | 타임아웃을 지워 본다 |
| 8 | `lib/__tests__/screener.test.ts` | `screenerParamsFrom`이 계약에 없는 값을 기본값으로 떨어뜨리고, 서버와 클라이언트가 같은 키를 만든다 | 서버 쪽만 정규화를 건너뛰게 해 본다 |

테스트 규칙 두 가지를 지킵니다. `QueryClient`는 테스트마다 새로 만들고,
`waitFor`에 개별 `timeout`을 붙이지 않습니다.

### 6.2 개선 전후 측정

#### 환경

프로덕션 빌드에서 잽니다. 개발 서버는 요청마다 컴파일이 끼어들어서 숫자가 흔들립니다.

```bash
# 백엔드는 이미 떠 있는 메인 체크아웃의 backend-blue(18080)를 그대로 씁니다.
# 새로 compose를 올리지 않습니다(3100·172.18 대역이 충돌합니다).
cd frontend
BACKEND_ORIGIN=http://localhost:18080 pnpm build
BACKEND_ORIGIN=http://localhost:18080 INTERNAL_API_ORIGIN=http://localhost:18080 \
  pnpm exec next start -p 3200
```

포트는 3200을 씁니다. 3000은 개발 서버, 3001은 grafana, 3100은 compose의 frontend 컨테이너가
쓰는 자리입니다.

브라우저 조건은 Chrome DevTools에서 **Fast 4G 스로틀 + CPU 4배 지연**으로 고정합니다. 캐시는
매 회 비웁니다(`Disable cache` 켜 둠). 개선 전후가 같은 조건이어야 하므로, 두 번의 측정
사이에 이 설정을 바꾸지 않습니다.

**측정 전에 데이터 상태를 확인합니다.** 오늘 배치가 돌았는지에 따라 뉴스 응답 크기가 달라지고,
그러면 전후 비교가 무의미해집니다. `/api/news/globe`의 `topicCount` 합이 두 측정에서 같아야
합니다.

#### 재는 항목

라우트마다 **5회 측정하고 중앙값**을 씁니다. 첫 회는 버립니다(연결 수립과 서버 워밍업이
섞입니다).

| # | 항목 | 재는 방법 |
| --- | --- | --- |
| 1 | TTFB | DevTools Network의 문서 요청 `Waiting for server response`. **비용 쪽 지표입니다** |
| 2 | FCP · LCP | `http://localhost:3200/news?perf=1`로 접속해 콘솔의 `[perf] FCP` · `[perf] LCP`를 읽습니다. `observePaint()`가 이미 찍고 있습니다 |
| 3 | 빈 스켈레톤 시간 | 콘솔의 `[perf] news:ready` 등. Phase 0에서 넣은 값입니다 |
| 4 | `/api/*` 요청 수와 시작 시각 | DevTools Network를 `/api`로 필터하고, 첫 요청의 `Start time`을 봅니다 |
| 5 | 첫 HTML에 데이터가 들어 있는가 | `curl -s 'http://localhost:3200/news' \| grep -c topicCount`. **0이면 이 작업이 동작하지 않은 것입니다** |
| 6 | HTML 전송 바이트 | `curl -s -H 'Accept-Encoding: gzip' 'http://localhost:3200/news' \| wc -c` |

#### 판정 게이트

| 항목 | 기준 | 못 넘기면 |
| --- | --- | --- |
| LCP 중앙값 | **300ms 이상 또는 20% 이상 감소** | 되돌립니다. 얻는 것 없이 복잡도만 늘어난 것입니다 |
| 빈 스켈레톤 시간 중앙값 | 감소 | 같습니다 |
| 첫 HTML에 데이터 존재 | 라우트 4곳 모두 참 | 키가 어긋난 것입니다. §6.1-1을 다시 봅니다 |
| TTFB 중앙값 증가 | **150ms 이하** | §8의 스트리밍 대응을 적용합니다 |
| HTML 전송 증가 | 라우트당 **60KB 이하**(gzip 후) | 가장 큰 응답을 프리페치에서 뺍니다. 차트가 후보입니다 |
| `/api` 요청 수 | 뉴스 4건 → 0건, 종목 4건 → 4건 | `staleTime` 적용이 빠진 것입니다 |
| `pnpm test` | 전건 통과 | |
| `pnpm lint` | 통과 | |
| 백엔드 없이 `pnpm build` | 성공 | §4.7을 다시 봅니다 |

#### 빌드 안전성

백엔드를 내린 상태에서 빌드가 통과해야 합니다. compose를 건드리지 않고 확인하는 방법은
존재하지 않는 오리진을 주는 것입니다.

```bash
INTERNAL_API_ORIGIN=http://127.0.0.1:59999 pnpm build
```

빌드 로그에 `/news`·`/stocks`·`/topics/[topicId]`·`/stocks/[companyId]`가 `ƒ (Dynamic)`으로
찍혀야 합니다. `○ (Static)`이면 빌드 중에 조회를 시도했다는 뜻입니다.

### 6.3 손으로 확인하는 목록

자동 테스트로 잡기 어려운 것들입니다. 라우트 네 곳 각각에서 확인합니다.

1. 새로고침했을 때 화면이 깜빡이지 않습니다. 서버가 그린 값과 브라우저가 그린 값이 다르면
   여기서 보입니다.
2. 콘솔에 하이드레이션 불일치 경고가 없습니다.
3. 뒤로 가기와 앞으로 가기가 지금처럼 동작합니다. 특히 `/stocks`에서 업종 칩을 여러 번 누른
   뒤에 확인합니다.
4. 비로그인 상태로 `/news`에 들어갔을 때 로그인 다이얼로그가 뜨지 않습니다. 서버가 보호
   경로를 부르지 않는다는 것을 화면으로도 확인하는 것입니다.
5. 로그인 상태에서 우측 개인 열의 금액이 정상입니다. 이 값은 서버에서 가져오지 않으므로
   지금과 같아야 합니다.
6. 백엔드를 내린 채로 접속하면 `RetryCard`가 그 자리에만 뜨고, 백엔드를 올린 뒤 다시 시도가
   동작합니다.
7. 없는 토픽(`/topics/999999`)에서 `이 토픽을 찾을 수 없습니다`가 그대로 나옵니다.
8. 다크 모드에서 달라지는 것이 없습니다.

---

## 7. 측정 결과 기록

측정을 마치면 이 표를 채웁니다. 비워 둔 채로 병합하지 않습니다.

| 라우트 | 지표 | 개선 전 | 개선 후 | 차이 |
| --- | --- | --- | --- | --- |
| `/news` | LCP | | | |
| `/news` | 빈 스켈레톤 시간 | | | |
| `/news` | TTFB | | | |
| `/news` | `/api` 요청 수 | | | |
| `/news` | HTML 바이트(gzip) | | | |
| `/stocks` | (같음) | | | |
| `/stocks/[id]` | (같음) | | | |
| `/topics/[id]` | (같음) | | | |

---

## 8. 위험과 대응

| 위험 | 왜 생기는가 | 대응 |
| --- | --- | --- |
| 키가 어긋나 프리페치가 버려진다 | 서버와 브라우저가 키를 각자 만든다 | §4.1의 팩토리 구조와 §6.1-1 테스트로 막습니다. **화면이 안 깨지므로 눈으로는 못 찾습니다** |
| TTFB가 늘어난다 | SSR이 백엔드 응답을 기다린다 | 게이트를 넘기면 프리페치를 `<Suspense>` 안으로 넣어 셸을 먼저 흘려보냅니다. 그래도 안 되면 그 라우트만 제외합니다 |
| HTML이 무거워진다 | 차트 데이터가 직렬화되어 실린다 | 3개월치 일봉의 크기를 §6.2-6에서 잽니다. 초과하면 차트만 브라우저 조회로 남깁니다 |
| 데이터가 있는 상태로 서버 렌더링되면서 새 코드 경로가 돈다 | 지금까지 서버에서는 스켈레톤만 그렸다 | `window`·`document` 사용처를 확인했고 전부 effect와 핸들러 안에 있습니다. §6.3-2로 다시 확인합니다 |
| 서버 컴포넌트가 부르는 함수가 실제로는 클라이언트 참조다 | 그 함수가 `"use client"` 모듈에 들어 있다 | `ScreenerFilters`의 정렬 헬퍼가 이 경우였습니다(§4.4). 서버가 쓸 값은 `lib/` 아래 지시문 없는 모듈에 둡니다. `lib/lookup.ts` · `lib/industry.ts` · `lib/queryKeys.ts` · `api/stocks.ts` · `api/news.ts` · `lib/perf.ts` · `lib/queryClient.ts`는 이미 조건을 만족합니다 |
| 백엔드가 죽으면 화면도 죽는다 | `fetchQuery`를 쓰면 오류가 위로 던져진다 | `prefetchQuery`만 씁니다. §6.1-4로 고정합니다 |
| 서버가 쿠키를 실어 보낸다 | 나중에 누군가 인증 데이터도 프리페치하려고 헤더를 넣는다 | §6.1-5로 막습니다. 세션 데이터를 넣으려면 별도 설계가 필요합니다 |
| blue-green 전환 뒤 서버 조회가 죽은 색상을 본다 | 백엔드 컨테이너를 직접 가리켰다 | `INTERNAL_API_ORIGIN`을 nginx로 둡니다(§4.2) |

---

## 9. 확인이 필요한 사항

1. **`staleTime` 정정**(§4.5): 뉴스 계열 다섯 개 쿼리의 `staleTime`을 60초로 올리는 판단에
   대한 확인이 필요합니다. `AGENTS.md` §4의 기본값 설명을 함께 고쳐야 합니다.
2. **범위 확장 시점**: `/ranking`과 `/search`는 이번에 넣지 않았습니다. 랭킹은 쿠키를 봐야
   하고, 검색은 진입 시점에 검색어가 있을 때만 의미가 있습니다. 이번 측정 결과가 좋으면
   후속 작업으로 다룹니다.
3. **`SC-009`와의 관계**: 이번 측정이 `asset:ready`를 직접 건드리지는 않습니다. 지갑은 세션에
   딸린 데이터라 서버에서 미리 가져오지 않기 때문입니다. 다만 같은 화면의 다른 조회 네 건이
   먼저 끝나면 `asset:ready`도 함께 빨라질 수 있으므로, 측정할 때 그 값도 같이 기록해 두면
   좋겠습니다. `SC-009`의 수치를 고칠지는 실측을 보고 정합니다.
