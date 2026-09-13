# 서버 프리페치 — 계측만 넣고 판단은 실측 뒤로 미룹니다 (001 데이터 계층)

공개 데이터를 서버에서 미리 조회해 첫 HTML에 실어 보내는 작업의 계획서였습니다. **2026-09-14에
범위를 Phase 0(계측과 측정 환경)으로 줄였습니다.** 프리페치 구현은 넣지 않았고, 할지 말지는
아래 §5의 실측을 보고 정합니다.

| 항목 | 내용 |
| --- | --- |
| 넣은 것 | `next.config.ts` 한 줄 · `lib/perf.ts`의 `markScreenReady` · 화면 네 곳의 호출부 |
| 넣지 않은 것 | 프리페치 구현 전체(`lib/queries/*` · `HydrationBoundary` · 라우트 전환 · `staleTime` 정정) |
| 건드리지 않은 것 | 백엔드 · 계약(`openapi.yaml`) · nginx 설정 · 컴포넌트의 표현 코드 · `spec.md` |
| 관련 규칙 | `frontend/AGENTS.md` §4(데이터) · §8(SSR/CSR 경계) · §9(테스트) |
| 관련 조항 | 001 `FR-029`(실패한 영역만 죽는다) · 001 `SC-009`(표시 예산) |
| Jira | `S15P21E103-226` |

**`spec.md`를 고치지 않습니다.** 요구사항은 그대로이고 그것을 만족시키는 방법만 논의 대상입니다.
`SC-009`가 이미 측정 기준의 형태를 정해 두었으므로 새로 만들지도 않습니다.

새 스펙 번호를 만들지 않은 이유도 적어 둡니다. Jira에서 `spec-009`부터 `spec-014`까지가 2차 기능에
이미 배정되어 있고(`S15P21E103-60`~`-65`), 이번 변경은 새 기능이 아니라 001이 소유한 데이터 계층의
구현 방식에 관한 것입니다. 그래서 001 아래에 문서 하나로 둡니다.

---

## 1. 왜 범위를 줄였나

원래 이 문서는 Phase 0부터 4까지 태스크 19개를 담은 전체 계획이었습니다. 구현에 들어가기 전에
다시 따져 보니 **라우트마다 이득이 크게 다르고, 그 차이를 지금 수치 없이는 판단할 수 없었습니다.**

- 뉴스 계열(`/news` · `/topics/[id]`)은 하루 한 번 도는 배치의 산출물이라 `staleTime`을 올릴 수
  있고, 그러면 브라우저 조회가 아예 사라집니다. 이득이 분명합니다.
- 종목 계열(`/stocks` · `/stocks/[id]`)은 시세가 섞여 있어 `staleTime`을 못 올립니다. 요청 수는
  4건 그대로이고 **첫 화면이 채워지는 시각만** 당겨지는데, 그 대가로 TTFB가 늘고 차트 3개월치가
  HTML에 직렬화되어 실립니다.
- `staleTime`을 60초로 올리는 판단은 `AGENTS.md` §4의 기본값에 손대는 일이라 오너 확인이
  필요한데(§6), 그 확인이 아직 없습니다. 이득의 대부분이 여기에 걸려 있습니다.

**그래서 재는 것부터 넣었습니다.** 개선과 계측을 함께 넣으면 비교할 "전" 값이 없습니다.

---

## 2. 지금 상태 — 무엇이 문제인가

프론트엔드 소스 가운데 112개가 `"use client"`로 시작하고, 라우트 12개 중 서버 컴포넌트로 남아
있는 것은 `/`(랜딩)과 `/stocks/[companyId]`의 껍데기뿐입니다.

**그런데 문제는 서버 렌더링이 없다는 점이 아닙니다.** `"use client"` 컴포넌트도 첫 요청에서는
서버가 HTML로 그려 보냅니다. 실제 문제는 **그 HTML 안에 데이터가 없다**는 것입니다.

```
요청 → 서버가 스켈레톤 HTML을 보냄 → JS 번들 내려받기 → 파싱·하이드레이션
     → 그제서야 useQuery가 /api/... 를 부름 → 응답 도착 → 데이터가 그려짐
```

