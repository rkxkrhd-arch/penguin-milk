# Tasks: 펭귄밀크 뉴스 페이지 — 지구본과 오늘의 토픽 (005-news-globe)

**Input**: Design documents from `/specs/005-news-globe/`

**Prerequisites**: [plan.md](plan.md) · [spec.md](spec.md) · [research.md](research.md) · [data-model.md](data-model.md) · [contracts/README.md](contracts/README.md) · [quickstart.md](quickstart.md)

**Baseline**: `origin/dev` **`5df10fd`** (2026-09-02 fetch) — `feat(007): US4 미니 백필` 머지분. 아래 경로·재사용 대상은 전부 이 커밋에서 확인했다.

**Tests**: 포함한다. 005는 돈 경로가 아니라 헌법 IX의 테스트 선행 **의무**는 없지만, [plan.md](plan.md) Constitution Check IX와 [data-model.md §4](data-model.md)가 **순수 함수 4종의 단위 테스트 선행**을 명시했다 — 이 넷은 틀려도 화면이 그럴듯하게 그려진다. UI는 [quickstart.md](quickstart.md) 수동 시나리오로 대체한다.

**Organization**: 스토리별로 묶었다. `implement`는 스토리 단위로 돈다 — 이슈 브랜치 하나 = 스토리 하나.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 병렬 가능 (다른 파일, 미완 태스크에 의존 없음)
- **[Story]**: US1~US4 — Jira `-36`·`-37`·`-38`·`-39`에 대응
- 경로는 정확히 적는다

## Path Conventions

- Backend: `backend/src/main/java/com/penguinmilk/backend/` · 테스트 `backend/src/test/java/com/penguinmilk/backend/`
- Frontend: `frontend/src/`

---

## ⚠️ 착수 전 확인 — `origin/dev` 5df10fd 기준

| | 무엇 | 상태 |
| --- | --- | --- |
| 1 | **001 골격 · 전역 셸** (`S15P21E103-9`·`-19`·`-21`) | ✅ 머지됨. `shell/Header.tsx`·`Footer`·**`RetryCard`**·`api/client.ts`(`ApiError`)·`lib/queryClient`·`lib/format`·`lib/session` 모두 있다 |
| 2 | **002 프론트 기반** (`S15P21E103-10`, `5ed0d2c`) | ✅ 머지됨. **`components/stock/AreaState.tsx`·`Skeleton.tsx`·`api/stocks.ts`·`lib/stocks.ts`가 005가 베낄 패턴이다** |
| 3 | **`qk`에 뉴스 키가 이미 있다** | ✅ `lib/queryKeys.ts`에 `newsGlobe`·`newsTopics`·`topic(id)`. ⚠️ **`newsTopics`가 국가 인자를 안 받는다** → `T006` |
| 4 | **뉴스 라우트는 루트 `/`다** | ✅ `app/page.tsx`가 이미 `NewsPage`("005가 채운다. 지금은 라우트 자리만"). `Header` 탭이 `{ href: "/", label: "뉴스" }`. **`/news`를 새로 만들지 않는다** |
| 5 | **계약 정정 ①** (`/api/topics/{topicId}`의 `503`) | ✅ **2026-09-02 반영**(005가 직접) — ~~미반영~~ — [contracts/README.md §2](contracts/README.md). **`T060`을 막는다.** 나머지는 진행 가능 |
| 6 | **계약 추가 ②③④** (globe `industries[]` · `/api/news/overlaps` · `/api/keywords/trending`) | ✅ **2026-09-02 반영**(005가 직접) — ~~미반영~~ — [contracts/README.md §3](contracts/README.md). **US5 전체(`T066`~`T078`)를 막는다.** US1~US4는 막지 않는다 |
| 7 | **시드에 `current_date` 토픽이 없다** | ⚠️ 최신이 `current_date - 2`짜리 미국 1건. **`T035`·`T048`·`T078` 수동 확인을 막는다** — [quickstart.md §0](quickstart.md)의 ⓐ 또는 ⓑ |
| 8 | **드리프트 docs MR** | ✅ **2026-09-02 반영** — `spec.md`에 US5·FR-022~FR-028이 들어왔다. 남은 것은 Jira(D-9)·오너 승인(D-11)이고 **코드를 막지 않는다**. 기획 문서(D-7·D-8)는 2026-09-17에 닫혔다 |

> **이 문서에 아직 없는 것**: `이 토픽을 보는 시각`(NW-17) · 국가 간 연결선(NW-10). 둘 다 `S15P21E103-106` 종속이고 **1차 파이프라인에 데이터가 없어** `spec.md` Out of Scope에 명시했다 — 없는 것이 맞다.
>
> ⚠️ **`components/stock/AreaState.tsx`를 옮기지 않는다.** 005가 두 번째 소비자이므로 `components/shell/`로 옮기는 게 `AGENTS.md §10`에 맞지만, 002 화면 태스크가 아직 진행 중이라 지금 옮기면 충돌만 만든다. **`@/components/stock/AreaState`를 그대로 import하고**, 002가 끝난 뒤 옮긴다. `Countries`를 백엔드에서 옮기지 않기로 한 것과 같은 판단이다([research.md R-09](research.md)).

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: 005가 쓸 자리를 만든다. `-9`·`-10`이 만든 구조 위에 얹는다.

- [X] T001 `backend/src/main/java/com/penguinmilk/backend/topic/`과 하위 `calc/` 디렉터리 생성 ([plan.md](plan.md) Structure Decision). **`topic`이라는 이름이 도메인 토픽임을 자명하게 한다** — Kafka는 005에 없다(헌법 VIII · FR-021)
- [X] T002 [P] `frontend/src/components/news/`와 `frontend/src/lib/globe/` 디렉터리 생성
- [X] T003 [P] `frontend/package.json`에 런타임 `d3-geo`·`topojson-client`·**`zustand`**, dev `@types/d3-geo`·`@types/topojson-client` 추가 후 `pnpm install`. ⚠️ **zustand는 아직 설치돼 있지 않다** — `frontend/AGENTS.md §0`이 클라이언트 전역 상태로 정해 뒀는데 003 주문 흐름이 아직 안 쓴 것이다. **three.js·globe.gl·d3 전체 번들을 넣지 않는다**([research.md R-01](research.md))
- [X] T004 [P] `frontend/public/geo/countries-110m.json`(world-atlas v2 · Natural Earth 110m) 커밋 + `frontend/public/geo/README.md`에 출처·버전·갱신 방법과 **ISO 3166-1 숫자 코드 5개**(kr 410 · us 840 · cn 156 · jp 392 · de 276) 기록. JSON에 주석을 못 다니 provenance는 README가 갖는다 ([R-01](research.md))
- [X] T005 [P] `frontend/src/app/globals.css`에 `@keyframes slide-in`(브리핑 패널)·`pulse-ring`(국가 마커)·**`slow-spin`**(배경 지구본 1회전 약 90초, FR-028)과 전환 커브 `cubic-bezier(0.22, 1, 0.36, 1)` 추가 (`screens.md §2-8`)
- [X] T006 [P] `frontend/src/lib/queryKeys.ts`의 `qk.newsTopics`를 상수에서 `(country: string) => ["news", "topics", country] as const`로 바꾼다. **지금은 5개국이 캐시 한 칸을 공유한다** — 독일을 열고 미국을 누르면 미국 응답이 오기 전까지 독일 카드가 그대로 보인다. `qk.newsGlobe`·`qk.topic(id)`는 그대로 쓴다

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: 스토리 넷이 전부 쓰는 것. **여기가 끝나야 어떤 스토리도 시작할 수 있다.**

