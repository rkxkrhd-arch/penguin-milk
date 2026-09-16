# Tasks (서빙): 과거 뉴스 열람과 과거 모의투자 US2~US5 (009-past-replay)

**Input**: `/specs/009-past-replay/` — [spec.md](spec.md) · [plan-serving.md](plan-serving.md) ·
[plan.md](plan.md)(US1) · [tasks.md](tasks.md)(US1)

**Tests**: 포함. 돈 경로를 셋 바꾸고(체결 코어·채점 스캔·주문 집계) FR-041·SC-011이 **빌드가 막는
장치**를 명시적으로 요구한다. 테스트가 구현보다 앞이며 **먼저 실패하는 것을 확인한 뒤** 구현한다.
돈 경로 MR은 리뷰어 2명이다(헌법 IX).

**Organization**: US2~US5다. US1(시장·뉴스 소급 적재)은 [tasks.md](tasks.md)의 `T001~`가 맡는다.
**번호를 `S`로 쓰는 이유는 그 목록과 겹치지 않기 위해서다.**

> **진행 상태** (2026-09-16): **0/90.** 시작 전이다. 서빙 코드는 아직 한 줄도 없다.
> US2 14 · US3 12 · US4 26 · US5 14, 그리고 스토리에 속하지 않는 것(1차 보호·계약·스키마·마무리)이 24다.
>
> **먼저 닫혀야 하는 것 셋.** 전부 009 밖이다.
>
> | 선행 | 없으면 | 막히는 태스크 |
> | --- | --- | --- |
> | **008 T031** — MR 파이프라인·머지 차단 | 누출 테스트가 빨개져도 머지를 못 막는다 | S15·S45의 **실효**(작성은 지금 한다) |
> | **007 T081** — 재무 수집을 새벽 체인에 | `financial_fact`가 비어 as-of로 거를 대상이 없다 | S38·S39 |
> | **US1 T011** — `news_day_status` 기록 | 날짜 선택기가 읽을 표가 없다 | S19·S20 |
>
> **S01~S09를 가장 먼저 한다.** 플레이 주문이 0건인 지금만 공짜다(FR-024).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 병렬 가능(다른 파일·미완 태스크 의존 없음) / **[Story]**: US2~US5
- 백엔드 경로는 `backend/src/main/java/com/penguinmilk/backend/` 접두사를 줄여 패키지부터 적는다

---

## Phase S-A — 1차를 먼저 지킨다 ★ 돈 경로

**Goal**: 플레이 주문이 생기기 전에 새는 여섯 곳을 막는다. **지금은 결과가 달라지지 않는다.**

**왜 먼저인가**: FR-024가 표로 적어 둔 여섯 곳이 전부 사용자 기준이라, 플레이가 시작된 뒤에 고치면
이미 섞인 값을 걷어내야 한다. 지금은 조인 조건 한 줄씩이고 기존 테스트가 전부 초록으로 남아야 한다.

- [ ] **S01** [P] `scoring/ScoringEngineIT`에 회귀 테스트 — `kind='replay'` 지갑의 미채점 주문이 T+1 채점에 **잡히지 않는다.** 지금은 잡히므로 실패를 먼저 확인한다
- [ ] **S02** `scoring/ScoringEngine`의 미채점 주문 스캔에 지갑 종류 조건을 넣는다 (S01 통과). 10분 폴링이 2020년 플레이 주문을 오늘 종가로 채점하는 것을 막는다
- [ ] **S03** [P] `wallet/OrderRepository` 집계 여섯의 회귀 테스트 — 확인율(전체·개인)·기여도·컷인 첫 매수·내 주문 목록·최근 매도에 `kind='replay'` 주문이 섞이지 않는다
- [ ] **S04** `wallet/OrderRepository`의 여섯 쿼리에 `orders.wallet_id`를 통한 `kind='live'` 조건을 넣는다 (S03 통과). **기존 테스트가 전부 그대로 초록인지 함께 본다** — 리플레이 주문 0건에서 결과가 달라지면 1차 회귀다
- [ ] **S05** [P] `order/OrderPlacementTest` — 체결 코어가 가격·환율·체결 시각을 **인자로** 받고, 같은 값이면 같은 결과를 낸다. 수수료·세금·평단 갱신이 실시간과 세션에서 한 산식인지
- [ ] **S06** `order/OrderPlacement`에서 체결 코어를 뽑아낸다 (S05 통과). 실시간 경로는 지금처럼 현재가·현재 환율·현재 시각을 구해 코어에 넘긴다. `wallet/Order`의 체결 시각도 인자로 받는다
- [ ] **S07** [P] `fx/FxGateTest`의 `atArgumentIsIgnored()`를 **뒤집는다** — `at`을 주면 그 시점 이하의 최신 고시값이 나온다. 지금은 무시가 계약이라 반드시 실패한다
- [ ] **S08** `fx/FxRateRepository`에 as-of 조회 메서드를 더하고 `fx/RedisFxGate`가 `at`이 있을 때 그 경로를 쓰게 한다 (S07 통과). `at`이 없으면 지금 동작 그대로다
- [ ] **S09** `Nf01FxConsistencyIT`·`NfConsistencyIT`·`RankingConsistencyIT` 셋이 그대로 초록인지 확인한다. **빨간불이면 머지하지 않는다**(헌법 IX)

