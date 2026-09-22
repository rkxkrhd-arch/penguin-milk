# Tasks: 펭귄밀크 주식 페이지 (002-stock-page)

**Input**: Design documents from `/specs/002-stock-page/`

**Prerequisites**: [plan.md](plan.md) · [spec.md](spec.md) · [research.md](research.md) · [data-model.md](data-model.md) · [contracts/README.md](contracts/README.md) · [quickstart.md](quickstart.md)

**Tests**: 포함한다. 헌법 IX가 돈 경로 테스트 선행을 요구하는데 002는 돈 경로가 아니다 — 다만 [plan.md](plan.md) Constitution Check IX와 [data-model.md §2](data-model.md)가 **파생 값 5종의 단위 테스트 선행**을 명시했다. 이 값들이 틀리면 SC-005·FR-011이 조용히 깨진다. UI는 [quickstart.md](quickstart.md) 수동 시나리오로 대체한다.

**Organization**: 스토리별로 묶었다. `implement`는 스토리 단위로 돈다(런북 §5-3) — 이슈 브랜치 하나 = 스토리 하나.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 병렬 가능 (다른 파일, 미완 태스크에 의존 없음)
- **[Story]**: US1~US4 — Jira `-22`·`-23`·`-24`·`-25`에 대응
- 경로는 정확히 적는다

## Path Conventions

- Backend: `backend/src/main/java/com/penguinmilk/backend/` · 테스트 `backend/src/test/java/com/penguinmilk/backend/`
- Frontend: `frontend/src/`

## ⚠️ 착수 전 확인 — 이 셋이 없으면 시작하지 않는다

| | 무엇 | 상태 (2026-09-01 재확인) |
| --- | --- | --- |
| 1 | ~~`S15P21E103-9`가 `dev`에 머지~~ | ✅ **전부 머지됨** — 프론트 골격이 Next.js 15 + React 19로 교체됐고(`5cbb1ae`), `src/api/schema.d.ts`·`src/api/client.ts`·라우트 둘이 다 있다. Jira `-9`는 **완료**. **화면 태스크 차단이 풀렸다** |
| 2 | ~~`S15P21E103-101` 머지~~ | ✅ **머지됨** (`e421719`). `topic_company` 있음 → `T032` 해제 |
| 3 | ~~계약 정정 2건~~ | ✅ **반영됨** (`-9` `d912955`) — `Metric.industryCount` 추가, `priceKrw` nullable(006 `SearchResult`까지). **`T028`·`T054` 해제** |

> ⚠️ **패키지 경로**: 001이 `com.penguinmilk.**backend**.company`를 쓴다(`CompanyRepository`·`DailyPriceRepository`·`CompanyController` 존재). 이 문서의 경로는 그에 맞췄다. `T001`은 새 패키지를 만드는 게 아니라 **기존 `company/` 밑에 `calc/`를 더하는 것**이다.
>
> ⚠️ **`metric_help` 시드 문구가 `spec/screens.md §5`와 다르다** — `-9` `seed/R__005_financial.sql`이 7행을 새로 썼고, `caveat` 값이 7개 다 `"다만 …"`으로 시작해 화면 `다만` 라벨과 중복된다. 001에 정정 요청함. `T053`(툴팁 컴포넌트) 착수 전 확인.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: 002가 쓸 자리를 만든다. `-9`가 만든 구조 위에 얹는다.

- [X] T001 `backend/src/main/java/com/penguinmilk/backend/company/` 패키지와 하위 `calc/` 디렉터리 생성 (plan.md Structure Decision)
- [X] T002 [P] `frontend/src/app/stocks/` · `frontend/src/components/stock/` 디렉터리 생성 — `app/stocks/`는 `-9`가, `components/stock/`은 `AreaState.tsx`(T011)가 들어가며 생겼다. **git은 빈 디렉터리를 커밋하지 않으므로 이 태스크는 파일이 들어갈 때 충족된다**
- [X] T003 [P] `frontend/package.json`의 `gen:api` 스크립트를 실행해 `frontend/src/api/schema.d.ts` 재생성. ⚠️ **경로는 001이 정한 `src/api/`다** — 001 `T033`이 `openapi-typescript … -o src/api/schema.d.ts`로 스크립트를 박아둔다. 002가 `src/lib/api/`를 쓰면 001 `client.ts`와 서로 못 찾는다. **2026-09-01 확인 — 재생성해 대조한 결과 계약과 내용이 이미 일치한다.** 커밋된 파일은 CRLF고 `gen:api` 산출물은 LF라 다시 돌리면 전체 줄이 diff로 뜬다 — 계약이 바뀔 때만 돌린다
- [X] T004 [P] ~~`frontend/package.json`에 prism 목 서버 스크립트 추가 — `mock:api`~~ **넣지 않기로 결정 (2026-09-01)**. R-04이 이 스크립트의 존재 이유를 *"`-9` 머지 전 정적 컴포넌트 개발용"*으로 못박았고, **`-9`가 머지되면서 그 전제가 사라졌다** — 002 소유 API 5개 중 `/companies`·`/{id}`·`/chart`·`/topics`가 실제로 돈다. 쓰지 않을 `@stoplight/prism-cli` 의존성을 남기지 않는다(헌법 V). 007 전에 목이 다시 필요해지면 `quickstart.md §0`에 있는 `npx @stoplight/prism-cli` 한 줄로 충분하다

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: 스토리 넷이 전부 쓰는 것. **여기가 끝나야 어떤 스토리도 시작할 수 있다.**

**⚠️ CRITICAL**: T005~T007은 US1·US2·US3가 모두 의존한다.

- [X] T005 `backend/src/main/java/com/penguinmilk/backend/company/calc/PriceWindow.java` — 차트 한 화면을 만드는 단일 진입점 `build(Collection<Candle>, Range)` (data-model.md §1). 표시 구간 + **선행 60거래일**을 읽어 정렬·계산 후 잘라낸다. 셋을 한 번에 하는 이유는 나눠두면 순서를 틀릴 수 있어서다 — `findRecent`가 내림차순이라 그대로 넘기면 가장 오래된 구간이 나오고, 자르고 계산하면 표시 첫 20봉의 급증 표시가 사라진다
- [X] T006 [P] `backend/src/test/java/com/penguinmilk/backend/company/calc/VolumeRatioTest.java` — **먼저 실패시킨다.** 자기 제외 20거래일 평균, 20일 미만 null, `spike = ratio >= 2` 경계값
- [X] T007 `backend/src/main/java/com/penguinmilk/backend/company/calc/VolumeRatio.java` — T006을 통과시킨다 (data-model.md §2-2). **US1 급증 강조 · US2 겹침 판정 · US3 카드 배수가 전부 이 함수를 쓴다**
- [X] T008 [P] `backend/src/test/java/com/penguinmilk/backend/contract/CompanyContractTest.java` 신설 — 002 소유 경로 5개를 계약과 대조 (contracts/README.md §1). 비교 규칙은 `contract/ContractDocs.java`로 새로 빼고 소유 목록만 스펙별 테스트가 갖는다. **001 `OpenApiDiffTest`는 건드리지 않았다** — 그 파일 `OWNED` 상수가 "001 소유 전체"라 002를 밀어넣으면 소유가 뒤섞인다
- [X] T009 [P] `frontend/src/api/stocks.ts` — 001 `src/api/client.ts` 위에 002 경로 5개 타입 바인딩. **`/api/fx/usdkrw`·`/api/quotes`를 직접 호출하지 않는다**(헌법 III). 훅은 `frontend/src/lib/stocks.ts`로 따로 뺐다 — AGENTS.md §4가 *"화면 컴포넌트에서 `api.get`을 직접 부르지 않는다"*, §10이 *"`api/`는 HTTP 래퍼, `lib/`는 훅"*으로 정해 놨다. **영역마다 훅이 따로인 것이 FR-028의 조건**이다(한 영역만 실패). `qk.companyTopics`에 기간 인자를 더했다(001 소유 `lib/queryKeys.ts`) — 없으면 `3M` 캐시가 `1Y` 탭에 그대로 나와 뉴스·캡션이 차트와 어긋난다(FR-015)
- [X] T010 [P] `frontend/src/app/stocks/page.tsx` · `frontend/src/app/stocks/[companyId]/page.tsx` 라우트 껍데기와 로딩 스켈레톤 (차트는 격자 먼저 — FR-028). 상세는 배치·스켈레톤을 `components/stock/StockDetailShell.tsx`(서버 컴포넌트)가 갖고, 라우트는 `companyId` 검증만 한다(정수 아니면 404 — 계약 `CompanyId`가 정수다). **격자에는 `animate-pulse`를 걸지 않았다** — 축은 로딩이 끝나도 남는 것이라 깜빡이면 안 끝난 것처럼 보인다. 스크리너 본문 표는 `-9` 잔존물로 남기고(그 완료 조건이 *"48종목"*이다) 데이터 계층만 `useEffect`+`useState` → `useScreener()`로 옮겼다 — T044·T045·T046이 표째 교체한다
- [X] T011 [P] `frontend/src/components/stock/AreaState.tsx` — 영역별 상태 3종: 스켈레톤 / **오류** / 빈 상태. **한 영역이 실패해도 나머지는 정상**(FR-028). ⚠️ **오류 상태는 002가 만들지 않는다** — 001 `T060`(`-19`)의 `components/shell/RetryCard.tsx`를 감싸기만 한다. 001 태스크에 *"002~006이 공유 조회 실패 시 이 컴포넌트만 쓴다(FR-029)"*로 못 박혀 있다. `일시적으로 불러올 수 없습니다 · 다시 시도` 문구를 002가 다시 쓰면 헌법 I 위반이고 문구 변경 시 두 곳을 고쳐야 한다. ✅ **`-19`가 머지돼 스텁 없이 실물을 감쌌다.** `__tests__/AreaState.test.tsx`로 가드를 잠갔다(태스크 목록에 없던 추가) — 문구를 하드코딩하지 않고 `RETRY_MESSAGE` 상수를 단언하므로 누가 `AreaState`에 문구를 직접 타이핑하면 깨진다. 순서를 일부러 뒤집어 그 테스트만 빨개지는 것을 확인했다(AGENTS.md §9)
- [X] T012 [P] `backend/src/test/java/com/penguinmilk/backend/company/CompanyArchTest.java` 신설 — ① 헌법 III(fx 원천 직접 접근 금지)을 `company` 패키지에 한정해 **다시 건다.** 001 `ConstitutionArchTest`가 `backend` 전체에 같은 규칙을 걸어두었지만 그 범위가 좁아지면 002가 조용히 보호를 잃는다 ② 002 plan의 구조 결정을 잠근다 — `calc/`는 스프링·JPA·리포지터리에 의존하지 않는다