**⚠️ CRITICAL**: T007~T020은 US1·US2·US3가 모두 의존한다.

### 백엔드 기반

- [X] T007 [P] `backend/src/main/java/com/penguinmilk/backend/topic/TopicQueryRepository.java` 신설 — `Repository<Company, Long>` 위의 **네이티브 SQL 인터페이스**. `topic`·`topic_article`·`topic_company`·`topic_keyword`에 **JPA 엔티티를 만들지 않는다**(헌법 I · 001 FR-027) — 002 `company/CompanyTopicRepository.java`가 같은 이유로 같은 형태다. 이 태스크는 인터페이스와 projection 타입만 만들고 쿼리는 각 스토리가 더한다
- [X] T008 [P] `backend/src/test/java/com/penguinmilk/backend/topic/NewsDateResolverTest.java` — **먼저 쓰고 실패시킨다.** ① 오늘 배치가 끝났으면 오늘 ② 아니면 직전 거래일(FR-011) ③ **업종 라벨 없는 토픽이 `max`를 끌어올리지 않는다** — 그 행이 이기면 전 국가 0건인 날짜가 뽑힌다 ④ 토픽이 하나도 없으면 `null`
- [X] T009 `backend/src/main/java/com/penguinmilk/backend/topic/NewsDateResolver.java` — T008을 통과시킨다. `select max(occurred_on) from topic where industry is not null` 하나 ([R-06](research.md)). **세 엔드포인트의 유일한 날짜 원천이다** — 국가별로 나누면 툴팁 건수와 패널 헤더가 다른 날을 센다(SC-007). 2차 as-of(NW-16)가 붙을 때 고칠 곳도 여기 하나다(헌법 VI)
- [X] T010 [P] `backend/src/test/java/com/penguinmilk/backend/contract/NewsContractTest.java` 신설 — 005 소유 3경로를 springdoc `/v3/api-docs`와 `openapi.yaml`로 대조. **비교 규칙은 기존 `contract/ContractDocs.java`를 그대로 쓰고 소유 목록만 이 파일이 갖는다**(002 `CompanyContractTest`·003 `OrderContractTest`와 같은 방식). 001 `OpenApiDiffTest`를 건드리지 않는다
- [X] T011 [P] `backend/src/test/java/com/penguinmilk/backend/arch/ConstitutionArchTest.java`에 규칙 추가 — `com.penguinmilk.backend.topic`은 `org.springframework.web.client.*`·`java.net.http.*`에 의존하지 않는다. **헌법 IV "서빙 요청 경로에 LLM 호출 없음"을 기계로 옮긴다**(SC-005). 지금은 부를 대상이 없지만 "레포트에 한 줄만 더 붙이자"가 온디맨드 생성이 들어오는 지점이다(NW-15 NON-GOAL)

### 프론트 기반

- [X] T012 [P] `frontend/src/api/news.ts` — 005 경로 3개 타입 바인딩. 응답 타입은 전부 `paths[...]`에서 뽑는다(손으로 쓴 인터페이스 금지, `AGENTS.md §0`). **`api/stocks.ts`를 형태 그대로 따른다.** ⚠️ `/api/fx/usdkrw`·`/api/search`를 여기 넣지 않는다 — 005는 환율을 쓰지 않고(헌법 III) 검색은 006 소유다
- [X] T013 [P] `frontend/src/lib/news.ts` — `useNewsGlobe()` · `useCountryTopics(country)` · `useTopicReport(topicId)`. 키는 `qk`에서만 가져오고 인라인 배열을 쓰지 않는다(`AGENTS.md §4`). **훅을 셋으로 나누는 것이 의도다** — 하나로 묶으면 레포트 실패가 지구본까지 죽인다(001 FR-029). `staleTime`을 올리지 않는다
- [X] T014 [P] `frontend/src/lib/globe/geo.ts` — `public/geo/countries-110m.json`을 `topojson-client`로 디코드하고 ① 전체 177개 feature(육지·윤곽선) ② 5개국 feature를 **ISO 숫자 코드로** 뽑는다. 이름 문자열로 찾지 않는다 — 데이터셋 버전마다 흔들린다([R-01](research.md)). 로드는 **첫 페인트 이후 idle에** 건다
- [X] T015 [P] `frontend/src/lib/globe/__tests__/hit.test.ts` — **먼저 쓰고 실패시킨다.** ① 구 밖 좌표 → `null` ② **뒷면(지구 반대편) 좌표는 잡히지 않는다** — `invert`가 구 안이면 뒷면 점도 앞면 좌표로 돌려주므로 `geoDistance < π/2` 검사가 없으면 반대편 국가가 호버된다 ③ 5개국 안/밖 경계 ④ **입력은 CSS 픽셀** — DPR 배율이 곱해진 백킹 스토어 좌표를 넣으면 고DPI에서 커서가 어긋난다
- [X] T016 `frontend/src/lib/globe/hit.ts` — T015를 통과시킨다. `projection.invert` → 가시 반구 검사 → `geoContains` 5회 ([R-04](research.md))
- [X] T017 [P] `frontend/src/lib/globe/__tests__/inertia.test.ts` — **먼저 쓰고 실패시킨다** (FR-002). ① 관성이 **약 800ms 안에** 멈춘다 ② 감속이 **경과 시간 기반**이라 120Hz에서도 같은 시간이 걸린다(프레임 수로 상수를 박으면 절반에 멈춘다) ③ 드래그/클릭 판별 — **총 이동 ≤ 5px 그리고 눌림 ≤ 300ms면 클릭**, 관성이 도는 중에도 클릭이 산다(spec.md Edge Case)
- [X] T018 `frontend/src/lib/globe/inertia.ts` — T017을 통과시킨다 (FR-002 · [R-03](research.md))
- [X] T019 `frontend/src/lib/globe/store.ts` — Zustand. **UI 상태만 담는다**(`AGENTS.md §4`): `selectedCountry` · `placement: "backdrop" | "stage"` · `hostEl`. ⚠️ **필드 이름은 `mode`가 아니라 `placement`다** — `glossary.md §8`이 `모드`를 금지어로 두었고 헌법 VIII은 코드에도 적용된다([R-02](research.md)). **서버 응답을 여기 복사하지 않는다** — 토픽 카드는 `useCountryTopics`가 소유한다. 국가 선택을 URL에 두지 않는 이유는 `useSearchParams`의 Suspense 경계 때문이다([R-08](research.md))
- [X] T020 `frontend/src/lib/globe/engine.ts` + `frontend/src/app/providers.tsx` — 캔버스 **엘리먼트 하나**를 모듈 전역에 만들고 rAF 루프 하나를 돌린다. `hostEl ?? #globe-backdrop`에 `appendChild`로 **옮겨 붙인다**(재생성이 아니다 — 컨텍스트와 비트맵이 유지된다, [R-02](research.md)). DPR 배율 처리도 여기서. **`providers.tsx`가 엔진을 한 번 초기화해 22개 화면 전부에 배경 지구본이 깔린다**(FR-028) — `placement="backdrop"`이면 `blur(5px)` + 16%(정보 밀도 높은 화면 10%) + `pointer-events-none` + `animate-slow-spin`. **React 상태를 쓰지 않는다** — 60fps × `setState`가 된다

**Checkpoint**: 날짜 결정·계약 대조·지구본 순수 로직이 섰다 — US1을 시작할 수 있다

---

## Phase 3: User Story 1 — 지구본을 돌려 나라를 고른다 (P1) 🎯 MVP