**Checkpoint**: `./gradlew check` 초록. 1차 동작이 그대로이고 플레이가 들어올 자리가 비었다.

---

## Phase S-B — 계약과 스키마

**Goal**: 코드보다 계약이 먼저다. `contract/OpenApiDiffTest`가 계약 없는 구현을 머지 차단으로 막는다.

- [ ] **S10** `specs/001-foundation/contracts/openapi.yaml`에 공유 파라미터 `AsOfDate`를 더하고 뉴스 네 경로가 `$ref`로 받게 한다. 응답에 그 날의 **백필 여부와 토픽 건수**를 싣는다(FR-013이 미생성과 0건을 가른다). `x-fr: 009 FR-009, FR-011`
- [ ] **S11** 같은 파일에 `# ── replay (009) ──` 배너와 `replay` 태그를 열고 [plan-serving.md](plan-serving.md) §계약의 경로 열셋을 쓴다. **되돌리는 경로를 만들지 않는 것이 계약이다**(SC-012)
- [ ] **S12** [P] `cd frontend && pnpm gen:api`로 `src/api/schema.d.ts` 재생성. **직접 편집하지 않는다**
- [ ] **S13** [P] `contract/ReplayContractTest` — 009 소유 경로를 springdoc `/v3/api-docs`와 대조. 005 `NewsContractTest`와 같은 방식
- [ ] **S14** `Vn__과거_모의투자_표를_세운다.sql`과 `specs/001-foundation/schema.sql`을 **함께** 고친다 — 새 표 넷(`scenario_preset`·`replay_session`·`replay_week_metric`·`replay_week_view`)과 `orders.replay_week`. 정의는 [plan-serving.md](plan-serving.md) §데이터 모델 그대로. **`V1`은 편집하지 않는다.** `schema/SchemaSyncIT`가 대조한다
- [ ] **S15** [P] `arch/ReplaySourceScanTest` — `replay` 패키지에서 `QuoteService`·무인자 `getUsdKrwRate()`·`OffsetDateTime.now()`·`LocalDate.now()`·`Instant.now()`를 금지한다. `arch/FxSourceScanTest`의 소스 스캔 방식을 그대로 복제한다 (SC-011)
- [ ] **S16** `arch/ConstitutionArchTest`의 원화 환산 허용 패키지에 `replay`를 더한다. **저수준 접근 허용 목록에는 더하지 않는다** — 그대로 두면 커서를 Redis에 두는 일이 자동으로 막힌다
- [ ] **S17** S15를 **일부러 부숴서** 확인한다 — `replay`에 `QuoteService` 참조를 한 줄 넣었을 때 그 테스트만 빨개지는지
- [ ] **S18** `replay/package-info.java`와 `replay/AsOfCursor` — **무엇을 하지 않는가**를 선언하고, 커서 값(세션·회차·주차·주차 종료일·지갑)을 정의한다. 이 패키지의 모든 조회가 첫 인자로 받는다

**Checkpoint**: 계약과 스키마가 서고, 금지 목록을 빌드가 안다.

---

## Phase S-C: User Story 2 — 과거 날짜의 뉴스 열람 (P2) 🎯 첫 사용자 가치

**Goal**: 날짜를 고르면 그 날 토픽이 지구본과 브리핑 패널에 함께 나온다. 아무것도 고르지 않으면
1차와 똑같다.