**Checkpoint**: 파생 값 공용 함수와 화면 껍데기가 섰다 — 스토리 넷을 병렬로 시작할 수 있다

---

## Phase 3: User Story 1 — 종목 상세: 먼저 봐야 할 것이 크게 보인다 (P1) 🎯 MVP

**Jira**: `S15P21E103-22` `[ST-11]`

**Goal**: 종목을 열면 현재가가 가장 큰 숫자로, 화면 40%의 차트에 가격 라인·MA20/60·거래량 막대·20일 평균선이 그려지고 급증일이 강조된다. 미국 종목은 원화 주·달러 보조 + 기준환율 + `15분 지연`.

**Independent Test**: 목 시세로 종목 하나를 열어 현재가가 가장 큰 숫자인지, 차트 4요소가 그려지는지, 기간 탭 5개가 도는지 확인. **뉴스·재무 없이 완결된다.**

### Tests for User Story 1 ⚠️ 먼저 쓰고 실패시킨다

- [X] T013 [P] [US1] `backend/src/test/java/com/penguinmilk/backend/company/calc/MovingAverageTest.java` — 자기 포함 20/60, 선행 부족 시 null (data-model.md §2-1)
- [X] T014 [P] [US1] `backend/src/test/java/com/penguinmilk/backend/company/calc/Week52PositionTest.java` — 종가 기준 max/min, 자료 없으면 null
- [X] T015 [P] [US1] `backend/src/test/java/com/penguinmilk/backend/company/ChartControllerTest.java` — Testcontainers 통합. `3M` 요청 시 표시 구간이 **최근 62봉**인지(가장 오래된 구간이 아니라), 거래량 기준선이 표시 전 구간에 있는지, 상장 60일 미만이면 ma60이 전 구간 null인지. ⚠️ **"첫 봉부터 ma60"은 seed로 검증할 수 없다** — seed가 90거래일뿐이라 3M(122 요청)에서 앞 31봉의 ma60이 비는 것이 정상이다. 122봉 이상 있는 종목에서만 성립하므로 007 이후로 미룬다
- [X] T016 [P] [US1] `backend/src/test/java/com/penguinmilk/backend/company/CompanyDetailControllerTest.java` — 미국은 `fx` 있고 국내는 null, `delayedMinutes` 15/0

### Implementation for User Story 1

- [X] T017 [P] [US1] `backend/src/main/java/com/penguinmilk/backend/company/calc/MovingAverage.java`
- [X] T018 [P] [US1] `backend/src/main/java/com/penguinmilk/backend/company/calc/Week52Position.java`
- [X] T019 [US1] `backend/src/main/java/com/penguinmilk/backend/company/ChartService.java` — `DailyPriceRepository.findRecent(id, PriceWindow.fetchSize(range))` → `DailyPrice`를 `PriceWindow.Candle`로 매핑 → `PriceWindow.build`. **순서·정렬은 build가 책임진다**(T005). 여기서 할 일은 조회와 매핑, 그리고 T017 이동평균을 `Bar`에 붙이는 것 (FR-009~011)
- [X] T020 [US1] `backend/src/main/java/com/penguinmilk/backend/company/ChartController.java` — `GET /api/companies/{companyId}/chart`
- [X] T021 [US1] `backend/src/main/java/com/penguinmilk/backend/company/CompanyDetailService.java` — `priceKrw`는 **001 `FxGate.getUsdKrwRate()` 하나만** 호출 (헌법 III). T018로 `week52`
- [X] T022 [US1] `backend/src/main/java/com/penguinmilk/backend/company/CompanyDetailController.java` — `GET /api/companies/{companyId}`. **`CompanyQueryController`가 아니다** — `GET /api/companies`(목록)는 001 `CompanyController`가 갖고 있고 T043이 그쪽을 확장한다
- [X] T023 [P] [US1] `frontend/src/components/stock/PriceHeader.tsx` — 원화 최대 크기, 달러 위에 작게, **등락률 `%`만**(FR-008), `DualCurrency`·`Week52` 포함. ⚠️ **지연 배지와 기준환율 줄은 002가 만들지 않는다** — 001 `T061`(`-19`)의 `components/shell/DelayedBadge.tsx`(`15분 지연`)와 001 `T055`(`-18`)의 `components/shell/FxRateLabel.tsx`(`기준환율 x,xxx.xx · 고시 HH:MM`)를 **삽입**한다. 001 태스크에 각각 *"현재가 근처, 002가 삽입"* · *"002·004가 그 화면에 삽입"*으로 적혀 있다. 이름이 `DelayBadge`가 아니라 **`DelayedBadge`**다. 그전에는 임시 스텁 (FR-008) ✅ **2026-09-02 구현.** `DelayedBadge`·`FxRateLabel` 실물을 삽입했다(스텁 없음). 미국/국내 분기는 `currency`가 아니라 **`fx !== null`**로 한다 — 계약이 *"미국 종목만. 국내는 null"*로 못박았고, 통화가 늘면 둘이 갈린다. `h1`이 `StockDetailShell`에서 여기로 왔다 — **조회 중·실패에도 `h1`을 내보낸다**(로딩일 때만 제목이 사라지면 스크린리더에서 제목 없는 페이지가 된다). 업종 칩 라벨은 신규 `lib/industry.ts`가 소유한다(계약 enum 6개와 1:1, T044 업종 탭이 같은 말을 써야 한다). 코드리뷰 반영 2건 — ① **등락률 색·부호를 반올림한 값으로 판정한다**: 원본으로 하면 `-0.004`가 `-0.00%`라고 쓰인 채 분홍으로 칠해진다 ② `industryLabel`이 `Object.hasOwn`을 쓴다: `??`만으로는 `constructor` 같은 프로토타입 키가 함수를 돌려주고 폴백이 발동하지 않아 **빈 칩**이 된다
- [X] T024 [P] [US1] `frontend/src/components/stock/RangeTabs.tsx` — `2W/1M/3M/6M/1Y`, 기본 `3M` ✅ **2026-09-02 구현.** `aria-current`가 아니라 **`aria-pressed`**다 — 내비게이션이 아니라 같은 화면을 다시 그리는 토글이고, `role="tab"`은 `tabpanel`·`aria-controls` 짝을 요구하는데 차트는 별도 패널이 아니다. 활성 배경 `neon-blue` + **흰 글자**(검정은 2.33:1로 AA 미달, §2-9) ➕ **2026-09-22 `2W` 추가.** 탭 배열과 계약 enum(`ChartRange`)·백엔드 `PriceWindow.Range`가 **같은 순서**를 쓴다 — 어긋나면 400 응답의 `allowed: …`가 화면 탭과 다르게 읽힌다. 처음에는 `1W`(5봉)였는데 화면에서 거래량 막대가 논리 폭의 14%까지 벌어져 블록으로 읽혀 두 주(10봉)로 넓혔다 — `VolumeChart`의 막대 폭이 봉 수에 반비례한다
- [X] T025 [US1] `frontend/src/components/stock/PriceChart.tsx` — **커스텀 SVG**(research.md R-01). 가격 라인(상승 emerald·하락 pink) + MA20 실선 + MA60 dash. `ma`가 null인 구간은 **선을 끊지 않고 그리지 않는다** ✅ **2026-09-02 구현.** 좌표 계산은 신규 `chartScale.ts`가 갖고 T026과 공유한다. 고정 `viewBox`(1000×256) + `preserveAspectRatio="none"` + 각 선 `vectorEffect="non-scaling-stroke"` — 컨테이너 폭을 재려면 `ResizeObserver`가 필요하고 그러면 하이드레이션이 어긋난다(AGENTS.md §8). **격자를 차트 안에도 그린다**(스켈레톤과 같은 5줄·30%) — 없으면 도착할 때 격자가 사라졌다 나타나며 껌뻑인다. 라인 색은 **표시 구간 첫 종가 대비 마지막 종가**이고 헤더 등락률(전일 대비)과 다른 축이다. **그리지 않은 선은 범례에도 없다**. 격자는 신규 `ChartGrid.tsx`가 소유한다(코드리뷰 반영) — 실물·스켈레톤이 같은 컴포넌트를 지나므로 줄 수·불투명도가 갈릴 수 없다. **보합(첫=마지막 종가)은 `ink-dim`·`구간 보합`이다** — `>=`로 상승에 묶으면 움직이지 않은 것을 올랐다고 말한다. §2-4에 보합 색이 없어 정정 요청했다([research.md R-06 ⓑ](research.md))
- [X] T026 [US1] `frontend/src/components/stock/VolumeChart.tsx` — 막대 + 20일 평균선 dash + **`spike === true` 막대 강조**(FR-011) ✅ **2026-09-02 구현.** 거래량 축만 **0에서 시작한다**(가격은 최솟값 기준) — 최솟값 기준이면 100만 주와 110만 주가 1:10으로 보인다. ⚠️ **급증 막대 그림자 대신 캡 + 범례**(코드리뷰 반영) — `preserveAspectRatio="none"` 아래에서 SVG 필터는 가로로 번지고 `vectorEffect`는 필터에 안 걸린다. 그림자를 빼면 **색만 남아** AGENTS.md §6(*색만으로 의미 전달 금지*)을 위반하고, 이 막대들은 US2 겹침 캡션이 가리키는 그 날들이라(SC-005) 못 찾으면 데모가 무너진다. 모양(캡)·글자(범례) 두 채널을 더했다. §2-4 정정 요청은 [research.md R-06 ⓐ](research.md). 그리고 **첫·마지막 막대가 반쪽 잘리던 것을 고쳤다**(`barX` clamp — `xAt`이 0과 `VIEW_W`를 주므로 중심에 그대로 놓으면 반드시 잘린다). 거래량 격자 3줄을 실물에도 그린다 — 없으면 도착하는 순간 아래 축이 사라졌다
- [X] T027 [US1] `frontend/src/app/stocks/[companyId]/page.tsx` 조립 — 헤더 + 차트 40% + `OrderPanelSlot` 자리. 넓은 화면은 차트 우측 고정 열, 좁으면 하단 CTA 바(FR-025·screens.md §8) ✅ **2026-09-02 구현.** 라우트가 아니라 `StockDetailShell`이 조립한다(라우트는 `companyId` 검증만 — T010 결정 유지). 기간 상태는 신규 `ChartSection.tsx`(클라이언트)가 갖는다 — **US2 T037이 위로 올린다**(관련 뉴스가 이 섹션 밖에 있다). 지금 미리 올리지 않은 이유는 US2 전에는 `range`를 읽는 것이 이 섹션 밖에 없어서다(먼저 올리면 그 아래가 전부 클라이언트 렌더로 내려간다). `ChartGrid`는 셸에서 신규 `ChartGrid.tsx`로 옮겼다. 코드리뷰 반영 2건 — ① **스켈레톤에 범례 두 줄 자리를 더했다**(실물이 약 48px 높아 도착할 때 아래 뉴스·지표 행이 밀렸다. 스켈레톤을 둔 목적이 그걸 막는 것이다) ② **`bars: []`면 `거래량` 라벨을 감춘다** — 두 차트가 `null`을 돌려줘 아무것도 없는 제목이 남았다. §7에 차트 데이터 없음 문구가 없어 만들지 않고 격자만 남겼다([research.md R-06 ⓒ](research.md))
- [X] T028 [US1] ✅ **계약 정정 ② 반영됨** (`-9` `d912955`, dev) — `priceKrw`가 `Money | null`. `PriceHeader`에 환율 성공값 없음 처리: 원화 자리 `환율 정보 없음`, 달러·차트는 정상 (spec.md Edge Case, contracts/README.md §2). ⚠️ **`환율 정보 없음` 문구를 002가 직접 쓰지 않는다** — 001 `T056`(`-18`)의 `components/shell/FxUnavailable.tsx`가 그 자리를 담당한다. `-18` 전에는 임시 스텁 ✅ **2026-09-02 구현.** 001 `T056` `FxUnavailable.tsx`는 **여전히 없다.** 임시 스텁을 만들지 않고 **001 파일은 건드리지 않는다**(오너 결정 2026-09-02) — 상수 추출 편집을 했다가 되돌렸다. 문구는 002 `DualCurrency.tsx`가 `FX_UNAVAILABLE_MESSAGE`로 임시 소유하고 001 `FxRateLabel.tsx`의 인라인과 **두 벌이다**. `tasks.md`가 허용한 *"임시 스텁"*이고 `T056`이 생기면 지운다. 001 파일에서 import하지 않는 것이 구조적으로도 맞다 — 그 모듈이 `"use client"`라 상수 하나에 `useFx`·react-query·lucide가 딸려 온다(코드리뷰 반영). 요청 기록은 [contracts/README.md §2-4](contracts/README.md). ⚠️ `research.md R-05`가 *"달러는 정상 표시"*까지만 정하고 **달러를 주 크기로 올릴지는 정하지 않았다** — 스펙에 없는 승격을 만들지 않고 보조 크기로 뒀다(헌법 I). 실물이 어색하면 스펙 정정 먼저