**Jira**: `S15P21E103-36` `[NW-01]`

**Goal**: 뉴스 페이지를 열면 별 배경 위 지구본이 돌아간다. 드래그로 돌리고 놓으면 관성으로 멈춘다. 5개국이 각기 다른 색으로 빛나고, 호버하면 국기·국가명·오늘 토픽 건수 툴팁이 뜬다. 거래 불가 국가는 `열람 전용` 배지.

**Independent Test**: `/` 진입 → 드래그 회전·관성 확인 → 5개국 색 구분 → 미국 호버 시 `🇺🇸 미국 · 뉴스 N건`, 독일 호버 시 `열람 전용` 배지 → 5개국 밖은 무반응. **브리핑 패널·레포트 없이 완결된다.**

### Tests for User Story 1 ⚠️ 먼저 쓰고 실패시킨다

- [X] T021 [P] [US1] `backend/src/test/java/com/penguinmilk/backend/topic/NewsGlobeControllerTest.java` — Testcontainers 통합. ① **항상 5행**(토픽 0건 국가도 `topicCount: 0`으로 온다 — 계약이 `minItems/maxItems: 5`) ② `viewOnly`가 `cn`·`jp`·`de` **셋**(FR-005·SC-007) ③ `date`가 `NewsDateResolver`와 같다 ④ **업종 라벨 없는 토픽이 건수에 안 들어간다** ⑤ 비로그인 200(`security: []`)

### Implementation for User Story 1

- [X] T022 [US1] `backend/src/main/java/com/penguinmilk/backend/topic/TopicQueryRepository.java`에 국가별 건수 쿼리 추가 — `date` 귀속 + `industry is not null`을 `country_code`로 집계. **업종당 1건으로 접은 뒤의 수**여야 한다([data-model.md §1-1](data-model.md)) — 패널에 실제로 그려지는 카드 수와 같아야 SC-007이 성립한다
- [X] T023 [US1] `backend/src/main/java/com/penguinmilk/backend/topic/NewsGlobeService.java` — 5개국을 `company.Countries.of(code)`로 채우고 건수를 붙인다. **자기 `Country` record를 새로 만들지 않는다** — springdoc이 `Country_1`을 생성해 계약이 갈린다([R-09](research.md))
- [X] T024 [US1] `backend/src/main/java/com/penguinmilk/backend/topic/NewsGlobeController.java` — `GET /api/news/globe`. **`security: []` — 비로그인 열람(FR-018 · AU-06)**. 조회 실패는 `503` + `retryable: true`(001 FR-029)
- [X] T025 [P] [US1] `frontend/src/app/globals.css`에 별 배경 유틸 추가 — ⚠️ **FR 근거가 없다.** US1 **서술**("별이 흐르는 배경 위에 지구본이 있다")과 `screens.md §6`(*"`Starfield`는 컴포넌트로 만들지 않는다 — 배경 CSS 효과"*)에만 있고 FR-001은 지구본만 말한다. FR-001의 배경으로 읽어 만들되 **docs MR에서 한 줄 확인한다**([plan.md §드리프트](plan.md)). **이번엔 뉴스 페이지에만 건다** — 전 화면 적용은 배경 지구본(D-5)과 함께 간다
- [X] T026 [US1] `frontend/src/app/page.tsx` — 자리만 있던 `NewsPage`를 채운다. **`width: min(78vmin, 620px)` 지구본 무대**(`screens.md §5 S1`). 지구본은 **카드로 감싸지 않는다** — 감싸는 순간 4번째 위젯이 되고 1급이 지구본 하나라는 규칙이 깨진다
- [X] T027 [US1] `frontend/src/components/news/GlobeStage.tsx` — 마운트 시 자기 컨테이너를 `store.hostEl`로 등록하고 언마운트 시 되돌린다. 포인터 이벤트(down/move/up)를 `inertia.ts`에 넘기고(FR-002), `hit.ts`가 돌려준 국가를 `store.hoveredCountry`에 넣는다. **`"use client"`** 이고 `window`·`document`는 이 안에서만 만진다(`AGENTS.md §8`)
- [X] T028 [US1] `frontend/src/lib/globe/render.ts` — 177개 feature를 육지 채움 + 윤곽선으로 그리고(FR-001), 5개국을 `--color-country-*` 솔리드로 덧그린다(FR-003). 구체는 `--color-globe` + 구형 음영 + `neon-blue` 70% rim(`screens.md §2-8`). **색은 `globals.css` 토큰에서만 읽는다** — 인라인 hex 금지(`AGENTS.md §1`). **호버 어포던스도 여기서 끝낸다**(FR-004): `store.hoveredCountry`인 국가만 **밝게** 그리고, T027이 호버 중일 때만 캔버스에 `cursor: pointer`를 건다. **5개국 밖에서는 커서가 바뀌지 않는다** — 반응 없음이 "선택 불가"의 유일한 신호다(US1 Acceptance 4)
- [X] T029 [P] [US1] `frontend/src/components/news/CountryTooltip.tsx` — 국기 · 국가명 · `뉴스 N건`(FR-004). `topicCount === null`이면 `—`(조회 실패). **`0`과 `null`을 다르게 그린다** — `0`은 "오늘 뉴스가 없다", `null`은 "모른다"이고 모르는 값에 숫자를 쓰지 않는다(`screens.md §2-2`)
- [X] T030 [P] [US1] `frontend/src/components/news/ViewOnlyBadge.tsx` — `열람 전용`. `cn`·`jp`·`de` 툴팁과 US2 패널 헤더가 **같은 컴포넌트**를 쓴다(FR-005 · SC-007)
- [X] T031 [P] [US1] `frontend/src/components/news/CountryFallbackList.tsx` — 지구본 아래 국가 5개 **진짜 `<button>`**. **조건 없이 항상 렌더한다** — 캔버스 실패 시에만 띄우면 키보드 사용자는 영영 못 쓴다(FR-007 · [R-10](research.md)). 국기 + 국가명을 항상 병기해 색만으로 구분하지 않는다. `aria-pressed`로 선택 상태를 알린다
- [X] T032 [US1] `frontend/src/app/page.tsx`에 조회 실패·로딩 처리 연결 — **`@/components/stock/AreaState`를 import해서 쓴다.** 오류 문구를 005가 다시 쓰지 않는다(`RETRY_MESSAGE` 하나가 소유). **지구본은 실패해도 그대로 있고 툴팁 건수만 `—`** 가 된다(spec.md Edge Case). toast·alert 금지(`AGENTS.md §3`)
- [X] T033 [P] [US1] `frontend/src/lib/globe/engine.ts`에 `prefers-reduced-motion: reduce` 처리 — 자동 자전을 멈춘다. **배경을 없애지 않고 드래그는 계속 된다**(`screens.md §3`). 캔버스에 `role="img"` + `aria-label`을 주되 **보이는 값을 덮지 않는다**(`AGENTS.md §6`)
- [X] T034 [US1] 모바일(390px) — 지구본 크기 축소 (`screens.md §8`). Tailwind 기본 스케일만 쓰고 임의 px를 넣지 않는다(`AGENTS.md §2`)
- [ ] T035 [US1] [quickstart.md §1](quickstart.md) 12항목 수동 통과. ⚠️ **항목 3(툴팁 건수)은 시드 보강 뒤에만 의미가 있다** — 지금 시드로는 미국 1건·나머지 0건이다(착수 전 확인 6)
  - 2026-09-02 — 자동 검증은 통과: `/api/news/globe` 5행(us 1건·나머지 0건)·viewOnly 3개·date 2026-08-30,
    지형 105KB 서빙, 프론트 lint 0·test 117·build 통과. **브라우저 수동 12항목은 사람이 해야 한다.**
    항목 3(툴팁 건수)은 시드에 `current_date` 토픽이 없어 지금은 us 1건만 보인다(착수 전 확인 7).