**Independent Test**: 이미 채운 창 하나만 있어도 검증된다. 창 안의 날짜는 토픽이 나오고, 창 밖은
미생성 안내가 나오며, 창 안인데 토픽 0건인 날은 1차의 빈 상태 문구가 나온다.

**as-of 게이트를 걸지 않는다**(FR-015). 채점이 없는 순수 조회다.

- [ ] **S19** [P] [US2] `replay/NewsDayStatusRepository` + 테스트 — US1이 채운 `news_day_status`에서 열람 가능한 날짜 목록과 날짜별 토픽 건수를 읽는다. **쓰지 않는다**
- [ ] **S20** [US2] `GET /api/news/coverage` 구현 (S19). 달력이 이것만 읽는다(FR-008). **창 셋 사이가 비어 있는 것이 정상으로 보여야 한다**
- [ ] **S21** [P] [US2] `topic/NewsDateResolverTest` — 날짜 인자를 그대로 쓰고, 없으면 지금처럼 적재된 최신 날짜를 쓴다
- [ ] **S22** [US2] `topic/NewsDateResolver`에 날짜 인자를 더하고 소비처 넷에 전달한다 (S21). **날짜를 정하는 곳은 여전히 여기 하나다**
- [ ] **S23** [US2] 뉴스 컨트롤러 넷에 `date` 파라미터를 더하고, 응답에 백필 여부와 토픽 건수를 싣는다
- [ ] **S24** [P] [US2] `frontend/src/lib/__tests__/newsDate.test.ts` — `dateOrNull`이 잘못된 형식을 오늘로 떨어뜨린다(400을 내지 않는다). `lib/industry.ts`의 `industryOrNull`과 같은 모양
- [ ] **S25** [US2] `frontend/src/lib/news.ts`에 **요청 URL과 쿼리 키를 함께 만드는 함수 하나**를 두고 여섯 훅이 공유하게 한다. `lib/search.ts`의 `searchParams()`를 `queryKeys.ts`가 그대로 키로 쓰는 형태를 베낀다 (S7)
- [ ] **S26** [US2] `frontend/src/lib/queryKeys.ts`의 뉴스 키에 날짜 축을 더한다. **빠뜨리면 어제 캐시가 오늘 탭에 나온다**
- [ ] **S27** [P] [US2] `frontend/src/components/news/DatePicker.tsx` — `◀ ▶` 하루 이동, 가운데를 누르면 달력, `오늘로` 버튼(FR-010·FR-012). **열람 가능 구간과 미생성 구간을 눈으로 구분한다**(FR-010). 색은 `@theme` 토큰만, 실패는 `AreaState`(toast 금지)
- [ ] **S28** [US2] `frontend/src/app/news/page.tsx`에서 날짜를 **URL이 소유**하게 한다 — `useSearchParams` + `router.replace`, `useState` 사본 없음. Suspense 경계는 `app/stocks/page.tsx`의 형태를 따른다. 국가는 지금처럼 URL에 두지 않는다(FR-017)
- [ ] **S29** [US2] 주소 생성 함수를 `frontend/src/lib/routes.ts`에 둔다. 화면에서 문자열을 잇지 않는다
- [ ] **S30** [P] [US2] `DatePicker` 테스트 — 기본값이 오늘일 때 **요청에 `date`가 붙지 않는다**(FR-009). 미생성 날짜에서 문구가 나오고 **직전 날짜가 지워지지 않는다**(FR-013). 토픽 0건인 날에 그 문구가 뜨지 않는다(SC-005). 부르면 나올 응답을 일부러 넣어 가짜 초록불을 막는다
- [ ] **S31** [US2] 열람 가능 구간이 언제부터인지 화면에서 알 수 있게 한다(FR-014). **창 셋이라 "언제부터"가 하나가 아니다** — 목록으로 보인다
- [ ] **S32** [US2] SC-004(1초, 95백분위)를 `lib/perf.ts`의 기존 계측으로 잰다. 그리고 **종목 상세의 관련 뉴스와 차트 토픽 마커가 넓어진 구간을 그대로 보는지** 확인한다 — 조회가 이미 구간 인자를 받으므로 계약도 화면도 고치지 않는다(FR-016)

**Checkpoint**: 과거 뉴스가 열린다. US1이 채운 창을 화면으로 검증할 수 있다.