`/news`를 예로 들면 지구본·헤드라인·겹침·급증 키워드 네 건의 조회가 전부 하이드레이션이 끝난
뒤에 시작됩니다. 네트워크가 느릴수록 번들 내려받기 시간이 통째로 조회 시작 시각에 더해지므로,
사용자가 스켈레톤만 보는 구간이 길어집니다.

`makeQueryClient()`의 `staleTime`이 0이고 `refetchOnWindowFocus`가 켜져 있다는 점도 함께 기억해
두어야 합니다. 이 설정은 돈이 걸린 화면을 위한 것이고, 프리페치를 하게 되면 설계에 직접 영향을
줍니다(§6-1).

§5의 실측이 이 진단을 확인해 줍니다 — 라우트 네 곳 모두 **첫 HTML에 데이터가 없습니다.**

---

## 3. 이번에 넣은 것

| # | 무엇 | 파일 |
| --- | --- | --- |
| `T001` | `BACKEND_ORIGIN`을 명시한 실행에서는 프로덕션 빌드에서도 `/api` 프록시를 켠다 | `frontend/next.config.ts` |
| `T002` | `SCREEN_ENTRY`와 `markScreenReady(entry)`를 더한다 | `frontend/src/lib/perf.ts` |
| `T003` | 화면 네 곳에서 데이터를 처음 그린 순간에 부른다 | 아래 표 |

### `T001` — 측정 환경이 개선보다 먼저다

`next.config.ts`의 rewrites는 `NODE_ENV === "production"`이면 빈 배열을 돌려주고 있었습니다.
그래서 로컬에서 `pnpm build && pnpm start`로 띄우면 브라우저의 `/api` 호출이 전부 404가 되고,
**개선 전후를 프로덕션 빌드로 잴 수가 없었습니다.** 개발 서버는 요청마다 컴파일이 끼어들어
숫자가 흔들리므로 재는 자리로 쓸 수 없습니다.

조건에 한 가지를 더했습니다.

```ts
if (process.env.NODE_ENV === "production" && !process.env.BACKEND_ORIGIN) return [];
```

**배포 동작은 바뀌지 않습니다.** `frontend/Dockerfile`의 런타임 스테이지와 `docker-compose.yml`의
`frontend` 서비스 둘 다 `NODE_ENV`·`PORT`·`HOSTNAME`만 설정하고 `BACKEND_ORIGIN`을 주지 않습니다.
양쪽을 빌드해서 확인했습니다 — 값을 주면 rewrite 3건, 주지 않으면 0건입니다.

### `T002`·`T003` — 빈 스켈레톤 시간을 잰다

지금 있는 계측으로는 이 작업이 겨냥하는 시간을 잴 수 없었습니다. `shell:ready`는 셸을,
`asset:ready`는 지갑을 보고, FCP·LCP는 **무엇이** 그려졌는지를 말하지 않습니다 — 뉴스 화면은
지구본이 먼저 칠해지므로 카드가 전부 비어 있어도 LCP는 빠르게 찍힙니다.

`measureOnce`를 그대로 쓰고 `?perf=1`에서만 기록하는 동작도 같습니다. **예산이 아니라 비교용**
이라 통과·실패를 가르는 값을 두지 않았습니다.

| 화면 | 엔트리 | 부르는 자리 | 무엇을 기준으로 |
| --- | --- | --- | --- |
| `/news` | `news:ready` | `app/news/page.tsx` | 지표 카드 첫 장이 그려진 순간(`hasIndicators`) — `IndicatorSkeleton`이 물러나는 조건과 같습니다 |
| `/stocks` | `screener:ready` | `app/stocks/page.tsx`의 `Screener` | 목록이 그려진 순간 — `ScreenerSkeleton`이 물러나는 조건과 같습니다 |
| `/stocks/[id]` | `detail:ready` | `components/stock/PriceHeader.tsx` | 현재가 헤더가 값을 그린 순간. 상세는 네 영역이 각각 조회하는데 맨 위에서 가장 먼저 스켈레톤이 물러나는 곳이 여기입니다 |
| `/topics/[id]` | `topic:ready` | `app/topics/[topicId]/page.tsx` | 레포트가 그려진 순간. 404에서는 기록하지 않습니다 |