**Checkpoint**: US1이 독립적으로 완결됐다 — 지구본을 돌려 나라를 고를 수 있다

---

## Phase 4: User Story 2 — 국가를 클릭하면 오늘의 토픽이 온다 (P1)

**Jira**: `S15P21E103-37` `[NW-11]`

**Goal**: 국가를 클릭하면 그 나라가 정면으로 회전하고 오른쪽에서 브리핑 패널이 밀려 들어온다. 업종당 1건, 최대 6장의 토픽 카드 — 업종·방향·영향 배지, 제목, 변동률과 스파크라인, 요약 첫 줄, 키워드 칩.

**Independent Test**: 목 토픽으로 독일 클릭 → 회전 → 패널에 카드와 배지 확인 → 토픽 0건 국가 클릭 → 빈 상태 문구. **레포트 없이 완결된다.**

### Tests for User Story 2 ⚠️ 먼저 쓰고 실패시킨다

- [X] T036 [P] [US2] `backend/src/test/java/com/penguinmilk/backend/topic/calc/IndustryChangeTest.java` — 순수 함수. ① 미국 토픽은 US 종목만, 국내는 KR만, **열람 전용국은 US+KR 합산**([data-model.md §2](data-model.md)) ② `daily_price`에 `change_pct`가 없으므로 종가 두 행에서 계산한다 ③ 그날 행이 없는 종목은 평균에서 뺀다 ④ **표본 0이면 `null`** — `0`이나 `-`가 아니다 ⑤ 스파크라인은 최근 5거래일, 오래된 것 → 최신 순
- [X] T037 [P] [US2] `backend/src/test/java/com/penguinmilk/backend/topic/NewsTopicControllerTest.java` — Testcontainers. ① **업종이 겹치는 카드가 없다** ② 최대 6장 ③ `confidence` 내림차순, 동점이면 `id` 내림차순(**결정적** — 새로고침마다 순서가 바뀌면 안 된다, [R-07](research.md)) ④ `date`가 globe와 같다 ⑤ 토픽 0건 국가는 `items: []` ⑥ **`title`이 NULL인 토픽은 `fallback: true`이고 `title`이 대표 키워드 나열**(FR-015)

### Implementation for User Story 2

- [X] T038 [US2] `backend/src/main/java/com/penguinmilk/backend/topic/calc/IndustryChange.java` — T036을 통과시킨다. **환율을 부르지 않는다** — 등락률은 비율이라 통화가 약분되고, 그래서 열람 전용국의 US+KR 합산이 환산 없이 성립한다(헌법 III · [R-05](research.md)). ⚠️ **002 스크리너의 `Screener.industryAvgChangePct`와 같은 수치다** — 002가 그 부분을 구현할 때 이 함수를 부르도록 맞춘다. 두 벌이 되면 첫 화면과 스크리너가 같은 날 다른 숫자를 말한다
- [X] T039 [US2] `TopicQueryRepository`에 국가별 토픽 카드 쿼리 추가 — `distinct on (industry)`으로 업종당 `confidence` 최상위 1건을 한 번에 뽑는다. 대표 키워드는 002 `findKeywords` 형태로 **토픽 id 묶음에 대해 한 번에** 조회한다(N+1 금지). ⚠️ **T022·T052와 같은 파일이라 셋은 직렬이다.** 저확신 토픽 제외는 007이 이미 걸러 준다는 전제다(spec.md Edge Case) — **007 `tasks.md`에서 그 필터가 실제로 있는지 확인하고, 없으면 여기 임계 가드를 한 줄 넣는다**
- [X] T040 [US2] `backend/src/main/java/com/penguinmilk/backend/topic/TopicCardService.java` — 카드 조립. **폴백 제목은 대표 키워드 상위 3개를 ` · `로 잇는다**(FR-015 예시 `반도체 · 수출규제 · 상무부`). **생성하지 않는다** — 배치 산출물을 읽고 없으면 키워드를 잇는 것뿐이다(헌법 IV)
- [X] T041 [US2] `backend/src/main/java/com/penguinmilk/backend/topic/NewsTopicController.java` — `GET /api/news/topics?country=`. **`security: []` — 비로그인 열람(FR-018)**
- [X] T042 [P] [US2] `frontend/src/components/news/Sparkline.tsx` — SVG polyline (`screens.md §6` 공통 컴포넌트). **006 키워드 급증 그래프도 같은 구조**이므로 뉴스 전용으로 좁히지 않는다. `sparkline`이 `null`이면 **렌더하지 않는다**
- [X] T043 [P] [US2] `frontend/src/components/news/KeywordChip.tsx` — 클릭 시 그 키워드로 006 검색으로 이동(FR-009). ⚠️ **006 라우트가 아직 없다** — 목적지 경로를 상수 한 곳(`components/news/routes.ts`)에 두고 006이 확정되면 한 줄만 고친다
- [X] T044 [P] [US2] `frontend/src/components/news/TopicCard.tsx` — 업종·방향·영향 배지 + 제목(`text-base`, 카드에서 가장 크다) + 변동률·스파크라인 + 요약 첫 줄 + 키워드 칩. **방향 배지는 의미색, 국가 배지는 국가색 — 두 축을 섞지 않는다**(FR-009 · SC-003 · `AGENTS.md §1`). `changePct`가 `null`이면 그 요소만 생략
- [X] T045 [US2] `frontend/src/components/news/BriefingPanel.tsx` — 우측 `max-w-[460px]` `glass rounded-3xl`, `animate-slide-in`(T005). 헤더 = 국기·국가명·`ViewOnlyBadge`·`뉴스 N건 · YYYY-MM-DD`(FR-008). **패널 안에서 스크롤**한다(spec.md Edge Case). 빈 상태는 `이 국가·업종에는 오늘 확인된 뉴스가 없습니다` — `AreaState`의 `empty`에 문구를 함께 넘긴다(FR-010 · `screens.md §7`)
- [X] T046 [US2] `frontend/src/lib/globe/__tests__/focus.test.ts`를 **먼저 쓰고 실패시킨 뒤** `frontend/src/lib/globe/focus.ts`로 통과시킨다 — [data-model.md §4](data-model.md)가 `hit`·`inertia`와 함께 검증 대상으로 지목한 순수 함수다. **600ms와 "짧은 쪽으로 감기"는 눈으로 판정이 안 된다.** 테스트 항목: ① 클릭한 국가가 정면(`[-lon, -lat]`)에 온다 ② **경도를 짧은 쪽으로 감는다**(±180° 정규화 — 안 하면 지구본이 반대로 한 바퀴 돈다) ③ 약 600ms에 끝난다 ④ **진행 중 새 목표가 오면 마지막 것만 반영**하고 현재 각도에서 새로 시작한다 ⑤ 패널을 닫으면 클릭 전 회전으로 되돌아간다. 커브는 `cubic-bezier(0.22, 1, 0.36, 1)`을 함수로 옮긴 것(캔버스라 CSS를 못 쓴다) (FR-006 · [R-03](research.md))
- [X] T047 [US2] 패널 열림 시 지구본에 `scale(1.35) translate(-26%, 4%)` CSS transform 적용 (`screens.md §3` 예외 2 — S2). **같은 캔버스 엘리먼트에 거는 transform이고 다시 그리지 않는다**
- [ ] T048 [US2] 모바일 — 패널을 **하단 시트**로 (`screens.md §8`). 그 뒤 [quickstart.md §2](quickstart.md) 13항목 수동 통과
  - 2026-09-02 — 모바일 하단 시트 구현 완료(`sm:` 분기). **quickstart §2 13항목 수동 확인은 사람이 해야 한다.**
    자동 검증: `/api/news/topics` us 1장·kr 0장·de 0장(viewOnly true)·date 2026-08-31 동일, 백엔드 16 테스트,
    프론트 lint 0·test 120·build 통과. 시드에 토픽이 미국 1건뿐이라 6장 패널·업종 중복 없음은
    실데이터에서 다시 봐야 한다(착수 전 확인 7).