---

## Phase S-D: User Story 3 — 시나리오 선택과 지갑 격리 (P3)

**Goal**: 문제를 골라 들어가면 플레이 지갑 ₩10,000,000이 새로 생기고 세션이 시작된다.

**Independent Test**: 세션을 시작하고 바로 종료하는 것만으로, 실시간 지갑 잔고와 랭킹 순위가 1원도
1계단도 움직이지 않는 것을 확인할 수 있다.

- [ ] **S33** [P] [US3] `replay/ScenarioPresetRepositoryTest` — 목록 쿼리가 `reviewed`와 커버리지를 **둘 다** 본다. 해설 없이 확정된 프리셋이 없다(스키마 CHECK). 길이가 4~26주 밖이거나 확정 창을 벗어난 프리셋이 목록에 오르지 않는다 (FR-021·SC-006)
- [ ] **S34** [US3] 프리셋 셋을 확정 창에서 만들고 사람이 검수해 해설과 함께 확정한다(FR-020·FR-049-A). **SC-006의 네 조건을 전부 만족해야 한다**: 길이 4~26주이되 착수 시점 셋은 **12주 이하**, 구간 전체가 확정 창 안, 사람 검수 통과, 해설 존재. 그리고 **사건 발생일보다 2주 이상 앞에서 시작한다**(FR-005-A — 그 부분을 깎으면 문제가 성립하지 않는다). **해설에 정답을 적지 않는다** — 무슨 일이 있었는지만 적는다
- [ ] **S35** [US3] `GET /api/replay/presets` 구현 (S33). 타임라인 히트맵 자료를 함께 싣는다(FR-019)
- [ ] **S36** [P] [US3] `replay/ReplaySessionIT` — ① 시작하면 `kind='replay'` 지갑이 `SEED_KRW`로 생긴다 ② 같은 문제를 다시 풀면 `run_id`가 다른 새 회차이고 지갑이 다시 `SEED_KRW`에서 시작한다(FR-023) ③ 진행 중인데 새로 시작하면 `409`
- [ ] **S37** [US3] `wallet/Wallet`에 종류와 회차를 받는 생성자를 더한다. 지금은 `(userId, cashKrw)` 둘뿐이다. 시드는 `Constants.SEED_KRW`를 그대로 쓴다
- [ ] **S38** [US3] `replay/ReplaySession` 엔티티와 `replay/ReplaySessionService` — 시작·조회·종료 (S36). 사용자당 하나(FR-027)는 **부분 유니크 인덱스**가 보장한다
- [ ] **S39** [US3] `POST /api/replay/sessions` · `GET .../current` · `POST .../finish` 구현
- [ ] **S40** [US3] ★ **격리 증명** `replay/ReplayIsolationIT` — 과거 플레이 열 회차를 매매까지 돌린 뒤 **실시간 지갑 잔고 0원 · 랭킹 0계단 · 확인율 불변 · 기여도 불변 · 주문 목록 건수 불변 · 플레이 주문의 T+1 채점 0건**(SC-003). S02·S04가 여기서 값을 한다
- [ ] **S41** [P] [US3] `frontend/src/components/shell/AccountMenu.tsx`에 `과거 모의 투자` 진입점을 더한다(FR-018). **좌측 레일에 두지 않는다**(S8) — `navItems.ts`의 "네 개다" 결정을 뒤집지 않고 `SideNav.test.tsx`의 모드 토글 가드도 그대로 통과한다
- [ ] **S42** [US3] `frontend/src/app/replay/page.tsx` — 타임라인 + 히트맵 + 프리셋 목록
- [ ] **S43** [US3] `frontend/src/lib/replay.ts` 훅과 쿼리 키. 세션 상태는 서버가 소유하므로 **Zustand에 사본을 두지 않는다**
- [ ] **S44** [US3] 세션 중 화면 가장자리 글로우(FR-026)와 종료 후 흔적 없음(FR-025)

**Checkpoint**: 들어갔다 나올 수 있고, 격리가 테스트로 증명된다.

---

## Phase S-E: User Story 4 — 주 단위 진행과 as-of 게이트 (P4) ★ 최대 리스크

**Goal**: 한 주씩 전진하며 그 시점에 존재하던 정보만 보고 매매한다. 되돌릴 수 없다.