⚠️ **기준점이 navigationStart라 그 주소를 직접 열었을 때만 뜻이 있습니다.** `/news`에서 링크를
눌러 `/stocks`로 가면 `screener:ready`는 뉴스를 연 시각부터 잰 값이 됩니다. §4의 절차가 매번
주소를 직접 여는 것은 그래서입니다.

---

## 4. 재는 절차

### 환경

프로덕션 빌드에서 잽니다.

```bash
# 백엔드는 이미 떠 있는 backend-blue(18080)를 그대로 씁니다.
# 새로 compose를 올리지 않습니다(3100·172.18 대역이 충돌합니다).
cd frontend
BACKEND_ORIGIN=http://localhost:18080 pnpm build
BACKEND_ORIGIN=http://localhost:18080 pnpm exec next start -p 3200
```

포트는 3200입니다. 3000은 개발 서버, 3001은 grafana, 3100은 compose의 frontend 컨테이너 자리입니다.

브라우저 조건은 Chrome DevTools에서 **Fast 4G 스로틀 + CPU 4배 지연**으로 고정합니다. 캐시는 매 회
비웁니다(`Disable cache` 켜 둠). 전후가 같은 조건이어야 하므로 두 측정 사이에 이 설정을 바꾸지
않습니다.

**측정 전에 데이터 상태를 확인합니다.** 오늘 배치가 돌았는지에 따라 뉴스 응답 크기가 달라집니다.
`/api/news/globe`의 `topicCount` 합이 두 측정에서 같아야 합니다.

라우트마다 **5회 측정하고 중앙값**을 씁니다. 첫 회는 버립니다(연결 수립과 워밍업이 섞입니다).

### 재는 항목

| # | 항목 | 재는 방법 | 브라우저 필요 |
| --- | --- | --- | --- |
| 1 | TTFB | `curl -w '%{time_starttransfer}'`. **비용 쪽 지표입니다** | 아니오 |
| 2 | FCP · LCP | `?perf=1`로 접속해 콘솔의 `[perf] FCP`·`[perf] LCP`. `observePaint()`가 이미 찍습니다 | 예 |
| 3 | 빈 스켈레톤 시간 | 콘솔의 `[perf] news:ready` 등. `T002`·`T003`이 넣은 값입니다 | 예 |
| 4 | `/api/*` 요청 수와 시작 시각 | DevTools Network를 `/api`로 필터하고 첫 요청의 `Start time`을 봅니다 | 예 |
| 5 | 첫 HTML에 데이터가 있는가 | `curl -s http://localhost:3200/news \| grep -c topicCount` | 아니오 |
| 6 | HTML 전송 바이트 | `curl -s http://localhost:3200/news \| wc -c` | 아니오 |

⚠️ **이 스택은 HTML을 압축하지 않습니다.** `next start`가 `Content-Encoding`을 붙이지 않고
`nginx/`의 설정 어디에도 `gzip` 지시자가 없습니다(nginx 기본값은 `gzip off`). 그래서 6번은 원본
바이트이며, "gzip 후 60KB" 같은 기준을 이 절차로는 판정할 수 없습니다. 압축을 켜는 것은 이
작업과 무관하게 따로 볼 만한 건입니다.

---

## 5. 측정 결과 — 개선 전

2026-09-14, 위 절차의 스로틀 없는 항목만. **1·5·6만 채워져 있습니다** — 2·3·4는 브라우저에서
DevTools를 열어야 나오는 값이라 사람이 채웁니다.

| 라우트 | TTFB 중앙값 | HTML 바이트(비압축) | 첫 HTML에 데이터 |
| --- | --- | --- | --- |
| `/news` | 19 ms | 21,273 B | **없음** |
| `/stocks` | 18 ms | 22,900 B | **없음** |
| `/stocks/5` | 12 ms | 26,772 B | **없음** |
| `/topics/37` | 11 ms | 18,951 B | **없음** |