**Checkpoint**: US1 + US2 = 지구본에서 오늘의 토픽까지 도달한다

---

## Phase 5: User Story 3 — 토픽 레포트를 읽고 종목으로 건너간다 (P1)

**Jira**: `S15P21E103-38` `[NW-12]`

**Goal**: 토픽 카드를 누르면 레포트가 열린다 — 배지·요약·발행국별 기사 그룹과 톤 평균·근거 기사 카드(원문 링크)·대표 키워드·영향 종목 칩. 종목 칩을 누르면 종목 상세(002)로 간다.

**Independent Test**: 목 토픽으로 레포트를 열어 항목 확인 → 원문 링크가 새 탭 외부로 → 종목 칩 클릭 → 종목 상세 도달. **`/topics/{id}` 주소를 직접 열어도 같다.**

### Tests for User Story 3 ⚠️ 먼저 쓰고 실패시킨다

- [X] T049 [P] [US3] `backend/src/test/java/com/penguinmilk/backend/topic/calc/ImpactedCompaniesTest.java` — 순수 함수. ① `topic_company`가 있으면 `representative: false` ② **비었으면 같은 업종의 거래 가능 종목이 `representative: true`**(FR-016) ③ `|changePct|` 내림차순, 동점이면 `company.id` ④ **결과에 거래 불가 종목이 섞이지 않는다**(SC-006)
- [X] T050 [P] [US3] `backend/src/test/java/com/penguinmilk/backend/topic/TopicReportControllerTest.java` — Testcontainers. ① 발행국별 그룹과 **톤 평균이 숫자로** 온다 ② `source_country`가 NULL인 기사는 `country: null` 그룹 ③ 그룹의 모든 `tone`이 NULL이면 `toneAvg: null` ④ **응답 어디에도 기사 본문이 없다**(SC-004 — 스키마에 컬럼조차 없다) ⑤ **업종 라벨 없는 토픽은 `404`** — 저장돼 있지만 열 수 없다(007 FR-014) ⑥ 시드의 `mock-jp-semi-1`(폴백 경로)과 `mock-de-auto-1`(직접 매핑) 둘 다 검증

### Implementation for User Story 3

- [X] T051 [US3] `backend/src/main/java/com/penguinmilk/backend/topic/calc/ImpactedCompanies.java` — T049를 통과시킨다 ([data-model.md §3](data-model.md)). 거래 가능 = `market in {KR, US}`이고 `company` 테이블에 그 둘뿐이라 **열람 전용국 토픽의 대체 종목이 자동으로 거래 가능하다**
- [X] T052 [US3] `TopicQueryRepository`에 레포트 쿼리 추가 — 토픽 1건 + `topic_article`(발행국 포함) + `topic_keyword` + `topic_company`. 기사·키워드·종목을 **각각 한 번씩** 조회하고 서비스에서 조립한다(N+1 금지). ⚠️ **T022·T039와 같은 파일이라 셋은 직렬이다**
- [X] T053 [US3] `backend/src/main/java/com/penguinmilk/backend/topic/TopicReportService.java` — `articleGroups`는 `source_country`로 묶고 `tone` **산술 평균**만 낸다. **"국내는 낙관적" 같은 문장을 만들지 않는다** — 그룹핑과 평균은 데이터이지 서술이 아니다(FR-014 · US3 Acceptance 3). 제목·요약은 `topic.title`·`topic.summary`를 **읽기만** 한다(SC-005)
- [X] T054 [US3] `backend/src/main/java/com/penguinmilk/backend/topic/TopicReportController.java` — `GET /api/topics/{topicId}`. **`security: []` — 비로그인 열람(FR-018)**. 없는 토픽·라벨 없는 토픽은 `404`
- [X] T055 [P] [US3] `frontend/src/components/news/NewsArticleCard.tsx` — 제목·매체·발행시각·톤 + 원문 링크. **`target="_blank" rel="noopener noreferrer"`** 로 외부 새 탭. 카드 아래 `기사 전문은 원문 매체에서 확인하세요` 안내(FR-013). **본문을 펼치는 UI를 만들지 않는다** — 데이터가 없다
- [X] T056 [P] [US3] `frontend/src/components/news/ArticleGroup.tsx` — 발행국별 묶음 + 톤 평균. `country`가 `null`인 그룹의 라벨을 정한다(예: `발행국 미상`)
- [X] T057 [P] [US3] `frontend/src/components/news/AffectedStockChip.tsx` — 종목명 + 등락률, 클릭 시 `/stocks/{companyId}`(002)로. `representative: true`인 칩은 업종 대표임이 드러나야 한다 — **사용자가 직접 영향으로 오해하면 안 된다**(FR-016)
- [X] T058 [US3] `frontend/src/app/topics/[topicId]/page.tsx` 신설 — S3 레포트. **`/news/...`가 아니라 `/topics/...`다**(착수 전 확인 4). **주소만으로 열리는 것이 FR-017의 요구**다 — 002 차트 핀·관련 뉴스와 006 검색 결과가 이 경로로 들어온다. 배지·요약·기사 그룹·키워드·영향 종목을 **페이지가 직접 조립한다**(별도 `TopicReportView`를 두지 않는다 — `AGENTS.md §10`) (FR-012 · FR-017)
- [X] T059 [US3] 폴백 토픽 표시 — `fallback: true`이면 **요약 영역을 통째로 생략**하고 기사 카드만 보인다. `요약 없음` 같은 자리표시를 두지 않는다 — **오류처럼 보이면 안 된다**(FR-015)
- [X] T060 [US3] ⚠️ **[contracts/README.md §2](contracts/README.md) 정정 ① 반영 후 착수.** 레포트 조회 실패에 `AreaState` + `RetryCard`를 붙이고 **`404`(없는 토픽)와 화면을 다르게** 한다. 계약에 `503`이 없으면 `schema.d.ts`에 분기 타입이 없어 둘을 뭉개게 되고, 그러면 사용자가 다시 시도할 이유를 잃는다(001 FR-029)
- [X] T061 [US3] `frontend/src/components/shell/Header.tsx`의 `isActive`에 `/topics` 예외 추가 — 지금은 `href === "/" ? pathname === "/" : …`라 레포트에서 `뉴스` 탭의 **`aria-current="page"`가 사라진다.** ⚠️ **FR 근거가 없다** — FR-017(레포트 직접 진입)이 만든 부작용이고 요구는 `AGENTS.md §6`("활성 상태는 `aria-current`로도 알린다")에서 온다. 색이 아니라 접근성 표시가 빠지는 것이라 고친다. ⚠️ **001 셸 소유 파일이므로 고치기 전에 알린다**(`AGENTS.md` "AI 에게") — 거절되면 001 이슈로 넘긴다. `Header.test.tsx`에 회귀 테스트를 같이 넣는다
- [ ] T062 [US3] [quickstart.md §3](quickstart.md) 12항목 수동 통과. **항목 9(언어 모델 호출 0건)는 백엔드 로그와 네트워크로 확인한다**(SC-005)
  - 2026-09-02 — 자동 검증 통과: 백엔드 47 테스트, 프론트 lint 0·test 169·build(`/topics/[topicId]` 라우트).
    실물 `/api/topics/7` → 발행국 2그룹(kr·us)·톤 평균·영향 종목 2개·**본문 필드 0개**, `/api/topics/999999999` → 404.
    **브라우저 수동 12항목은 사람이 해야 한다.** 특히 항목 9(언어 모델 호출 0건)는 백엔드 로그·네트워크 확인이다.