**Checkpoint**: US1이 독립적으로 동작한다 — [quickstart.md §1](quickstart.md) 통과

---

## Phase 4: User Story 2 — 뉴스가 시장에 어떻게 나타나는지 본다 (P1) ★ 데모 무기

**Jira**: `S15P21E103-23` `[ST-15]`

**Goal**: 이 종목·업종 토픽이 "이 종목 관련 뉴스"로 놓이고, **토픽일과 거래량 급증일이 겹치면 캡션 한 줄**이 뜬다. (2026-09-21 이전에는 *"차트에 토픽 핀이 찍히고"*가 이 줄의 앞에 있었다 — T034 참고.)

**Independent Test**: 목 토픽 3건(1건은 급증일과 같은 날)으로 뉴스 3행·캡션 1줄 확인. 겹치지 않는 종목에서 캡션 0건 확인.

### Tests for User Story 2 ⚠️

- [X] T029 [P] [US2] `backend/src/test/java/com/penguinmilk/backend/company/calc/OverlapCaptionTest.java` — **SC-005 검증의 핵심.** 겹침 0건 → null, 여러 건 → 최근 1건, 같은 날 → `direct` 우선, 그래도 같으면 id 큰 것 (data-model.md §2-8)
- [X] T030 [P] [US2] `backend/src/test/java/com/penguinmilk/backend/company/CompanyTopicControllerTest.java` — 관련 = 직접 ∪ 업종 합집합, 최신순, 기간 밖 제외

### Implementation for User Story 2

- [X] T031 [US2] `backend/src/main/java/com/penguinmilk/backend/company/calc/OverlapCaption.java` — T007의 `spike`를 입력으로 받는다
- [X] T032 [US2] `backend/src/main/java/com/penguinmilk/backend/company/CompanyTopicService.java` — `topic_company`(직접) ∪ `topic.industry`(업종) 합집합 (FR-017, data-model.md §2-7). **핀·뉴스·캡션의 단일 원천.** 구간은 차트 표시 봉의 첫날~마지막날이고 시세가 없으면 달력으로 폴백한다. 조회는 `CompanyTopicRepository`(002 소유 신규, 네이티브 SQL — topic에 JPA 엔티티가 없다), 일봉은 `CandleLoader`(`/chart`와 공유). 겹침 2순위는 **`topic.impact`**이고 `topic_company` 멤버십이 아니다
- [X] T033 [US2] `backend/src/main/java/com/penguinmilk/backend/company/CompanyTopicController.java` — `GET /api/companies/{companyId}/topics`. 기간 파라미터는 `ChartRangeParam`(`/chart`와 공유)
- [X] T034 [P] [US2] ~~`frontend/src/components/stock/TopicPin.tsx`~~ — **2026-09-21 철회. 파일을 지웠다**(오너 요청 · `spec.md` FR-014 폐기). 차트 위에는 아무것도 얹지 않는다. 아래는 2026-09-02~09-21 사이에 이 컴포넌트가 실제로 어떻게 만들어져 있었는지의 기록이고, **지금 코드에 그런 파일은 없다.** `ChartSection`이 `/topics`를 조회하던 것도 함께 걷혔다 — 그 응답은 이제 관련 뉴스(T035)와 캡션(T036)만 쓴다. 원래 내용: 국가색 핀 + `pulse-ring` 애니메이션, 같은 날 여러 건이면 핀 1개 + 건수, 클릭 → 토픽 식별자 들고 이동 (FR-014) ✅ **2026-09-02 구현.** **SVG 안이 아니라 HTML 오버레이다** — 차트가 `preserveAspectRatio="none"`이라 `circle`이 타원으로 찌그러진다(급증 막대 그림자를 포기한 것과 같은 이유, [research.md R-06](research.md)). R-01이 SVG를 고른 근거가 *"캔버스는 DOM이 아니라 CSS 애니메이션이 안 걸린다"*였고 HTML은 그보다 더 DOM이라 `pulse-ring`·`<a>` 클릭이 그냥 된다. 위치는 인라인 `style={{left:'%'}}` — Tailwind 임의값은 JIT가 문자열을 못 봐 클래스가 안 생긴다. **선례가 있다**: 003 `WalletCard.tsx:108`이 비율 바에 같은 방식을 쓴다. 국가색은 `Record` 맵으로 — `bg-country-${code}` 조립은 빌드 때 안 잡혀 **핀이 색 없이 나온다**. 토픽 날짜가 거래일이 아니면 **다음 거래일 봉**에 붙인다(일요일 뉴스는 월요일 장에 반영된다). 코드리뷰 반영 4건 — ① **라벨은 토픽 자기 날짜**다(위치만 스냅): 봉 날짜로 쓰면 같은 토픽이 핀 `8/3`·뉴스 행 `8/2`로 **한 화면에 두 날짜**가 된다 ② **국가가 섞인 핀은 국가색을 안 쓴다**(`ink-dim`) — §2-3이 국가색을 식별 축으로 정했으므로 `topics[0]` 색은 "이 날은 미국 뉴스"라는 거짓이다. 라벨이 국가를 다 말한다. §5는 섞인 색을 정하지 않아 정정 요청함 ③ **키프레임 `<style>`을 레인으로 올렸다** — 핀 안에 두면 토픽 30건에 `<style>` 30개가 삽입된다(React 19는 `precedence` 없는 것을 dedupe 안 한다). 003 `CutInLayer`도 단일 래퍼에 한 번 넣는다 ④ `text-[10px]` → `text-xs`(AGENTS.md §2 임의 px 금지), `aria-hidden={false}` 제거, 조회는 `lib/lookup.ts`로 ⚠️ `pulse-ring` 키프레임이 §2-8에 명세돼 있는데 **`globals.css`에 없다** — 003 `CutInLayer`의 관례대로 컴포넌트 안 `<style>` + `penguin-` 접두사로 뒀다. 키프레임 이름은 전역이라 005 지구본이 같은 이름을 쓰면 나중 것이 이긴다
- [X] T035 [P] [US2] `frontend/src/components/stock/RelatedNewsList.tsx` + `TopicRow.tsx` — 국가 배지·날짜·제목·방향·영향, 최신순, 모바일 2줄. 빈 상태 `이 기간에 이 종목과 관련된 뉴스가 없습니다` (FR-015) ✅ **2026-09-02 구현.** `TopicRow`는 제목만 `text-base`(1급)이고 배지·날짜는 `text-xs`로 눌렀다 — 다 같은 크기면 무엇을 먼저 읽을지가 사라진다(헌법 II). **국기 이모지를 쓰지 않았다**(AGENTS.md §6) — 국가명 글자 + 국가색 tint 10%(§2-8 라이트 규칙)로 식별한다. 국가색과 방향색은 **다른 축**이라 섞지 않는다. `mixed`(혼조)에 의미색을 안 칠한다. 빈 상태 문구는 `NO_RELATED_NEWS` 상수 하나가 소유하고 테스트가 단언한다. 코드리뷰 반영 2건 — ① **모바일이 3줄이던 것을 2줄로**: §8이 *"배지·날짜·**방향** / 제목 전폭 326"*으로 순서까지 정해 놨다. DOM을 메타→제목으로 두고 데스크톱만 `sm:order-*`로 제목을 가운데로 끌어온다(제목을 먼저 두고 `basis-full`을 주면 방향·영향이 3번째 줄로 밀린다) ② **업종을 뺐다** — §5의 필드는 다섯이고 §8에도 없다. 스펙에 없는 것을 조용히 더하지 않는다(헌법 I) ⚠️ **제목 null 폴백을 넣었다** — 계약은 `title: string`인데 `schema.sql`은 NULL 허용이고 002 백엔드가 null을 그대로 내린다(요청 ⑤, 미해결). 타입이 거짓말을 하는 자리라 런타임으로 막고 키워드 나열로 대체한다
- [X] T036 [US2] `frontend/src/components/stock/OverlapCaption.tsx` — `★ M/D 제목 · 거래량 N.N× · 주가 ±x.x%` 차트 하단 accent 한 줄 (FR-016) ✅ **2026-09-02 구현.** 겹침 판정·우선순위를 화면이 다시 하지 않는다 — 서버 `caption`을 표기만 한다(`OverlapCaption.java` T031이 최근 1건·`direct` 우선·id 큰 것을 이미 정한다). 화면에서 토픽 날짜와 `spike` 봉을 다시 맞추면 그 규칙이 두 벌이 되고 캡션과 강조 막대가 어긋난다(SC-005). 배수는 소수 1자리로 자른다(서버는 `4.527836…`을 내려준다). **줄 전체가 accent라 안에서 의미색을 섞지 않았다** — 부호가 방향을 말한다. 겹침 없으면 **줄째 없다**(`겹침 없음` 문구를 만들지 않는다). 실물 확인: `id=21` 엑슨모빌 3M에 겹침 1건 존재. 코드리뷰 반영 2건 — ① **제목 null 폴백** — `Caption.title`도 계약은 non-null인데 `schema.sql`이 NULL을 허용한다(LLM 요약 미생성 토픽). 막지 않으면 **데모 대표 한 줄이 주어 없이** `★ 8/24  · 거래량 4.5× · 주가 +1.5%`로 나간다. `Caption`에는 `keywords`가 없어 날짜까지만 대체한다 ② **조회 중 높이 예약** — 비워 두면 캡션이 있는 종목에서 도착할 때 아래 뉴스·지표 행이 밀린다. 도착해서 `null`이면 그때 없앤다(대부분 종목에 빈 띠를 남기지 않는다)
- [X] T037 [US2] `frontend/src/app/stocks/[companyId]/page.tsx` — 기간 탭 변경 시 **차트·뉴스·캡션이 함께** 갱신되도록 연동 (FR-015). *(2026-09-21까지는 핀도 이 묶음이었다 — T034 참고.)* ✅ **2026-09-02 구현.** 기간 상태를 신규 `StockDetailBody.tsx`(클라이언트)로 **올렸다** — 관련 뉴스가 차트 섹션 밖(아래 행)에 있어 둘 위에 경계가 필요했다. US1 `ChartSection` 주석이 예고한 그대로다. `StockDetailShell`은 뒤로가기·좌우 2열·003 패널 자리만 갖고 **서버 컴포넌트로 남는다**(경계를 더 올리면 배치까지 클라이언트로 내려간다). ⚠️ **Zustand를 쓰지 않았다** — AGENTS.md §0이 지정하는데 `package.json`에 **설치돼 있지 않다.** 화면 하나의 탭 상태 때문에 의존성을 넣는 건 헌법 V 위반이라 `useState`로 뒀다. 핀·뉴스·캡션은 **같은 쿼리 키**를 써서 요청이 한 번만 나가고 셋이 같은 집합을 본다(props 드릴링 대신 — 그러면 `/topics` 실패가 차트를 끌고 내려간다). 캡션 자리에는 오류 카드를 두지 않는다 — 한 번 실패에 카드가 둘 뜬다. 포맷터는 `lib/format.ts`로 모았다(코드리뷰) — `formatMonthDay`·`roundedPct`·`formatSignedPct`. 핀·뉴스 행·캡션이 같은 날짜 형식을 써야 하고(FR-016), 반올림-후-부호가 `PriceHeader` 등락률과 두 벌이 되면 한쪽만 고쳐진다. 컴포넌트에 두면 `"use client"` 모듈을 서버 컴포넌트가 물어 오는 문제도 같이 생긴다(`TopicRow`가 실제로 그랬다)