**Independent Test**: 커서를 임의 주차에 두고 그 세션이 호출하는 모든 조회의 응답을 모아, 커서
종료일보다 뒤의 날짜를 가진 레코드가 한 건도 없는지 확인한다.

- [ ] **S45** [P] [US4] `replay/WeekCursorIT` — ① 한 주씩만 전진(FR-028) ② 뒤로 가는 요청 `409`(FR-029) ③ 여러 주 건너뛰기 `409` ④ **같은 요청을 두 번 보내면 두 번째가 `409`**(중복 전진 없음, Clarifications 2026-09-15)
- [ ] **S46** [US4] 전진을 **낙관적 갱신 한 문장**으로 구현한다 (S45). 영향 행 0이면 거절. 클라이언트가 보낸 주차는 일치 확인에만 쓴다(FR-042)
- [ ] **S47** [US4] `POST .../advance` 구현. `finish`의 `skip`은 전진이 아니라 종료다(FR-032)
- [ ] **S48** [P] [US4] `replay/ReplayQueryRepositoryTest` — 모든 조회가 커서를 **필수 인자로** 받고 조건이 FR-035의 표, 곧 [plan-serving.md](plan-serving.md) §재사용 표의 as-of 조건과 같다
- [ ] **S49** [US4] `replay/ReplayQueryRepository` 구현 (S48) — 가격·토픽·포지션. 전부 `<= week_end_on`
- [ ] **S50** [US4] **커서 없이 게이트에 도달하면 오류로 실패한다**(fail-closed). 빈 결과로 대체하지 않고 로그·지표에 남긴다(FR-036, Clarifications)
- [ ] **S51** [P] [US4] `ai/tests/test_week_metrics.py` — 주차 재무가 **공시일 기준**이다. 2월 공시분과 5월 공시분이 둘 다 있을 때 3월 커서는 2월 것만 본다 (SC-013)
- [ ] **S52** [US4] `ai/backfill/week_metrics.py` — 프리셋 확정 시 주차마다 `compute_snapshot(..., as_of=주차_종료일)`을 그대로 불러 `replay_week_metric`에 넣는다 (S51). **산식을 Java에 다시 쓰지 않는다**(FR-038·S4). 007 T081 선행
- [ ] **S53** [US4] 업종 평균은 순수 함수 `company/calc/IndustryMetricAverage`를 그대로 쓰고 **입력만** `replay_week_metric`에서 뽑는다. 뷰 `industry_metric_avg`는 건드리지 않는다 — 읽는 코드가 없다
- [ ] **S54** [P] [US4] `replay/ReplayValuationServiceTest` — 평가가 그 주차 종가로만 되고 Redis 현재가를 읽지 않는다
- [ ] **S55** [US4] `replay/ReplayValuationService` 구현 (S54). `wallet/AssetValuationService.valuate()`를 부르지 않는다 — 그 안이 현재가와 현재 환율을 읽는다(FR-037)
- [ ] **S56** [US4] `GET .../week` — 주차 화면 네 가지와 as-of 배지 값(FR-033·FR-040). **기사 본문은 없다**(FR-009-A) — 제목·테마·톤만 보인다
- [ ] **S57** [P] [US4] `replay/ReplayOrderIT` — ① 체결가가 그 주차 종가 ② 환산이 그 주차 환율(SC-010) ③ 거래일 없는 주차는 매매 `409`, 평가만(FR-030) ④ 국내 종목 `400`(FR-022) ⑤ **체결 시각이 주차 종료일**이다
- [ ] **S58** [US4] `replay/ReplayOrderService` — S06의 체결 코어에 주차 종가·주차 환율·주차 종료일을 넘긴다 (S57). **돈 계산은 한 곳에서만 돈다**
- [ ] **S59** [US4] `POST .../orders/preview` · `POST .../orders` · `GET .../order-panel` 구현
- [ ] **S60** [US4] `POST .../views` — 그 주차에 연 토픽을 `replay_week_view`에 남기고, 체결에는 `orders.replay_week`를 채운다(FR-047의 원천)
- [ ] **S61** [P] [US4] `frontend/src/components/replay/WeekScreen.tsx` — 네 가지 + `3주차 / 12주` 진행 바(FR-031) + as-of 배지. **`이전 주` 버튼을 만들지 않는다**
- [ ] **S62** [P] [US4] `frontend/src/components/replay/AsOfBadge.tsx` — 값은 응답이 싣고 오고 화면이 계산하지 않는다
- [ ] **S63** [US4] 체결 다이얼로그와 컷인은 1차 것을 그대로 쓰고 **주차 표기만 더한다**(FR-034). 새 컴포넌트를 만들지 않는다
- [ ] **S64** [US4] `남은 기간 건너뛰고 결과 보기`(FR-032) — 누르면 즉시 채점으로 가고 이후 매매 경로가 없다
- [ ] **S65** [P] [US4] `WeekScreen` 테스트 — 화면 어디에도 되돌리는 조작이 없다. 렌더 결과가 아니라 **실제로 일어난 일**을 단언한다
- [ ] **S66** [US4] ★ `replay/ReplayAsOfLeakIT` — 프리셋 전수 × 주차 전수를 돌며 세션 응답의 **모든 날짜 필드**를 재귀로 훑어 커서 이후가 0건임을 단언한다. **필드 이름을 열거하지 않는다** — 열거하면 새 필드가 검사에서 빠진다 (SC-001)
- [ ] **S67** [US4] 픽스처를 **커서 이후에 데이터가 반드시 존재하도록** 만든다. 없으면 "안 샜다"가 아니라 "샐 것이 없었다"가 되어 초록불이 가짜가 된다
- [ ] **S68** [US4] 배지와 본문의 대조를 S66의 판정에 더한다 — 배지 날짜와 화면 데이터의 최신 날짜가 어긋난 사례 0건 (SC-002)
- [ ] **S69** [US4] 되돌리기 차단을 **요청으로** 확인한다 — 주소·API를 통틀어 0개(SC-012)
- [ ] **S70** [US4] SC-016(주차 전진 → 네 가지 표시 1초, 95백분위)을 잰다. 못 지키면 토픽 조회부터 미리 만든다(S3)