**Checkpoint**: 뉴스 → 토픽 → 종목의 다리가 이어졌다. 서비스 정의가 완성된다

---

## Phase 6: User Story 4 — 로그인 없이 본다 (P2)

**Jira**: `S15P21E103-39` `[AU-06]` — ✅ **2026-09-02 제목 정정 완료**(`[NW-16]` → `[AU-06]`). NW-16은 과거 날짜 선택으로 2차 항목이다

**Goal**: 뉴스 페이지 전체가 로그인 없이 열린다. 헤더 우측에 검색 진입 아이콘.

**Independent Test**: 로그아웃 상태로 `/` → 국가 클릭 → 카드 → 레포트까지 로그인 요구 없이 도달.

- [X] T063 [P] [US4] `frontend/src/components/news/SearchEntryIcon.tsx` — 검색 진입 아이콘 (FR-019). lucide `Search`, `aria-label` 필수·아이콘은 `aria-hidden`(`AGENTS.md §6`). 목적지는 T043의 라우트 상수를 함께 쓴다. **최종 자리는 오늘 요약 줄 우측이다**(FR-019 정정) — US5의 T072가 흡수한다. US5 전에는 페이지 우측 상단에 임시로 둔다
- [X] T064 [P] [US4] `frontend/src/components/news/__tests__/NewsPage.test.tsx` — **실제로 일어난 일을 단언한다**(`AGENTS.md §9`): 비로그인 렌더에서 호출된 경로에 `/api/wallet`·`/api/users/me`가 **없다**. 렌더 결과를 보는 단언은 가드를 지워도 통과해서 회귀를 못 잡는다. 005는 보호 API를 부르지 않으므로 `auth:required`가 뜰 일이 없어야 한다(001 FR-007)
- [ ] T065 [US4] [quickstart.md §4](quickstart.md) 4항목 수동 통과 — 로그아웃 상태로 전 경로를 다시 밟는다(SC-008)
  - 2026-09-02 — 자동 검증 통과: `NewsPage.test.tsx` 4건 — **호출된 경로에 `/api/wallet`·`/api/users/*`가 없다**를
    직접 단언한다(렌더 결과를 보면 가드를 지워도 통과한다). **로그아웃 상태 브라우저 확인 4항목은 사람이 해야 한다.**

---

## Phase 7: User Story 5 — 첫 화면에서 오늘을 한눈에 본다 (P2)

**Jira**: `S15P21E103-131` `[NW-07~09]` — ✅ **2026-09-02 생성**(드리프트 D-9 해소). 착수 전 계약 추가 ②③④가 선행이다

**Jira**: 스토리 신설 필요 — `[NW-07] 첫 화면에서 오늘을 한눈에 본다` (에픽 `S15P21E103-5` 하위). 이 스펙 동기화는 `S15P21E103-119`

**Goal**: 지구본 위 요약 한 줄과 좌우 카드 셋(업종별 토픽 통계 · 오늘의 겹침 · 급증 키워드). 데이터가 없는 카드는 통째로 사라지고, 지구본은 여전히 화면에서 가장 크다.

**Independent Test**: 요약 줄 세 숫자가 집계와 맞는지 → 업종 행 호버 시 해당 국가 마커만 밝아지는지 → 겹침 행·키워드 칩이 각각 종목 상세·검색으로 가는지 → 데이터를 비우면 카드가 **통째로 사라지는지**. **US1~US4 없이도 백엔드는 독립 검증된다.**

> ⚠️ **이 단계 전체가 001 계약 추가 ②③④를 기다린다** — [contracts/README.md §3](contracts/README.md). 계약 없이 만들면 `schema.d.ts`에 타입이 없어 손으로 쓴 인터페이스를 두게 되고(`AGENTS.md §0` 위반), 계약이 다르게 확정되면 전부 고쳐야 한다.

### Tests for User Story 5 ⚠️ 먼저 쓰고 실패시킨다

- [X] T066 [P] [US5] `backend/src/test/java/com/penguinmilk/backend/topic/NewsGlobeControllerTest.java`에 `industries[]` 검증 추가 — ① **건수 내림차순** ② **0건 업종은 담기지 않는다**(화면이 안 그리므로) ③ `countries[]`에 **그 업종 토픽이 실제로 있는 국가만** 들어간다(FR-023 호버 강조의 근거) ④ `industries.length`가 FR-022의 `K업종`과 같다
- [X] T067 [P] [US5] `backend/src/test/java/com/penguinmilk/backend/topic/NewsOverlapControllerTest.java` — ① 겹침이 없으면 `items: []`(화면이 카드를 숨긴다, FR-026) ② **`volumeRatio`가 002 `VolumeRatio`와 같은 값**이다 — 같은 날 같은 종목을 첫 화면과 종목 상세가 다르게 말하면 SC-010이 깨진다 ③ 최대 3건

### Implementation for User Story 5

- [X] T068 [US5] `TopicQueryRepository`에 **업종 × 국가** 집계 쿼리 추가 + `NewsGlobeService`가 `industries[]`를 채운다 (FR-022·FR-023). ⚠️ **T022·T039·T052와 같은 파일이라 직렬이다**
- [X] T069 [P] [US5] `backend/src/main/java/com/penguinmilk/backend/topic/NewsOverlapService.java` · `NewsOverlapController.java` — `GET /api/news/overlaps` (FR-024). **판정은 002 `company/calc/VolumeRatio`를 부른다.** 배수 기준(2배)을 여기서 다시 쓰지 않는다 — 두 벌이 되는 순간 SC-010이 깨진다
- [X] T070 [P] [US5] `backend/src/main/java/com/penguinmilk/backend/keyword/TrendingKeywordController.java` — `GET /api/keywords/trending` **최소 구현** (FR-025). ⚠️ **`keyword/` 패키지는 006 소유다** — 005는 `keyword_daily` 최근 7일 대비 90일 평균 쿼리만 넣고 006이 착수하며 확장한다(001 `-9`가 `/api/companies` 최소 구현을 만들고 002가 확장한 방식). **`topic/` 안에 숨기지 않는다** — 006이 못 찾아 같은 쿼리를 다시 짠다
  - 2026-09-02 — ⚠️ **`keyword/` 대신 기존 `search/` 패키지에 넣었다.** `contracts/README.md`가 그 지시를 쓸 때는
    006이 착수 전이었는데, 지금은 `SearchRepository`·`SearchService`가 이미 `keyword_daily`를 읽는다.
    패키지를 새로 파면 006의 소유가 둘로 갈린다. `KeywordChip`도 002 `CompanyTopicService` 것을 재사용했다.