**Checkpoint**: US1 + US2 둘 다 독립 동작 — [quickstart.md §2](quickstart.md) 통과

---

## Phase 5: User Story 3 — 스크리너에서 종목 고르기 (P2)

**Jira**: `S15P21E103-24` `[ST-01]`

**Goal**: 업종 6 × 시장 2 × 정렬 4로 종목을 고른다. **카드에 재무 지표가 없다** — 정렬 뱃지만 예외.

**Independent Test**: 목 종목 48로 탭·정렬 전환, 카드에 재무 지표 0장, 정렬 뱃지에 업종 평균 병기 확인.

### Tests for User Story 3 ⚠️

- [X] T038 [P] [US3] `backend/src/test/java/com/penguinmilk/backend/company/calc/IndustryChangeAverageTest.java` — 같은 (업종, 시장) 단순평균 (data-model.md §2-4) ✅ **2026-09-02 구현.** **빈 목록에 0을 주지 않는다** — `of()`가 `null`을 돌려준다. `0.00%`는 "평균이 0"이라는 거짓이고 FR-023이 금지한다. 다만 계약 `industryAvgChangePct`가 non-null이라 서비스가 0으로 내리고 **화면은 `count === 0`으로 판단해 평균을 빼는** 구조다 — 계약 nullable 정정 요청함
- [X] T039 [P] [US3] `backend/src/test/java/com/penguinmilk/backend/company/ScreenerSortTest.java` — 정렬 4종. **`per`에서 없음·음수가 뒤로, `volume`·`revenueYoy`에서 null이 뒤로** (data-model.md §3) ✅ **2026-09-02 구현.** 정렬은 `ScreenerSort.java`(신규)가 갖고 `Comparator`만 내놓는다. **PER은 등급을 먼저 나눈다** — `null`·음수를 뒤 등급으로 보내고 그 안에서는 값 비교를 하지 않는다(음수를 큰 수로 치환하면 적자끼리 순서가 값과 반대가 된다). `null`을 0으로 치환하지 않는 것이 이 파일의 요점이다: 자료 없는 종목이 `이익 대비 싼 순` 1위가 된다. PER `0`은 적자가 아니라 양수 구간에 남는다. 동점은 종목코드 순(안 정하면 새로고침마다 순서가 흔들린다). **코드리뷰 반영: `switch` → enum**(`ScreenerSort`) — 정렬 어휘가 검증 `Set`·`switch`·프론트 배열 세 곳에 있었고 `default ->`가 **모르는 값을 조용히 `change`로** 만들었다(계약에 정렬을 더하고 switch를 잊으면 응답은 그 값을 에코하는데 목록은 등락률 순). 이제 파라미터·검증·비교자·뱃지 여부가 한 상수에 붙고 추상 메서드가 비교자를 강제한다. `nullsLast`라는 이름으로 실제로는 nullsFirst를 만들어 두고 호출부가 `.reversed()`로 맞추던 것도 고쳤다 — 오름차순으로 쓰는 순간 결손이 1위가 됐다
- [X] T040 [P] [US3] `backend/src/test/java/com/penguinmilk/backend/company/ScreenerControllerTest.java` — `sort=change|volume`이면 `badge === null`, `per|revenueYoy`면 `badge.industryAvg`가 있다 ✅ **2026-09-02 구현.** Testcontainers 통합 13건. **핵심은 카드 필드 목록 단언**(SC-003) — `containsExactlyInAnyOrder`로 일곱 개를 못박아 재무 지표가 하나라도 늘면 깨진다. `change`·`volume`에서 `badge`가 null인지, `per`·`revenueYoy`에서 업종 평균이 병기되는지, PER 뒤 등급이 흑자보다 뒤인지도 실제 seed로 본다

### Implementation for User Story 3

- [X] T041 [P] [US3] `backend/src/main/java/com/penguinmilk/backend/company/calc/IndustryChangeAverage.java` ✅ **2026-09-02 구현.** 단순평균·소수 2자리. **여기서 필터링하지 않는다** — 모집단은 호출자가 이미 걸러 놓은 목록이다. 지표 평균(§2-5, DB 뷰 `industry_metric_avg`)과 다른 계산이다: 그쪽은 업종만 기준이고 결손을 분모에서 뺀다
- [X] T042 [US3] `backend/src/main/java/com/penguinmilk/backend/company/ScreenerService.java` — 정렬 4종 + `badge` + `newsCount`(최근 30일) + `volumeRatio`(T007) + `priceKrw`(FxGate) ✅ **2026-09-02 구현.** 신규 `ScreenerService.java` + `ScreenerStatsRepository.java`(배치 조회). **파생 값을 다시 정의하지 않는다** — 거래량 배수는 `VolumeRatio`(T007)에 21봉을 넘겨 계산하고, 업종 지표 평균은 DB 뷰가 결손 제외·PER 흑자 필터를 한다. SQL로 배수를 다시 쓰면 차트 급증 강조(FR-011)와 갈린다. **전부 배치다** — 종목마다 부르면 48종목 × 4종 = 190여 왕복이고 SC-006이 전환 1초를 요구한다. `newsCount`는 `count(distinct …)`다(업종 ∩ 직접이 겹치면 한 건이 두 건으로 세어진다). **`CompanyCard`에 `per` 필드를 두지 않았다** — FR-004를 데이터 모양으로 지킨다.

  **코드리뷰 반영 6건** — ① ★ **시세 하나가 없으면 목록 전체가 503이던 것**: `QuoteService`가 `QUOTE_UNAVAILABLE`을 던지는데 루프에서 안 잡았다. 이제 그 종목만 빠진다(실물 검증: `price:US:RIVN` 삭제 → 4종목 중 RIVN만 제외, HTTP 200). ② `@Transactional(readOnly = true)` 추가 — 형제 셋은 이미 있었고, 없으면 리포지터리 호출 넷이 다른 MVCC 스냅샷을 봐 **뱃지 값과 업종 평균이 다른 시점에서 온다** ③ 뱃지 없는 정렬에서 재무·업종평균 조회를 건너뛴다(`industry_metric_avg`는 전체 집계 뷰이고 기본 화면이 가장 많이 열린다) ④ `findAll()` → `findByIndustryAndMarketOrderByCode` ⑤ **뉴스 창이 31일이었다** — `>= minusDays(30)`은 양끝 포함. `minusDays(29)`로 고쳤다 ⑥ **`LocalDate.now()`가 JVM 기본 존이었다** — UTC 컨테이너면 KST 00:00~09:00에 하루 밀린다. `FxStaleRule.KST` 사용