| 라우트 | LCP | 빈 스켈레톤 시간 | `/api` 요청 수 · 첫 요청 시각 |
| --- | --- | --- | --- |
| `/news` | | | |
| `/stocks` | | | |
| `/stocks/5` | | | |
| `/topics/37` | | | |

**읽을 것이 두 가지 있습니다.**

1. **네 라우트 모두 첫 HTML에 데이터가 없습니다.** §2의 진단이 맞습니다.
2. **지금 TTFB는 11~19ms입니다.** SSR이 백엔드를 전혀 부르지 않으니 순수 렌더 시간입니다.
   프리페치를 넣으면 여기에 백엔드 왕복이 더해지고, **그 증가분이 이 작업의 대가입니다.**
   판단할 때 이 숫자를 기준선으로 씁니다.

---

## 6. 프리페치를 할지는 이 수치를 보고 정합니다

재개할 때 쓸 판단 재료를 남겨 둡니다.

### 라우트마다 계산이 다릅니다

| 라우트 | 요청 수 | 얻는 것 | 내주는 것 |
| --- | --- | --- | --- |
| `/news` | 4 → 0 | 요청 감소 + 첫 화면 | TTFB 증가 |
| `/topics/[id]` | 1 → 0 | 같음 | 같음, 조회가 1건이라 더 작음 |
| `/stocks` | 4 → 4 | 첫 화면만 | TTFB 증가 + `screener.ts` 이사 작업 |
| `/stocks/[id]` | 4 → 4 | 첫 화면만 | TTFB 증가 + 차트 3개월치가 HTML에 직렬화 |

요청 수가 줄어드는 앞의 둘부터 넣고 판정하는 것이 맞습니다. `/stocks/[id]`는 얻는 것이 가장
적고 내주는 것이 가장 큽니다 — 차트는 처음부터 프리페치에서 빼고 시작하는 쪽을 권합니다.

### 게이트를 LCP로 잡지 않습니다

`/news`의 LCP는 지구본 캔버스일 가능성이 큽니다. 지구본은 `ogl`이 JS로 그리고 world-atlas를 따로
받아 오므로 **서버 프리페치로는 1밀리초도 빨라지지 않습니다.** 그래서 LCP를 통과 기준으로 두면
카드가 눈에 띄게 빨리 차는데도 되돌리는 판정이 나옵니다.

이 작업이 실제로 줄이는 것은 **빈 스켈레톤 시간**입니다. 판정은 `news:ready` 등으로 하고 LCP는
회귀 감시용으로 둡니다. TTFB 증가는 §5의 기준선에서 얼마나 늘었는지로 봅니다.

### 착수 전에 답이 필요한 것

1. **`staleTime` 정정** — 뉴스 계열 다섯 개 쿼리의 `staleTime`을 60초로 올리는 판단. 하루 한 번
   도는 배치의 산출물이고 금액이 없다는 것이 근거입니다. `AGENTS.md` §4의 "`staleTime`은 서버가
   캐시하는 값만 훅에서 올린다"를 함께 고쳐야 하므로 규칙 오너의 확인이 필요합니다.
   **이득의 대부분이 여기에 걸려 있습니다** — 거절되면 `/news`도 요청 4건이 그대로 남습니다.
2. **범위** — `/ranking`과 `/search`는 넣지 않았습니다. 랭킹은 쿠키를 봐야 하고, 검색은 진입
   시점에 검색어가 있을 때만 의미가 있습니다.

---

## 7. 미리 확인해 둔 것

프리페치를 재개하면 다시 쓸 조사입니다. 다시 확인하지 않아도 되도록 결과만 남깁니다.

**서버에서 불러도 안전합니다.** `SecurityConfig.PERMIT_ALL_GET`에 `/api/companies/**` ·
`/api/news/**` · `/api/topics/**` · `/api/keywords/**`가 들어 있습니다. 해당 컨트롤러들
(`CompanyController` · `CompanyDetailController` · `ChartController` · `CompanyTopicController` ·
`MetricController` · `NewsGlobeController` · `NewsHeadlineController` · `NewsOverlapController` ·
`TopicReportController` · `TrendingKeywordController`)은 **`@AuthenticationPrincipal`을 하나도
받지 않습니다.** 응답이 세션에 따라 달라지지 않으므로 HTML에 실어도 다른 사용자의 정보가 섞이지
않습니다. 반대로 `/api/auth/me` · `/api/wallet` · `/api/ranking`은 쿠키를 보고 응답을 만들어
제외 대상입니다.