- [X] T071 [P] [US5] `frontend/src/api/news.ts`·`frontend/src/lib/news.ts`에 `useNewsOverlaps()`·`useTrendingKeywords()` 추가 + `qk`에 키 둘 추가. **업종 통계는 `useNewsGlobe()`가 이미 실어 온다** — 따로 조회하면 툴팁 건수와 카드 건수가 어긋난다
- [X] T072 [US5] `frontend/src/components/news/TodaySummaryRow.tsx` — `오늘 토픽 N건 · M개국 · K업종` + 갱신 시각 (FR-022). **숫자만 `num`**, 나머지는 `ink-dim`. **T063의 검색 아이콘을 여기로 흡수한다**(FR-019 정정). 히어로 문구를 두지 않는다
- [X] T073 [P] [US5] `frontend/src/components/news/InsightCardHeader.tsx` — 카드 3장의 **유일한** 헤더. 제목 + 힌트 한 토막(`오늘 24건`·`오늘`·`최근 7일`). **카드마다 다른 제목 스타일·아이콘을 두지 않는다** — 카드가 지구본과 경쟁하지 않게 하는 장치다(`screens.md §5 S1` ③ · FR-027)
- [X] T074 [US5] `frontend/src/components/news/IndustryStatCard.tsx` — 업종명·비율 바·건수, 건수 내림차순, 바 길이는 최다 업종 대비 비율 (FR-023). **호버 → `store.highlightedIndustry`를 세워 `render.ts`가 그 업종 토픽이 있는 국가 마커만 밝게 그린다.** 클릭 → 스크리너(002)의 그 업종
- [X] T075 [P] [US5] `frontend/src/components/news/OverlapCard.tsx` — 티커·등락률·`거래량 N× · 뉴스 N건`, 클릭 → 종목 상세 (FR-024)
- [X] T076 [P] [US5] `frontend/src/components/news/TrendingKeywordCard.tsx` — 급증 키워드 상위 5를 `KeywordChip`(T043)으로 wrap, 클릭 → 검색 (FR-025). **칩 컴포넌트를 새로 만들지 않는다**
- [X] T077 [US5] `frontend/src/app/page.tsx`에 좌우 열 배치 — 데스크톱 각 300px, 모바일 전폭 (`screens.md §5 S1`). **① 데이터 0건인 카드는 통째로 숨긴다**(FR-026 · SC-009) — `AreaState`의 `empty`가 아니라 **렌더 자체를 건너뛴다**. `0건`·빈 카드 금지 ② 오늘 토픽이 0건인 날에만 첫 방문 안내 ③ **카드 그림자는 2단**(패널·다이얼로그는 4단), **카드 안에 카드를 두지 않는다** — 지구본이 1급을 지킨다(FR-027)
- [ ] T078 [US5] [quickstart.md §5](quickstart.md) US5 시나리오 통과
  - 2026-09-02 — 자동 검증 통과: 백엔드 전체 테스트, 프론트 lint 0·test 173·build.
    실물 `/api/news/globe` industries(semiconductor 1건·us) · `/api/news/overlaps` 0건(빈 배열)
    · `/api/keywords/trending` → `관세`. **브라우저 수동 확인은 사람이 해야 한다** —
    특히 업종 행 호버 시 국가 마커 강조는 눈으로만 판정된다.

**Checkpoint**: 첫 화면이 `screens.md §5 S1`과 일치한다

---

## Phase 8: Polish & Cross-Cutting Concerns

- [X] T079 [P] SC-001 계측 — `?perf=1`로 **국가 클릭 → 패널 표시 p95 1초 이내** 확인. 넘으면 국가 호버 시 `queryClient.prefetchQuery(qk.newsTopics(code))`를 건다. 상시 계측하지 않는다(`screens.md §3` 구현 메모)
  - 2026-09-02 — 계측 추가(`markPanelClick`/`markPanelReady`, `?perf=1`). **서버 지연 실측: globe 18ms · topics 17ms
    (5회 평균, 최대 36ms) — 1000ms 예산의 4%다.** 나머지는 렌더·회전 애니메이션이고, 그래서
    **`prefetchQuery`를 걸지 않았다** — 호버만 해도 5개국을 전부 받게 되는데 실측이 예산 안이면 순수한 낭비다.
    브라우저 p95는 사람이 `?perf=1`로 확인한다.
- [X] T080 [P] 지구본 자산 실측 — `countries-110m.json`·`d3-geo`·`topojson-client`의 전송 크기와 첫 페인트 영향([R-01](research.md) 후속). **배경 지구본이 22개 화면에 깔리므로 이 비용은 전 화면 비용이다**(FR-028). 결과를 `frontend/public/geo/README.md`에 적는다
  - 2026-09-02 — 실측 완료, `frontend/public/geo/README.md`에 기록. 지형 107,762B → **gzip 38,428B**,
    뉴스 페이지 First Load JS 134kB. 번들에 넣지 않아 LCP 경로 밖이다.
- [ ] T081 [P] SC-003 육안 검사 — 표시되는 모든 토픽 카드에 업종·방향·영향 배지가 있고 **국가색과 의미색이 섞인 자리가 0건**인지. `screens.md §2-3`이 미국 orange / 일본 amber의 AA 경계를 경고했으므로 국기·국가명 병기도 함께 본다
- [X] T082 [P] 용어 점검 — `frontend/src/app/page.tsx` · `frontend/src/app/topics/` · `frontend/src/components/news/`와 `backend/.../topic/`·`backend/.../keyword/`를 훑는다. ① 도메인 `토픽`만 쓰고 `Kafka`·`카프카`가 없다 ② **`glossary.md §8` 금지어 7개 전체**를 본다 — `담론`(→토픽) · `뉴비`(→초보 투자자) · `밈`(→컷인) · `모드`(→기능) · `예약 주문` · `$10,000`·`달러 지갑`(→₩10,000,000·원화 지갑) · **`지표 카드 3장`(→참고 지표 스트립)**. ⚠️ 마지막 것은 US5 카드 셋을 부를 때 실수하기 쉽다 — 그 금지어는 **S5의 3급 재무 지표**를 가리키므로 US5 카드에는 해당하지 않지만, 문구로 쓰지는 않는다 ③ 과거 날짜 UI가 없다(FR-020) (FR-021 · 헌법 VIII)
  - 2026-09-02 — 기계 점검 통과. 43파일 · **금지어 9종 0건**(Kafka·담론·뉴비·밈·모드·예약 주문·
    달러 지갑·지표 카드·과거 날짜 UI). `store.ts`가 `mode` 대신 `placement`를 쓴 것이 여기서 확인된다.
- [X] T083 저장소 루트에서 `./gradlew test`, `frontend/`에서 `pnpm lint && pnpm test` 전체 통과. **`backend/src/test/.../arch/ConstitutionArchTest.java`(T011)와 `backend/src/test/.../contract/NewsContractTest.java`(T010)가 초록인지 확인한다**
  - 2026-09-02 — **백엔드 512 tests · 0 fail**(73 클래스), 프론트 lint 0 · test 173 · build 9 routes.
    T083이 지목한 둘: `ConstitutionArchTest` 7 ✅ · `NewsContractTest` 2 ✅.
- [ ] T084 [quickstart.md §6](quickstart.md) 전역 확인 6항목 통과
- [ ] T085 SC-002 사용성 확인 — **처음 보는 사람 5명 이상**에게 `/`만 주고 아무 안내 없이 관찰한다. **첫 방문 30초 안에 국가를 골라 토픽 카드를 연 비율 90% 이상**이면 통과. 미달이면 무엇에서 멈췄는지(지구본이 조작 가능해 보이지 않음 / 어느 나라가 눌리는지 모름 / 툴팁을 못 봄)를 적어 `spec.md` 개선 근거로 남긴다. ⚠️ **`spec.md`가 측정 방법·표본 수를 정하지 않았다** — 위 5명은 이 태스크가 정한 값이고 docs MR에서 확정한다 (SC-002)