**Checkpoint**: 커서 이후 데이터가 새지 않고, 그 사실을 빌드가 지킨다.

---

## Phase S-F: User Story 5 — 즉시 채점과 해설 (P5)

**Goal**: 구간이 끝나는 즉시 채점이 돌고, 해설과 주차별 판단 이력이 보인다.

**Independent Test**: 주차별 주문과 시계열을 고정값으로 넣고 채점을 돌려 손 계산과 맞춘다.

- [ ] **S71** [P] [US5] `replay/calc/BenchmarkTest` — 같은 기간 S&P500 매수 후 보유와 전액 현금. **구간 양끝 종가의 비율**이고 `change_pct`를 누적하지 않는다
- [ ] **S72** [US5] `replay/calc/Benchmark` 구현 (S71). US1이 채운 `macro_daily(variable='spx')`를 읽는다. **구멍이 있으면 열을 숨기고 사유를 적는다 — 보간하지 않는다**(FR-044)
- [ ] **S73** [P] [US5] `replay/calc/ExcessReturnTest` — 초과수익률. **코드가 0줄이라 전부 신규다**
- [ ] **S74** [US5] `replay/calc/ExcessReturn` 구현 (S73)
- [ ] **S75** [P] [US5] `replay/calc/FxEffectTest` — 환율 효과. **1차 것을 못 쓴다** — `wallet/AssetValuationService`에 있고 Redis 현재가와 현재 환율을 읽는 서비스다. 주차 환율로 도는 순수 함수를 새로 만든다
- [ ] **S76** [US5] `replay/calc/FxEffect` 구현 (S75)
- [ ] **S77** [P] [US5] `replay/ReplayScoringTest` — 주차 시계열을 만들어 `scoring/Scorecard`의 최대 낙폭·기여도에 넣었을 때 **1차와 같은 값**이 나온다(FR-045·SC-007). 두 순수 함수는 그대로 쓴다
- [ ] **S78** [US5] 주차별 시계열을 만든다. 1차는 `ranking_snapshot`에서 나오는데 세션에는 없다 — 주차 종가 평가값으로 만든다
- [ ] **S79** [US5] `replay/ReplayScoringService` — 구간 단위 채점 진입점(FR-043). 기존 T+1 메서드는 인자 0개 전량 스캔이라 **부르지 않는다**. 확인율은 1차 `scoring/CheckRate`를 그대로 쓴다(FR-046)
- [ ] **S80** [US5] `GET /api/replay/runs/{runId}/scorecard` · `GET /api/replay/runs` 구현. **응답에 순위·등수가 없다**(FR-048). **본인 회차만 조회된다**(헌법 VII)
- [ ] **S81** [P] [US5] `frontend/src/components/replay/Scorecard.tsx` — 초과수익률·최대 낙폭·기여도·환율 효과·확인율·벤치마크
- [ ] **S82** [P] [US5] `frontend/src/components/replay/Commentary.tsx` — 해설을 **채점 화면에서만** 보인다(FR-049-A). 주차 화면 응답에 해설이 실리지 않는 것을 테스트로 굳힌다. **채점 화면 100%에 해설이 있고 진행 중 노출이 0건**이다(SC-018)
- [ ] **S83** [P] [US5] `frontend/src/components/replay/DecisionTimeline.tsx` — `replay_week_view`와 `orders.replay_week`의 **차집합**으로 `3주차에 팬데믹 뉴스를 보고도 안 팔았다`가 나온다
- [ ] **S84** [US5] 랭킹에 반영되지 않는 것을 테스트로 굳힌다 — 랭킹 갱신이 `KIND_LIVE`를 하드코딩해 구조상 이미 성립한다(FR-048)