**서버가 가져다 쓸 수 있는 모듈을 확인했습니다.** `lib/lookup.ts` · `lib/industry.ts` ·
`lib/queryKeys.ts` · `api/stocks.ts` · `api/news.ts` · `lib/perf.ts` · `lib/queryClient.ts`에
`"use client"`가 없습니다.

**`ScreenerFilters.tsx`가 걸림돌입니다.** `sortOrNull` · `SORTS` · `SORT_LABEL` · `DEFAULT_SORT` ·
`DEFAULT_INDUSTRY`와 `Sort` 타입이 이 파일에 있는데 첫 줄이 `"use client"`입니다. 서버 컴포넌트가
`"use client"` 모듈에서 값을 가져오면 실제 함수가 아니라 클라이언트 참조를 받게 되어, 서버에서
부르는 순간 오류가 납니다. 상수도 마찬가지입니다. 재개하면 이 다섯 개와 `Sort` 타입을
`src/lib/screener.ts`로 옮기고 기존 파일에서 다시 내보내는 것이 첫 단계입니다.

**하이드레이션 불일치 위험이 낮습니다.** `src/components`와 `src/app` 전체에서 `toLocaleString` ·
`Intl.` · `new Date()`가 나오는 곳은 `shell/Analytics.tsx` 한 군데뿐이고, 포맷은 `lib/format.ts`가
소유하며 로케일 `ko-KR`, 시간대 `Asia/Seoul`로 고정되어 있습니다. 서버와 브라우저가 다른 문자열을
만들 자리가 사실상 없습니다.

**시세 스토어와 충돌하지 않습니다.** `useQuote`는 아직 값을 못 받았으면 호출부가
`live ?? detail.quote`로 떨어진다고 정하고 있습니다. `companyDetail`을 프리페치하면 첫 프레임의
현재가를 서버가 채우고 스토어가 이어받습니다.

**설계에서 지켜야 할 것 두 가지.**

- 쿼리 키와 조회 함수는 **한 곳에서** 만듭니다(TanStack v5의 `queryOptions()`). 서버와 브라우저가
  키를 각자 만들면 언젠가 어긋나는데, **화면이 깨지지 않아 눈으로는 못 찾습니다** — 서버가 받아
  온 데이터를 브라우저가 못 찾고 조용히 같은 요청을 한 번 더 보냅니다.
- **`prefetchQuery`만 씁니다.** `fetchQuery`는 오류를 위로 던져서 백엔드가 죽으면 화면도 같이
  죽습니다. `prefetchQuery`는 던지지 않고 `dehydrate`의 기본 설정이 성공한 쿼리만 담으므로,
  서버 조회가 실패하면 브라우저가 지금과 똑같이 스켈레톤을 그린 뒤 자기가 조회합니다.

---

## 8. 덜어낸 내용

| 덜어낸 것 | 왜 |
| --- | --- |
| 프리페치 대상 쿼리 10건의 표 | 재개할 때 §6의 라우트별 계산부터 다시 하는 편이 맞습니다 |
| 설계 8절(오리진 해석 · 타임아웃 · QueryClient 분리 · 라우트 분할 · `staleTime` · 실패 처리 · 빌드 안전성) | 구현을 넣지 않았으므로 코드와 대조할 수 없는 설계입니다. 지켜야 할 판단 두 가지만 §7 끝에 남겼습니다 |
| Phase 1~4 태스크 15건 | 같음 |
| 자동 테스트 8종 계획 | 같음. 재개할 때 그 시점의 코드를 보고 다시 씁니다 |
| 위험과 대응 표 | 확인이 끝난 항목은 §7로, 남은 판단은 §6으로 옮겼습니다 |