---

## Dependencies

```text
Phase 1 (T001~T006)  ─┐
                      ├─→ Phase 2 (T007~T020) ─→ US1 (T021~T035) ─→ US2 (T036~T048) ─→ US3 (T049~T062)
                      │                                    │                │                 │
                      └────────────────────────────────────┴────────────────┴────→ US4 (T063~T065)
                                                                                          │
                                                        계약 추가 ②③④ ─→ US5 (T066~T078) ←┘
                                                                                          │
                                                                            Polish (T079~T085)
```

### 같은 파일을 고치는 태스크 (병렬 금지)

| 파일 | 태스크 | 순서 |
| --- | --- | --- |
| `topic/TopicQueryRepository.java` | T007(신설) → **T022 → T039 → T052 → T068** | 스토리 넷이 각자 쿼리를 더한다. **직렬** |
| `frontend/src/app/page.tsx` | T026 → T032 → **T077** | US5가 좌우 열을 더한다 |
| `frontend/src/lib/globe/render.ts` | T028 → **T074**(업종 호버 강조) | 같은 렌더러 |
| `frontend/src/api/news.ts` · `lib/news.ts` | T012·T013 → **T071** | US5가 훅 둘을 더한다 |
| `frontend/src/app/globals.css` | T005(키프레임) → T025(별 배경) | 단계가 달라 충돌하지 않는다 |
| `frontend/src/app/page.tsx` | T026 → T032 | 둘 다 US1, `[P]` 아님 |
| `frontend/src/lib/globe/engine.ts` | T020 → T033 | 단계가 다르다 |

### 스토리 사이 의존

| 스토리 | 의존 | 왜 |
| --- | --- | --- |
| US1 | Phase 2 | 지구본 순수 로직과 날짜 결정 |
| US2 | **US1** | 국가 클릭이 US1의 히트 테스트에서 나온다. 백엔드(T036~T041)는 **US1과 병렬 가능** |
| US3 | US2 | 카드 클릭이 진입점. 다만 `/topics/{id}` 직접 진입은 US2 없이도 된다 — **백엔드(T049~T054)와 컴포넌트(T055~T057)는 US1·US2와 병렬 가능** |
| US4 | US1~US3 | 셋을 로그아웃 상태로 다시 밟는 검증이다. T063·T064는 US1 직후 가능 |
| **US5** | **계약 추가 ②③④** + US1(지구본 렌더·`store`) | 화면은 US1의 지구본 옆에 붙고 호버 강조가 `render.ts`를 건드린다. **백엔드 T066~T070은 US1~US4와 무관하게 병렬** — 계약만 오면 된다 |

### 외부 차단

| 태스크 | 막는 것 | 해제 조건 |
| --- | --- | --- |
| **T066~T078 (US5 전체)** | 첫 화면 카드 셋 | **001 계약 추가 ②③④** 머지 — [contracts/README.md §3](contracts/README.md) |
| T060 | 레포트 조회 실패 처리 | 001 계약 정정 ①(`503`) 머지 |
| T035 · T048 · T078 | 수동 확인의 정상 경로 | 시드에 `current_date` 토픽 |
| T061 | 헤더 탭 활성 | 001 셸 소유자 승인 |
| T070 | `/api/keywords/trending` | **006 소유 패키지에 005가 최소 구현을 넣는 것**에 대한 006 오너 동의 |

---

## Parallel Execution Examples

**Phase 1** — T002~T006이 전부 `[P]`다. T001(백엔드 디렉터리)만 따로.

**Phase 2** — 백엔드(T007·T008·T010·T011)와 프론트(T012~T015·T017)가 서로 다른 트리라 **동시에** 간다. 순서가 걸리는 것은 T008→T009, T015→T016, T017→T018, T019→T020뿐.

**US1** — 백엔드 T021~T024와 프론트 T025~T031이 병렬. 프론트 안에서도 `[P]`인 T029·T030·T031은 서로 다른 파일이라 동시에 만든다.

**스토리 간** — 사람이 둘 이상이면 프론트가 US1을 그리는 동안 백엔드가 세 스토리를 앞서 만들 수 있다. ⚠️ **단 완전히 독립은 아니다**: `T022`·`T039`·`T052`가 **같은 `TopicQueryRepository.java`** 를 고치므로 이 셋은 직렬이다. 나머지(`T023`·`T024` / `T038`·`T040`·`T041` / `T051`·`T053`·`T054`)와 테스트(`T021`·`T036`·`T037`·`T049`·`T050`)는 파일이 달라 병렬로 간다. **리포지터리 쿼리 3건을 한 사람이 몰아서 먼저 끝내면** 나머지가 전부 열린다.

---

## Implementation Strategy

### MVP는 US1이다

**Phase 1 + Phase 2 + US1**(T001~T035)이면 지구본이 돌고 5개국을 고를 수 있다. 이것만으로 데모가 된다 — 서비스의 첫인상이 이 화면이다.

### 증분 전달

| 단계 | 얻는 것 |
| --- | --- |
| Phase 1~2 + US1 | 지구본이 돈다. 나라를 고를 수 있다 |
| + US2 | 오늘의 토픽이 온다. **국가 × 업종 = 일 30건이 소비되기 시작한다** |
| + US3 | 뉴스 → 종목의 다리가 이어진다. **서비스 정의가 완성된다** |
| + US4 | 가입 전 체험 경로가 열린다 |
| + Polish | 성능·용어·색 축 검증 |

### 먼저 정해야 진행이 빨라지는 것 2개

1. **시드에 `current_date` 토픽** — 없으면 US1·US2의 수동 확인이 계속 미뤄진다. Phase 1과 **동시에** 요청해 두는 게 낫다.
2. **드리프트 docs MR 범위** — D-1·D-5만 먼저 넣을지, D-2~D-4까지 갈지. 후자면 계약 변경이 따라오므로 **US1이 끝나기 전에** 정해야 한 번에 간다.

---

## Format Validation

- 총 **85개** 태스크, 전부 `- [ ] T0NN [P?] [Story?] 설명 + 파일 경로` 형식
- Setup(T001~T006) · Foundational(T007~T020)에 스토리 라벨 없음 ✅
- US1(T021~T035) · US2(T036~T048) · US3(T049~T062) · US4(T063~T065) · **US5(T066~T078)** 에 전부 스토리 라벨 있음 ✅
- Polish(T079~T085)에 스토리 라벨 없음 ✅
- `[P]` 표시는 서로 다른 파일이고 미완 태스크에 의존하지 않는 것에만 붙였다 ✅ — 같은 파일을 고치는 조합은 위 Dependencies 표에 따로 적었다
- **검증 태스크(T035·T048·T062·T065·T078·T083·T084·T085)는 코드 파일 대신 `quickstart.md` 절 번호와 실행 위치를 경로로 삼는다** — 산출물이 파일이 아니라 통과 여부다

### 요구사항 커버리지

**FR-001~028 28/28 · SC-001~010 10/10.**

- `/speckit-analyze`(2026-09-02) 지적 반영 — FR-004 호버 어포던스는 T028, SC-002는 T085, `focus.ts` 테스트는 T046이 맡는다.
- `screens.md` 동기화 반영 — FR-022~FR-027은 **US5**(T066~T078), FR-028 배경 지구본은 **T005+T020**이 맡는다(엔진이 이미 재부모화를 하므로 전역 초기화와 배경 클래스만 더한다).