**Checkpoint**: 다섯 스토리가 전부 독립적으로 동작한다.

---

## Phase S-G — Polish

- [ ] **S85** [P] 2차 화면에 면책 문구를 둔다(FR-049). 문구는 상수로
- [ ] **S86** [P] 접근성 — as-of 배지와 진행 바에 `sr-only` 설명, 아이콘 버튼에 `aria-label`. **호버로만 되는 정보를 만들지 않는다**
- [ ] **S87** 1차 회귀 전수 — `./gradlew check` · `pnpm test` · `pytest`. 날짜를 건드리지 않은 뉴스 페이지와 세션 밖 종목 상세·주문이 1차와 똑같은지 본다(SC-014)
- [ ] **S88** [P] 새 가드를 **일부러 부숴서** 확인한다 — S15(소스 스캔)·S66(누출)·S45(커서)·S40(격리) 넷에 대해 무엇을 부수면 그 테스트만 빨개지는지 적는다
- [ ] **S89** SC 대조표 — US2~US5 몫의 SC에 측정값을 채운다. **SC-015(26주 완주율 70%)는 자동으로 못 재므로** 사용자 테스트 일정에 붙인다
- [ ] **S90** [P] `glossary.md §8`에 `리플레이`를 내부 용어로 더한다(스펙 정정 사항). Cushion MCP가 연결되면 바로 넣는다

---

## 의존 관계

```
S-A (1차 보호) ─→ S-B (계약·스키마) ─┬─→ S-C US2 ── 독립. 창 하나만 있어도 돈다
                                      └─→ S-D US3 ─→ S-E US4 ─→ S-F US5
US1 T011 (news_day_status) ──────────────→ S19·S20
007 T081 (재무 수집) ────────────────────→ S52
008 T031 (파이프라인) ───────────────────→ S15·S66의 실효
```

**S-A를 가장 먼저 한다.** 플레이 주문이 0건인 지금만 공짜다. S-D가 시작되면 값이 섞이기 시작한다.

**US2는 US1의 완료를 기다리지 않는다.** 이미 채운 창 하나면 충분하다.

### 병렬 기회

- S-A의 테스트 넷(S01·S03·S05·S07)은 전부 다른 파일이고 지금 전부 실패해야 한다
- S-C 이후 백엔드(S33~S40·S45~S60·S71~S80)와 프론트(S24~S31·S41~S44·S61~S65·S81~S83)를 다른 사람이
- S-F의 순수 함수 넷(S71·S73·S75·S77)

---

## Notes

- 태스크 하나 또는 논리적 묶음마다 커밋한다. **브랜치 하나에 커밋 하나**가 이 레포의 관례다
- 스키마를 고칠 때는 `schema.sql`과 `Vn`을 **함께** 고친다. `V1`은 동결이다
- `seed/R__*.sql`을 편집하지 않는다. 내용이 바뀌면 `TRUNCATE`가 다시 돈다
- 돈 경로 MR은 리뷰어 2명이고, 테스트가 구현보다 먼저다(헌법 IX)