- [X] T043 [US3] `backend/src/main/java/com/penguinmilk/backend/company/CompanyController.java`(001 소유)의 `GET /api/companies` 확장 — **`-9` T036의 최소 구현 위에** 얹는다(티켓 명시) ✅ **2026-09-02 구현.** 컨트롤러가 `ScreenerService`로 위임하고 **001 `CompanyService.screen()`을 제거했다** — 최소 구현을 남기면 같은 엔드포인트에 구현이 둘이 되고 안 불리는 쪽이 조용히 낡는다. 그 파일 docblock이 *"002가 FR-001~007로 확장"*으로 넘겨 둔 작업이다. `CompanyService`에는 여러 스펙이 공유하는 `CompanyRef` record만 남겼다(`CompanyDetailService`·계약 `Screener`·`CompanyDetail`·`SearchResult`가 함께 쓴다)
- [X] T044 [P] [US3] `frontend/src/components/stock/IndustryTabs.tsx` · `MarketTabs.tsx` · `SortTabs.tsx` — 정렬 라벨은 **`spec.md` FR-003 문구 그대로**, 시장 기본 `국내`, 정렬 기본 `많이 오른 순` ✅ **2026-09-02 구현.** 세 탭을 `ScreenerTabs.tsx` 한 파일에 뒀다 — 같은 칩 모양을 공유하고(`screens.md S6`) 셋이 항상 함께 쓰인다. **정렬 라벨은 FR-003 문구 그대로**다. 탭 값은 계약에서 파생시킨다(`ScreenerQuery["sort"]`) — 손으로 유니언을 적으면 계약이 정렬을 더할 때 타입은 통과하고 탭만 빠진다. `aria-pressed`를 쓰는 이유는 `RangeTabs`(T024)와 같다.

  **코드리뷰 반영 2건** — ① **목록을 손으로 적던 것을 라벨 맵에서 파생**시켰다: `readonly Industry[]`는 원소 타입만 계약에서 왔고 **완전성은 검사되지 않았다**(업종이 7개가 되면 타입은 통과하고 탭만 빠진다). 이제 `Record<Industry|Market|Sort, string>` 맵이 컴파일을 막고 목록은 `Object.keys`로 나온다 ② **칩을 `Chip.tsx` 하나로 합쳤다** — `RangeTabs`와 버튼이 두 벌이었고 §2-9 대비 근거까지 각자 주석에 복사돼 있었다(AGENTS.md §10)
- [X] T045 [P] [US3] `frontend/src/components/stock/CompanyCard.tsx` — 코드·이름·현재가·등락률·배수·`뉴스 N건`만. **뉴스 0건이면 칩 숨김**, 배수 2배 이상 강조, 뱃지는 정렬 2종에서만 + 업종 평균 병기 (FR-004·005). ⚠️ **"만"은 재무 지표를 넣지 말라는 뜻이다** — 미국 종목은 `T023`과 같은 `DualCurrency`로 **원화 주·달러 보조를 병기한다**(FR-006·ST-05). 통화 표시는 카드와 상세가 같은 규칙이어야 한다(FR-026) ✅ **2026-09-02 구현.** 통화는 `DualCurrency`(T023)를 `size="card"`로 재사용한다 — FR-026이 *"모든 위치에서 단일 규칙"*을 요구한다. ⚠️ **급증 판정 주체가 차트와 다르다**: `Bar`에는 서버 `spike`가 오지만 `CompanyCard`에는 그 필드가 없고 계약이 설명에 *"≥2면 강조"*로 임계값을 화면 쪽에 적어 뒀다. 기준이 같은 2배로 유지되는 것은 서버 `SPIKE_MULTIPLE`이 그 값이기 때문이고 **연결 장치는 없다** — 계약에 `spike` 추가를 요청했다. 뉴스 0건이면 칩 숨김, 배수 null이면 배수 칩만 없음(`0×`로 때우지 않는다).

  **코드리뷰 반영 3건** — ① ★ **`거래량 2.0×`인데 강조 안 된 카드가 나올 수 있었다**: 판정은 원본(`1.9987 >= 2` false), 표시는 반올림(`2.0×`). 같은 숫자에 반대 의미였고 **내 테스트가 그 모순을 정답으로 잠가 뒀다**. 표기를 버림(`formatMultiple`)으로 낮춰 판정과 같은 편에 세웠다 — 반올림값으로 판정을 바꾸면 차트(서버 `Bar.spike`)와 갈린다 ② PER·배수 표기를 `lib/format`으로(AGENTS.md §5) — US4 참고 지표가 PER을 또 포맷하면 카드 `17.4`/상세 `17.43`으로 갈린다 ③ **칩 줄 높이를 예약**한다 — 둘 다 없으면 그 카드만 짧아져 그리드가 들쭉날쭉해졌다(`badge()`가 값 없어도 뱃지를 만드는 것과 반대 규칙이었다)
- [X] T046 [US3] `frontend/src/app/stocks/page.tsx` 조립 — `업종 · N종목 · 업종 평균 ±x.x%` 요약 줄 + 카드 그리드 + 카드 클릭 → 상세 (FR-001·007) ✅ **2026-09-02 구현.** **001 골격의 4열 표를 걷어냈다** — 통화 기호 없이 달러와 원을 한 열에 섞고 있었다. 스켈레톤도 표 모양(8줄 막대)에서 카드 그리드로 바꿨다: 그대로 두면 도착하는 순간 배치가 통째로 재구성된다. **필터를 항상 지정한다** — 계약은 생략을 허용하지만 그건 골격 목 목록용이고, 요약 줄이 `업종 · N종목 · 업종 평균`이라 전체를 보여줄 자리가 없다. ⚠️ **S1에서 업종을 들고 들어오는 것(S6 진입점)은 미구현** — URL 파라미터가 필요한데 `useSearchParams`가 Suspense 경계를 요구한다(AGENTS.md §8). 005가 S1을 만들 때 함께 정하는 것이 맞아 요청으로 남겼다

**Checkpoint**: [quickstart.md §3](quickstart.md) 통과 — 특히 **SC-003(카드 재무 지표 0장)**

---

## Phase 6: User Story 4 — 참고 지표: 작게 두되 감추지 않는다 (P2) ★ 헌법 II

**Jira**: `S15P21E103-25` `[ST-21]`

**Goal**: 관련 뉴스 오른쪽 고정 폭 컨테이너에 지표 7종을 3열로. 업종 평균 병기, ⓘ 툴팁 3줄, 업종 평균 없는 지표는 숫자만 감추고 자리는 남김.

**Independent Test**: 목 재무(일부 결손 + 일부 업종 평균 결손)로 3열 배치·색·툴팁 `다만`·두 경우의 `—`·일곱 자리 유지·접기 확인.

### Tests for User Story 4 ⚠️

- [X] T047 [P] [US4] `backend/src/test/java/com/penguinmilk/backend/company/calc/IndustryMetricAverageTest.java` — **결손 종목을 분모에서 제외**, `ocf_sign`은 양수 비율, `industryCount === 0`이면 `industryAvg === null` (data-model.md §2-5) ✅ **2026-09-02 구현.** 진입점을 셋으로 나눴다 — `of`(결손만 제외) · `ofPositiveOnly`(PER, **적자와 0을 제외** — 음수가 평균을 끌어내려 업종이 싸 보인다. 코드리뷰에서 `>= 0`을 `> 0`으로 고쳤다: 뷰가 `per > 0`이라 **0에서 갈렸다**) · `ofSign`(ocf_sign, **양수 비율** — 부호의 산술평균은 없는 개념이다). 한 함수에 `metric` 문자열을 넘기면 그 안에 분기가 생기고 지표가 늘 때 잊는다
- [X] T048 [P] [US4] `backend/src/test/java/com/penguinmilk/backend/company/calc/VerdictTest.java` — 낮을수록/높을수록 유리 방향 6종 + `ocf_sign`, PER 음수 → `na` (data-model.md §2-6) ✅ **2026-09-02 구현.** 유리 방향을 **지표 이름에 붙여** 뒀다(`DIRECTIONS` 맵) — 한 방향으로 통일하면 절반이 뒤집혀 **부채비율이 업종보다 높은 종목이 초록**이 된다. `ocf_sign`은 업종 평균과 비교하지 않는다(부호 지표라 "업종보다 높다"가 성립하지 않는다). **PER 음수만 특별하다** — 낮을수록 유리 규칙에 넣으면 적자가 1등이 된다. 모르는 지표 이름은 `na`다(조용히 한쪽으로 판정하지 않는다).

  **코드리뷰 반영 3건** — ① **`ocf_sign`이 업종 평균 없이도 good/bad를 냈다**: SIGN 분기가 `industryAvg == null` 검사보다 앞이었다. §2-6은 그 규칙을 방향 처리보다 앞에 두는데 **docblock에 규칙을 적어 놓고 코드가 건너뛰었다** ② **음수 PBR·부채비율이 초록이었다**: 예외를 문자열 `"per"`에만 걸어서다. 방향(`LOWER`)에 걸어 셋을 함께 덮었다 — 음수 PBR은 자기자본 잠식인데 "업종보다 싸다"로 칠했다 ③ **단독 그룹이 전부 분홍이었다**: 자기를 모집단에 포함하는데 엄격 비교라 `cmp == 0`이 양쪽 다 `BAD`였다. `industryCount <= 1`이면 `na`다
- [X] T049 [P] [US4] `backend/src/test/java/com/penguinmilk/backend/company/MetricControllerTest.java` — **항상 7개**, `help.caveat`가 모두 비어 있지 않음(헌법 II) ✅ **2026-09-02 구현.** Testcontainers 19건. 코드리뷰 반영 — 네 테스트가 각각 48종목을 순회해 **~197 요청 / ~790 쿼리**였다. 표본 5종목(업종·시장·결손이 섞이도록)으로 줄이고, 전수가 실제로 필요한 **결손 제외** 하나만 남겼다. 핵심 셋 — **항상 7개**(계약 순서까지) · **`caveat`가 하나도 비지 않음**(SC-002) · **`caveat`가 `다만`으로 시작하지 않음**(라벨 중복 방지, T061). 결손 제외는 **전체 종목을 훑어** 분모 < 업종 종목 수인 조합을 찾는다 — 반도체 국내는 id 1~4라 결손이 없고 자동차 국내(id 11)에 있다

### Implementation for User Story 4

- [X] T050 [P] [US4] `backend/src/main/java/com/penguinmilk/backend/company/calc/IndustryMetricAverage.java` ✅ **2026-09-02 구현. ⚠️ DB 뷰를 쓰지 않는다** — `industry_metric_avg`가 §2-5와 두 곳에서 다르다: ① `GROUP BY industry`만이라 **시장을 안 나눈다** ② **분모가 없어** 계약 `industryCount`를 만들 수 없다. **US3 스크리너 뱃지도 이 함수로 옮겼다** — 처음엔 뷰를 읽고 *"지표는 펀더멘털이라 시장으로 갈라도 의미 없다"*는 주석을 달았는데 그건 §2-5를 조용히 어긴 것이었다. 카드 `업종 17.4`와 상세 `업종 22.1`이 갈리는 문제도 있었다.

  ⚠️ **처음 이 줄을 쓴 시점에는 실제로 옮기지 않았다**(코드리뷰 2026-09-02가 잡았다). `ScreenerService`·`ScreenerStatsRepository`를 손대지 않고 문서 세 곳에 "옮겼다"고 적어 놨다 — 코드가 틀린 것보다 나쁘다. **틀린 코드는 다음 사람이 발견하지만, 고쳤다고 적힌 문서는 안 보게 만든다.** 지금은 `ScreenerStatsRepository.findAllPeerSnapshots()`(모집단만 가져온다) + `ScreenerService.industryAverages(sortKey)`(`IndustryMetricAverage`로 계산)로 실제로 옮겼고, 뷰 쿼리와 그 주석은 지웠다
- [X] T051 [US4] `backend/src/main/java/com/penguinmilk/backend/company/MetricService.java` — 지표 7종 + 업종 평균 + `metric_help` 3줄 + `verdict` ✅ **2026-09-02 구현.** **항상 일곱 개를 내린다** — 값이 없어도, 업종 평균이 없어도. 감추는 것은 화면의 일이다(FR-023a, 계약이 그렇게 정했다). 순서도 고정이다(`screens.md S5` 3열 배치가 전제한다). 지표별 평균 규칙을 **enum 상수에 붙여** 뒀다 — 서비스 본문에 `switch`로 두면 지표를 늘릴 때 잊는다. 업종 평균 모집단은 **(업종, 시장)** 이고 **기준 종목 자신도 포함**한다(§2-5가 자기 제외를 말하지 않았다 — 거래량 배수와 다른 이유는 그쪽이 *기준선*이고 이쪽은 *업종의 모습*이라서다). ⚠️ **`caveat`에서 `다만 ` 접두사를 서버가 벗긴다** — 시드 7행이 전부 그렇게 시작해 화면 라벨과 중복됐다(T061). 화면에서 자르지 않는 이유: 문구의 출처가 서버이고, 시드가 고쳐지면 이 함수가 아무것도 하지 않게 된다
- [X] T052 [US4] `backend/src/main/java/com/penguinmilk/backend/company/MetricController.java` — `GET /api/companies/{companyId}/metrics` ✅ **2026-09-02 구현.** 응답은 `{items: [...]}`, 없는 종목은 404. 판단은 서비스가 하고 컨트롤러는 경로 파라미터만 넘긴다(`CompanyDetailController`와 같은 모양)
- [X] T053 [P] [US4] `frontend/src/components/stock/MetricTooltip.tsx` — `이게 뭔가 / 뭘 보면 되나 / 다만` 3줄. **`다만` 생략 불가**(FR-021) ✅ **2026-09-02 구현.** 세 줄을 **한 덩어리(`help`)로** 받는다 — 따로 받으면 호출부가 `caveat`만 빼먹을 수 있고 화면은 멀쩡한데 SC-002가 조용히 깨진다. ⚠️ **호버와 고정을 분리했다**: 처음엔 `open` 하나에 둘을 걸었는데 **마우스로는 열 수 없었다** — 클릭 한 번에 `mouseenter`(열기) → `click`(토글=닫기)가 연달아 일어나 결과가 닫힘이었다. **테스트가 먼저 잡았다.** 이제 `hovered || pinned`이고 데스크톱 클릭은 고정, 모바일 탭은 고정만 동작한다. `title` 속성으로 때우지 않는다(3줄 구조가 사라지고 모바일에선 아예 안 뜬다).

  **코드리뷰 반영 4건** — ① **스크린리더가 3줄을 못 읽었다**: `aria-expanded`+`aria-controls`(disclosure 패턴)를 `role="tooltip"`에 걸어서다. `aria-describedby`로 바꿨다 — `title`을 거부한 이유가 무의미해지고 있었다 ② **여러 패널이 동시에 열린 채 남았다**: 열림 상태를 `MetricStrip`으로 올려 하나만 열린다 ③ **Escape 해제가 없었다**(WAI-ARIA 요구) ④ **3열 툴팁이 컨테이너를 ~160px 넘어갔다**: 전부 `left-0`이었다. 칸 위치에 따라 정렬하고 폭을 240으로 줄였다(§2-6은 `max-w-[280px]` = 상한). `w-[68px]` 임의 px도 `w-16`으로
- [X] T054 [US4] `frontend/src/components/stock/MetricStrip.tsx` — 관련 뉴스 우측 380px 고정, **3열 줄바꿈**, 테두리·개별 배경 없는 **단일 컨테이너**(헌법 II). `industryAvg === null`이면 **숫자를 감추고 `—` + `업종 비교 불가`**(FR-023a). `value === null`이면 값 자리에 `—`(FR-023). **일곱 자리는 언제나 그린다.** ✅ **계약 정정 ① 반영됨** (`-9` `d912955`, dev) — `Metric.industryCount`로 `업종 {round(avg*count)}/{count} +` 렌더 ✅ **2026-09-02 구현.** **FR-023a와 FR-023을 구분한다** — 두 경우 모두 값 자리는 `—`이고 **아래 줄이 다르다**: 업종 평균이 없으면 `업종 비교 불가`(숫자가 있어도 감춘다 — 비교 기준 없는 3급 숫자는 판단할 수 없다), 값만 없고 평균은 있으면 `업종 22.1`이 그대로 남는다. (2026-09-07 정정 — S15P21E103-164: 이전에는 업종 평균이 없는 지표를 아예 그리지 않아 재무 수집 전 업종의 스트립이 제목만 남은 빈 상자가 됐다.) 표기: PER·PBR은 배수, 성장률은 부호 있는 %, **영익률·부채비율은 부호 없는 %**(`영익률 +28%`는 "28%p 올랐다"로 읽힌다), `ocf_sign`은 `+`/`−` + `업종 4/5 +` 분수(§2-5). `na`에 의미색을 칠하지 않는다.

  **코드리뷰 반영 3건** — ① ★ **반올림 후 같은 숫자에 색이 붙었다**: `부채 41%` / `업종 41%`인데 초록. 서버는 원본으로 판정하고 화면은 반올림해 그린다. **표시가 구분하지 못하는 차이는 중립으로 낮춘다**(판정을 반올림으로 바꾸면 스크리너 뱃지와 갈린다) ② `toFixed(1)` → **`formatMetricValue`**(AGENTS.md §5 — US3에서 이걸 위해 만든 함수를 안 쓰고 있었다) ③ **`empty`에 빈 문자열을 넘겨 `py-6` 빈 `<p>`가 그려졌다**: `AreaState`가 막으려던 그 모양이다. `empty`를 아예 주지 않는다
- [X] T055 [US4] `frontend/src/components/stock/MetricStrip.tsx` 접기/펼치기 — **데스크톱 펼침 · 모바일 접힘**, 접으면 `참고 지표 ▸` 한 줄 (FR-018) ✅ **2026-09-02 구현.** `collapsed`를 `true`로 두고 **`xl:` 이상에서 CSS가 무시한다** — `window.matchMedia`로 초기값을 정하면 서버 렌더와 첫 클라이언트 렌더가 어긋난다(AGENTS.md §8). 토글 버튼은 `xl:hidden`이고 데스크톱 제목은 버튼이 아니다(늘 펼침이라 누를 것이 없다)

**Checkpoint**: 스토리 넷 전부 독립 동작 — [quickstart.md §4](quickstart.md) 통과

---

## Phase 7: Polish & Cross-Cutting Concerns

- [X] T056 [P] `frontend/src/components/stock/OrderPanelSlot.tsx` — 003이 채울 **빈 영역**만. 002는 내용을 넣지 않는다 (FR-025)
  - **파일을 만들지 않고 닫는다(2026-09-02).** 003이 `StockDetailShell`의 `<aside>`에 `OrderPanel`을 직접 붙였다(003 T079). 그 파일 주석이 *"002가 비워 둔 자리에 003이 붙였다"*로 남아 있고, 패널이 필요한 값은 **자기가 `GET /api/companies/{id}/order-panel`로 가져간다** — 002가 넘길 props가 없다.
  - 지금 `OrderPanelSlot.tsx`를 만들면 **아무도 렌더하지 않는 파일**이 되고, 다음 사람이 "왜 슬롯이 두 개인가"를 풀어야 한다. FR-025가 요구한 것은 *"002가 주문 UI를 만들지 않는다"*이고 그 결과는 이미 성립한다(헌법 V — 하지 않는 것).
- [X] T057 [P] 반응형 검증 — `spec/screens.md §8` 대조. 데스크톱·모바일 둘 다
  - **1440·390 두 뷰포트만 쟀다.** §8이 정한 Figma 프레임이 그 둘이고 그 둘은 통과다. ⚠️ **그 사이 구간은 재지 않았고, 거기에 FR-018 위반이 있다** — 요청 ㉔. "데스크톱·모바일 둘 다"를 "모든 폭"으로 읽으면 안 된다(코드리뷰 2026-09-02).
- [X] T058 **SC-001 면적 비율 측정** — 1급 ≥ 80%, 3급 ≤ 10%. **세로가 아니라 면적**([quickstart.md §5](quickstart.md))
- [X] T059 [P] **SC-006 측정** — 기간 탭·정렬·업종·시장 전환 1초 이내(95p)
- [ ] T060 전체 수동 검증 실행 — [quickstart.md](quickstart.md) §1~§4. 환율 삭제·재무 결손 시나리오 포함
  - ⚠️ **일부러 `[ ]`로 둔다.** 한때 `[~]`로 적었는데 이 저장소에서 그 표식을 쓰는 곳이 여기뿐이고 템플릿에도 없다 — `- [ ]`/`- [X]`만 훑는 도구·에이전트에게 **T060이 둘 다 아닌 것**이 되어 남은 2건이 조용히 사라진다(코드리뷰 2026-09-02).
  - **38/40 통과. 남은 2건은 DB 조작 시나리오**(§1 환율 삭제 · §4-10 업종 재무 비우기)로, 둘 다 **단위 테스트가 이미 단언**하고 있다(`PriceHeader.test.tsx` *"priceKrw가 null이면 원화 자리에 상수 문구"*, `MetricStrip.test.tsx` *"업종 평균이 없는 지표는 값이 있어도 안 그린다"*). 종단 확인만 미실행 — 아래 상세.
- [X] T061 [P] 툴팁 5개 문구 검수(002 오너) → `metric_help` 시드 반영을 001에 요청 (`spec/screens.md §10` 대기 항목)
  - 검수 완료. 요청 ⑱로 001에 넘겼다(시드 `caveat` 7행이 `다만`으로 시작 → 화면 라벨과 중복). 시드가 고쳐지면 002가 `stripCaveatPrefix()`를 지운다.

### 후속 — 차트에서 값 읽기 (2026-09-07 · S15P21E103-156 · MR !209)

`spec.md` FR-029·030·031과 SC-010으로 들어간 것이다. **US1~US4 밖의 후속**이라 Phase 번호를 새로 만들지 않고 여기 붙인다.

- [X] T062 `frontend/src/components/stock/ChartAxis.tsx` — 세로축 눈금·가로축 날짜·`[눈금 칸][플롯]` 한 줄 (FR-029)
  - **SVG 밖 HTML이다.** 차트가 `preserveAspectRatio="none"`이라 `<text>`를 넣으면 글자가 종목마다 다른 폭으로 찌그러진다. `ChartCursor`를 오버레이로 둔 것과 같은 사정이다.
  - **눈금 칸이 차트 위에 얹히는 것들의 기준 상자 밖에 있어야 한다.** 커서 오버레이는 플롯 폭 기준 `left: %`라, 칸이 안에 들어가면 눈금 폭만큼 통째로 오른쪽으로 밀린다. (토픽 핀도 같은 제약을 받았다 — 2026-09-21에 걷혔다.)
  - 세로 자리는 `ChartGrid.gridY`를 지난다 — 격자와 눈금이 몇 px 어긋나는 버그는 스크린샷으로만 보이고 테스트로는 안 잡혀서, 계산을 한 곳으로 모으고 그 공유를 테스트가 단언한다.
- [X] T063 `frontend/src/components/stock/ChartCursor.tsx` — 십자선 + 초점 점 + 읽음창 (FR-030)
  - **`role="slider"`다.** ←→로 봉을 옮기고 `aria-valuetext`가 그 봉의 값을 읽는다. 이 role이 값 변화를 스스로 알리므로 live 영역이 없다. 읽음창 패널은 같은 말이라 접근성 트리에서 뺐다.
  - 상태를 부모가 들지 않는다 — `PriceChart`가 들면 포인터가 움직일 때마다 봉 250개가 다시 그려진다.
  - 터치는 탭으로 짚는다. `pointermove`를 터치에서도 받으려면 `touch-action`을 꺼야 하고, 그러면 가격 영역 256px 위에서 세로 스크롤이 막힌다.
- [X] T064 `frontend/src/lib/stockTerms.ts` · `TermTooltip.tsx` · `HelpTooltip.tsx` — 차트 용어 7개 (FR-031)
  - 참고 지표 ⓘ와 **같은 컴포넌트**를 쓴다(`HelpTooltip`). `MetricTooltip`이 두 번째 소비자가 생기면서 그리로 올라갔다 — `AGENTS.md §10`.
  - 열림은 지표와 반대로 **스스로 갖는다.** 차트 ⓘ들은 범례·라벨·헤더에 흩어져 공통 부모가 없어서, 묶으려면 `StockDetailBody`가 툴팁을 알아야 하는 뒤집힌 의존이 생긴다. 대신 바깥 클릭으로 닫아 둘이 겹치지 않게 했다.
  - ⚠️ **문구 일곱 개가 초안이다.** T061이 지표 다섯 개에 했던 것과 같은 오너 검수가 필요하고, `metric_help`로 옮길지도 남아 있다(요청 ㉖).
- [X] T065 `frontend/src/lib/format.ts` — `formatCount`·`formatCompactCount`·`formatLocalPrice`·`formatYmd`
  - **`formatLocalPrice`가 이 후속의 판단이 모인 자리다** — 종목 통화 그대로 쓰고, 통화를 모르면 기호를 추측하지 않는다. 근거는 FR-029에 적었다.

> ⚠️ **브라우저에서 눈으로 확인하지 못했다.** T057~T060이 쓴 CDP 스크립트 경로가 이 세션에 없었고 확장도 연결되어 있지 않아, jsdom에서 눈금의 백분율 좌표와 태그 중첩까지만 봤다. **모바일 390px에서 눈금 칸이 플롯의 20%를 먹는 것**은 계산으로만 확인했고 실물을 보지 않았다 — 요청 ㉕의 남은 결정이다.

### T057·T058·T059·T060 실행 방법 — 브라우저를 설치하지 않았다

`playwright`를 넣으면 **공용 `package.json`이 바뀌고 ~150MB를 내려받는다.** 1회성 측정에 그럴 이유가 없어, 이미 깔린 Chrome을 **DevTools Protocol**로 몰았다 — Node 24의 내장 `WebSocket`이면 의존성이 0이다. 스크립트는 저장소 밖(스크래치패드)에 두었다.

`Emulation.setDeviceMetricsOverride`로 뷰포트를 1440×900 · 390×844에 고정하고(`screens.md §8`의 Figma 프레임), `getBoundingClientRect`로 실측했다.

> ⚠️ **T059는 프로덕션 빌드에서만 의미가 있다.** dev 서버는 요청마다 컴파일하므로 첫 클릭이 수 초가 된다. `next build` → `next start`로 재고, `/api` 프록시는 **프로덕션에서 `rewrites()`가 빈 배열**이라(실배포는 nginx가 한다) 측정용 20줄짜리 프록시를 따로 세웠다.
>
> ⚠️ **측정 대상을 착각할 뻔했다.** 처음 3100 포트에 띄우려다 `EADDRINUSE`가 났는데 그 포트는 이미 **Docker가 잡고 있었고 `/stocks/5`에 200을 주고 있었다** — 컨테이너 안의 다른 빌드다. 그걸 쟀으면 방금 만든 코드가 아닌 것을 측정한 결과가 나왔다.

### T058 — SC-001 실측 결과와 **고친 것 하나**

| 뷰포트 / 종목 | 1급 | 3급 | 판정 |
| --- | --- | --- | --- |
| 데스크톱 1440 · id=5 | **83.5%** | **8.0%** | ✅ |
| 데스크톱 1440 · id=11 | **83.5%** | **8.9%** | ✅ |
| 모바일 390 · 기본(접힘) | 91.6% | 3.2% | ✅ |
| 모바일 390 · 지표 펼침 | 79.4% | 16.1% | ⚠️ 아래 |

**분모는 002가 소유한 좌측 본문 열**이다(주문 패널 320 제외). `spec.md SC-001`에 분모가 적혀 있지 않아 `screens.md §8`의 실측치로 역산해 확정했다 — §8이 *"좌측 열 1020 + 주문 패널 320 우측 열, 전체 1117px"*, 지표는 380px이고, **8%는 이 분모에서만 나온다**(380×240 ÷ 1020×1117 ≈ 8.0%). 주문 패널을 분모에 넣으면 1급이 64%로 떨어져 80%가 구조적으로 불가능해진다.

**★ `xl:items-start`를 넣었다 — 없으면 SC-001이 깨진다.**

flex 기본값 `stretch`가 3급 유리 패널을 **뉴스 높이에 맞춰 늘렸다.** 내용은 232px인데 박스가 330px이 되고, 빈 98px이 그대로 3급 면적으로 잡혔다.

**실측 분모는 `1049×1045 = 1,096,205`다** — 위에서 확정한 *기준*은 §8의 `1020×1117`이지만 실제로 잰 열은 이 크기다(id=5 · 1440×900). 재현되게 그대로 적는다:

| | 지표 박스 | ÷ 1,096,205 |
| --- | --- | --- |
| 전 | 380×330 = 125,400 | **11.4%** ❌ |
| 후 | 380×232 = 88,160 | **8.0%** ✅ |

> ⚠️ **§8의 8%와 숫자가 같지만 경로가 다르다.** §8은 `380×240 ÷ 1020×1117 = 8.0%`, 실측은 `380×232 ÷ 1049×1045 = 8.0%`다. 두 계산이 우연히 같은 값에서 만난 것이고, 섞어 쓰면 **어느 쪽으로도 재현되지 않는다**(§8 분모에 실측 232를 넣으면 7.7%다). 코드리뷰가 이 뒤섞임을 잡았다(2026-09-02).

`xl:`로 한정한 이유: 모바일은 `flex-col`이라 `items-start`가 **폭**을 내용만큼 줄여 버린다.

> ⚠️ **모바일에서 지표를 펼치면 3급이 16.1%다.** 10% 안에 넣으려면 358×144에 3열 3행을 담아야 해서 **구조적으로 불가능**하다. `screens.md §8`이 *"모바일 기본 접힘"*을 정했고 그 기본 상태는 3.2%로 통과하므로, **SC-001은 기본 상태를 재는 기준**으로 읽었다. 펼치는 것은 사용자가 위계를 일부러 접고 상세를 요구한 행동이다 — 근거가 스펙에 없어 요청 ㉒로 적었다.
>
> ⚠️ `spec/plan.md §2`는 1급을 **70%**로, 002 `spec.md SC-001`은 **80%**로 적는다. 80%가 더 엄격하므로 통과가 둘 다 만족시키지만 문서 둘이 어긋난 것은 맞다(요청 ㉒). 기획 문서 쪽은 2026-09-17에 닫혔고 `spec.md SC-001`의 80%가 남는다.

**SC-001 앞절도 함께 쟀다** — *"현재가가 화면의 가장 큰 숫자"*: 페이지의 모든 보이는 텍스트 노드를 훑어 폰트 크기로 정렬했고, 최댓값이 `₩284,916` **36px**(현재가 영역 안)이었다. 달러는 20px에 그 **위**(top 163 < 191)다 — FR-008 배치대로다.

### T059 — SC-006 실측 (프로덕션 빌드, 시나리오당 20표본)

| 전환 | 첫 전환 p95 | 재방문 p95 | 전체 p95 | 최대 | 1초 초과 |
| --- | --- | --- | --- | --- | --- |
| 기간 탭 `1M↔1Y` | 86ms | 99ms | **86ms** | 99ms | **0건** |
| 정렬 | 228ms | 138ms | **144ms** | 228ms | **0건** |
| 업종 | 102ms | 152ms | **152ms** | 152ms | **0건** |
| 시장 | 130ms | 154ms | **140ms** | 154ms | **0건** |

**상한 1000ms에 대해 여유 6배 이상.** 클릭 시점부터 **새 내용이 페인트된 프레임까지** 쟀다(서명이 바뀐 뒤 `requestAnimationFrame` 한 번 더). 응답 시간만 재면 DOM은 바뀌었지만 아직 안 그려진 시점을 재게 된다.

업종만 표본 15인 이유: 기본값이 `반도체`라 첫 클릭이 `aria-pressed="true"`로 걸러졌다.

### T060 — 38/40. **실패 4건은 전부 내 측정이 틀린 것이었다**

기록해 둘 값이 있다 — *"실패했다"*는 결과를 그대로 믿으면 없는 버그를 고치게 된다.

| 항목 | 1차 판정 | 실제 |
| --- | --- | --- |
| §2-4 기간 탭이 핀·뉴스를 함께 갱신 | ✗ | **시드 탓.** 모든 종목의 토픽이 1개월 안에 있어 1M·3M 집합이 동일하다(id=5는 네 기간 모두 6건). "내용이 바뀌는가"로는 알 수 없어 **두 요청이 기간에 함께 묶였는가**로 바꿨다 — `1Y` 클릭 후 `chart?range=1Y`·`topics?range=1Y` 각 1건 확인 ✅ |
| §2-5 겹침 캡션 | ✗ | **★는 lucide `<Star aria-hidden>`이라 `innerText`에 없다**(AGENTS.md §6). 문구(`거래량 N.N×` + `주가 ±x.x%`)로 찾으니 `8/24 유가 반등 거래량 4.5× 주가 +1.5%` ✅ |
| §4-11 데스크톱 펼침 | ✗ | **숨은 버튼을 읽었다.** 토글은 `xl:hidden`이고 데스크톱 제목은 별도 `<p>`다. `aria-expanded=false`인 버튼이 DOM에 있지만 `display:none`이라 접근성 트리에도 없다. "보이는 지표 7개 + 토글 안 보임"으로 재니 ✅ |
| §4-12 접으면 한 줄 | ✗ | 위 때문에 데스크톱에서 시도했다. 모바일에서 재니 **접힘 40px/0개 ↔ 펼침 232px/7개** ✅ |

**진짜로 어긋난 것 2건:**

- **★ §1-6 MA60이 첫 봉부터 그려지지 않는다 — 시드 데이터 부족(요청 ㉓)**
  코드는 맞다(`PriceWindow.LOOKBACK = 60`, `displayDays() + LOOKBACK`). **`daily_price`에 종목당 정확히 90거래일**(2026-04-27~09-02)뿐이라 선행 구간이 없다.

  | range | 봉 | MA20 첫 값 | MA60 첫 값 |
  | --- | --- | --- | --- |
  | 1M | 21 | 0 ✅ | 0 ✅ |
  | 3M | 62 | 0 ✅ | **31** ❌ |
  | 6M | 90 | **19** ❌ | **59** ❌ |
  | 1Y | 90 | **19** ❌ | **59** ❌ |

  **`1Y`가 `6M`과 완전히 같은 차트다**(둘 다 90봉). 기간 탭 넷 중 둘이 구분되지 않는다 — 데모에서 드러난다. 002는 시드를 소유하지 않아 요청으로 남겼다.

- **§4-6 글자 크기가 FR-024의 `1/4`이 아니다(요청 ㉒)** — 현재가 36px · 지표값 14px = **1/2.6**. 1/4면 **9px**인데 가독 최소선 아래다. FR-024의 *"확연히 작다"*는 성립하고(1급 36 vs 3급 14), 괄호 안 `1/4`만 어긋난다. 숫자를 맞출지 문구를 고칠지 판단이 필요하다.

**남은 2건 — DB 조작 종단 확인**

되돌릴 수 있게 백업 테이블을 먼저 만드는 스크립트를 짰지만 실행이 권한 정책에 막혔다. 우회하지 않았다. 둘 다 단위 테스트가 이미 단언하므로 **미검증이 아니라 종단 미확인**이다.

```bash
# ① 환율 없음 (§1) — 백업 → 삭제 → 확인 → 복구
docker compose exec -T postgres psql -U penguinmilk -d penguinmilk -c \
  "CREATE TABLE _t060_fx AS SELECT * FROM fx_rate; DELETE FROM fx_rate;"
docker compose exec -T redis redis-cli DEL fx:usdkrw fx:usdkrw:last
#   → /stocks/5 원화 자리에 `환율 정보 없음`. 달러·차트·뉴스·지표 정상. /stocks/1 멀쩡
docker compose exec -T postgres psql -U penguinmilk -d penguinmilk -c \
  "INSERT INTO fx_rate SELECT * FROM _t060_fx; DROP TABLE _t060_fx;"

# ② 업종 재무 비우기 (§4-10 FR-023a)
docker compose exec -T postgres psql -U penguinmilk -d penguinmilk -c \
  "CREATE TABLE _t060_pbr AS SELECT company_id, pbr FROM financial_snapshot;
   UPDATE financial_snapshot SET pbr = NULL WHERE company_id IN
     (SELECT id FROM company WHERE industry = 'semiconductor');"
#   → 반도체 상세에서 PBR 칸이 **사라진다**(흐리게 남지 않는다). 나머지 6개 그대로
docker compose exec -T postgres psql -U penguinmilk -d penguinmilk -c \
  "UPDATE financial_snapshot f SET pbr = b.pbr FROM _t060_pbr b
     WHERE f.company_id = b.company_id; DROP TABLE _t060_pbr;"
```

**§1-9(상장 60거래일 미만 종목은 MA60을 아예 안 그린다)는 N/A** — 시드 48종목이 모두 90거래일을 가져 해당 종목이 없다. 요청 ㉓이 반영되면 함께 확인할 수 있다.
- [X] T062 [P] `runbook/sdd-guide.md` 부록 E에서 `lightweight-charts` 제거 요청 — 002가 유일한 소비처였다 (research.md R-01). **2026-09-01 확인 — 이미 제거됨**(007 오너가 8/31 부록 E 갱신 시 함께 처리)

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (1)**: `-9` 머지 후 즉시
- **Foundational (2)**: Setup 완료 후. **스토리 넷 전부를 막는다**
- **User Stories (3~6)**: Foundational 완료 후 병렬 가능. 순차라면 US1 → US2 → US3 → US4 (우선순위)
- **Polish (7)**: 원하는 스토리가 끝난 뒤

### User Story Dependencies

- **US1 (P1)**: Foundational 후 시작. 다른 스토리 의존 없음 🎯 **MVP**
- **US2 (P1)**: Foundational 후 시작. `T007 VolumeRatio`(Foundational)에 의존하고, 화면 조립은 US1의 차트 아래에 캡션·뉴스를 붙인다(2026-09-21까지는 `PriceChart` 위에 핀도 얹었다) — **백엔드는 완전 독립**, 프론트만 US1 뒤
- **US3 (P2)**: Foundational 후 시작. **완전 독립** (다른 화면)
- **US4 (P2)**: Foundational 후 시작. 백엔드 독립. 화면은 US1의 상세 페이지에 붙는다

### 스토리 밖 의존 (외부)

| 태스크 | 막는 것 | 풀리는 조건 |
| --- | --- | --- |
| ~~화면 전체~~ | ~~`S15P21E103-9`~~ | ✅ **풀렸다** (2026-09-01) — Next.js 15·`schema.d.ts`·`client.ts`·라우트 넷 다 `dev`에 있다 |
| **T028** 완성 | `S15P21E103-18` (001 US2) | `FxUnavailable.tsx` — **아직 없다.** `FxRateLabel.tsx`·`StaleFxBadge.tsx`는 있고 이것만 빠졌다 → T028은 임시 스텁 필요 |
| ~~T011~~ · **T023** | ~~`S15P21E103-19`~~ | ✅ `RetryCard.tsx` · `DelayedBadge.tsx` 둘 다 `dev`에 있다 — **T011은 스텁 없이 완료**, T023도 실물을 삽입하면 된다 |
| **FR-027** 검증 | `S15P21E103-20` (001 US4) | 001 `T068`이 `F/app/stocks/page.tsx` **비로그인 접근을 확인**한다. 002는 `security: []`(plan.md 헌법 VII)라 만들 것이 없고 별도 태스크를 두지 않는다 |
| ~~T032~~ | ~~`S15P21E103-101`~~ | ✅ 머지됨 — `topic_company` 있음 |
| ~~T028·T054~~ | ~~계약 정정 ①②~~ | ✅ 반영됨 (`-9` `d912955`) |

> ✅ **2026-09-01 — 공용 컴포넌트 차단이 거의 다 풀렸다.** `-19`(전역 셸)의 산출물이 `dev`에 머지돼
> `RetryCard`·`DelayedBadge`가 실물로 있고, `-18`의 `FxRateLabel`·`StaleFxBadge`도 있다.
> **남은 것은 `FxUnavailable.tsx` 하나뿐**이고 그건 T028만 쓴다.
>
> ⚠️ 다만 **Jira `-19`는 아직 "해야 할 일"이다** — 코드는 머지됐는데 티켓이 안 옮겨졌다. 001 오너 확인 필요.

### Within Each User Story

- 테스트를 먼저 쓰고 **실패를 확인**한 뒤 구현한다
- `calc/` 순수 함수 → Service → Controller → 프론트 컴포넌트 → 페이지 조립
- 스토리를 끝내고 다음 우선순위로 간다

### Parallel Opportunities

- Setup T002·T003·T004 동시
- Foundational T006·T008·T009·T010·T011·T012 동시 (T005 → T007만 순서)
- 각 스토리의 테스트 태스크 전부 동시
- `calc/` 구현끼리 동시 (다른 파일)
- **팀이 여럿이면 US1·US3를 다른 사람이 동시에** — 화면이 달라 충돌이 없다

---

## Parallel Example: User Story 1

```bash
# 테스트 넷을 함께 띄운다 (전부 다른 파일)
Task: "MovingAverageTest — 자기 포함 20/60, 선행 부족 null"
Task: "Week52PositionTest — 종가 기준 max/min"
Task: "ChartControllerTest — 3M 요청 시 첫 봉부터 ma60"
Task: "CompanyDetailControllerTest — 미국 fx 있음 / 국내 null"

# 순수 함수 둘을 함께
Task: "MovingAverage 구현"
Task: "Week52Position 구현"
```

---

## Implementation Strategy

### MVP First (US1만)

1. Phase 1 Setup
2. Phase 2 Foundational ← **여기가 스토리 넷을 막는다**
3. Phase 3 US1
4. **멈추고 검증**: [quickstart.md §1](quickstart.md)
5. 종목 상세가 목 데이터로 열리고 위계가 잡히면 `-10` 골격 완료 조건 충족

### Incremental Delivery

```
Setup + Foundational  →  기반
+ US1 (P1)            →  종목 상세          🎯 MVP · 데모 가능
+ US2 (P1)            →  뉴스 × 차트 연결    ★ 1차 데모 무기
+ US3 (P2)            →  스크리너
+ US4 (P2)            →  참고 지표          ★ 헌법 II 검증
+ Polish              →  SC 측정 · quickstart 전체
```

**US2까지가 이 서비스의 정의**다 — "뉴스와 주가를 한 화면에서". 시간이 모자라면 US3·US4보다 US2를 먼저 끝낸다.

---

## Notes

- `[P]` = 다른 파일, 의존 없음
- 스토리 하나 = Jira 이슈 하나 = 브랜치 하나 = `implement` 한 번 (런북 §5-3)
- 두 사람이 같은 스펙의 다른 스토리를 하면 이 파일의 체크박스가 충돌한다 — **양쪽 `[X]`를 합집합으로 취한다**
- 테스트가 실패하는 것을 **확인하고** 구현한다
- ⚠️ 표시 태스크는 외부 의존이 풀린 뒤 착수한다. 나머지를 먼저 하고 남긴다
