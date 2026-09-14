# Tasks: 과거 뉴스 열람과 과거 모의투자 (009-past-replay)

**Input**: `/specs/009-past-replay/` — [spec.md](spec.md) · [plan.md](plan.md) · [research.md](research.md) · [data-model.md](data-model.md) · [contracts/](contracts/) · [quickstart.md](quickstart.md)

**Tests**: 포함. 헌법 IX가 돈 경로(체결·지갑·환율·랭킹·손익 분해)의 테스트 선행을 요구하고, 이 기능은
돈 경로를 셋 바꾼다. 그리고 FR-041·SC-011이 **빌드가 막는 장치**를 명시적으로 요구한다. 각 스토리에서
테스트 태스크가 구현 태스크보다 앞이며, **먼저 실패하는 것을 확인한 뒤** 구현한다.

**Organization**: 스펙의 US1~US5 우선순위(P1~P5) 그대로. 스토리 하나가 독립 배포 단위다.

> **진행 상태** (2026-09-14): **0/112.** 시작 전이다.
>
> **먼저 닫혀야 하는 것 셋.** 전부 009 밖의 이슈다.
>
> | 선행 | 없으면 | 막히는 태스크 |
> | --- | --- | --- |
> | **008 T031** — MR 파이프라인·머지 차단 | 누출 0건 테스트가 빨개져도 머지를 못 막는다 | T018·T019의 **실효**(작성은 지금 한다) |
> | **007 T081** — 재무 수집을 새벽 체인에 | `financial_fact`가 비어 as-of로 거를 대상이 없다 | T072·T073 주차 재무 |
> | **007 SC-004·SC-011** — 오매핑 20건 재검수 | 구간을 늘리면 오매핑도 함께 는다 | T035 백필 품질 판정 |
>
> **예산 결정이 구간 길이를 정한다**(스펙 §12-1). FR은 값에 종속되지 않게 쓰였고 코드도 그렇게 짠다.
> 지금 예산 60,000크레딧과 실측 하루 188토픽으로 계산하면 **약 10개월**이다([research R1](research.md)).
>
> **2026-09-14에 `7889ae5 fix(007)`이 들어왔다.** 캘린더 적재가 `DO NOTHING`으로 바뀌면서 FR-001의
> "이미 있는 행은 다시 만들지 않는다"가 이미 충족됐고, 휴장일 원천 결정이 009로 넘어왔다. T023이 그 자리다.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 병렬 가능(다른 파일·미완 태스크 의존 없음) / **[Story]**: US1~US5
- 경로 규약: 백엔드 `backend/src/main/java/com/penguinmilk/backend/`, 프론트 `frontend/src/`,
  파이프라인 `ai/`, 마이그레이션 `backend/src/main/resources/db/migration/` (plan Project Structure)
- 아래에서 백엔드 경로는 `backend/…/backend/` 접두사를 줄여 패키지부터 적는다

---

## Phase 1: Setup — 계약 먼저

**이 레포는 계약이 먼저다.** `contract/OpenApiDiffTest.java:81-88`이 계약에 없는 경로의 구현을
머지 차단으로 막는다. 그래서 코드보다 `openapi.yaml`이 앞이다.

- [ ] T001 `specs/001-foundation/contracts/openapi.yaml`에 공유 파라미터 `AsOfDate`를 더하고 `news (005)` 절의 네 경로(`/api/news/globe`·`/topics`·`/overlaps`·`/headlines`)가 `$ref`로 받게 한다. `GlobeView`에 `covered: boolean`을 더한다(FR-013이 "미생성"과 "그 날 0건"을 가른다). `x-fr: 009 FR-009, FR-011` 표기
- [ ] T002 같은 파일에 `# ── replay (009) ──` 배너와 `replay` 태그를 열고 [contracts/README.md §2](contracts/README.md)의 경로 12개를 쓴다. 되돌리는 경로를 만들지 않는 것이 계약이다(SC-012)
- [ ] T003 [P] `cd frontend && pnpm gen:api`로 `src/api/schema.d.ts` 재생성. **직접 편집하지 않는다**(`frontend/AGENTS.md:203`)
- [ ] T004 [P] `contract/ReplayContractTest.java` — 009 소유 경로를 springdoc `/v3/api-docs`와 대조. 005 `NewsContractTest`와 같은 방식이고 `ContractDocs`를 그대로 쓴다

---

## Phase 2: Foundational (모든 스토리 선행)

**⚠️ 이 페이즈 완료 전에는 어떤 US도 시작하지 않는다.**

여기에 **1차를 지키는 작업 셋**이 들어 있다(T012~T017). 리플레이 주문이 아직 0건이라 **결과가
달라지지 않으므로**(FR-050 안전) 지금 넣는 것이 가장 싸다. 나중에 넣으면 이미 섞인 데이터를 걷어내야 한다.

### 스키마

- [ ] T005 `V3__과거_모의투자_표를_세운다.sql`과 `specs/001-foundation/schema.sql`을 **함께** 고친다 — `macro_daily` CHECK에 `sp500` 추가, 새 표 다섯(`backfill_coverage`·`scenario_preset`·`replay_session`·`replay_week_metric`·`replay_week_view`), `orders.replay_week SMALLINT NULL` 추가. 정의는 [data-model.md](data-model.md) 그대로. **`V1`은 편집하지 않는다**
- [ ] T006 `schema/SchemaSyncIT`가 두 파일의 pg_dump 대조를 통과하는지 확인. 어긋나면 T005로 되돌아간다

### as-of 게이트의 뼈대

- [ ] T007 [P] `replay/package-info.java` — **무엇을 하지 않는가**를 선언한다(`order`·`ranking`·`scoring`의 `package-info` 관례). 금지 목록은 [contracts/asof-gate.md §3](contracts/asof-gate.md)
- [ ] T008 `replay/AsOfCursor.java` — `sessionId`·`runId`·`weekNo`·`weekEndOn`·`walletId`. `replay`의 모든 조회 메서드가 **첫 인자로 받는다**(선택 인자가 아니다)
- [ ] T009 `arch/ConstitutionArchTest.java:112-113`의 원화 환산 허용 패키지에 `replay`를 더한다. **`:31-32`의 저수준 접근 목록에는 더하지 않는다** — 그대로 두면 커서를 Redis에 두는 일이 자동으로 막힌다(R7·R8)
- [ ] T010 `arch/ReplaySourceScanTest.java` — `replay` 패키지에서 `QuoteService`·무인자 `getUsdKrwRate()`·`OffsetDateTime.now()`·`LocalDate.now()`·`Instant.now()`를 금지한다. `arch/FxSourceScanTest.java`의 소스 스캔 방식을 그대로 복제한다 (SC-011)
- [ ] T011 T010을 **일부러 부숴서** 확인한다 — `replay`에 `QuoteService` 참조를 한 줄 넣었을 때 그 테스트만 빨개지는지 본다

### 1차를 지키는 셋 ★ 돈 경로 — 테스트 먼저, 리뷰어 2명

- [ ] T012 [P] `scoring/ScoringEngineIT.java`에 회귀 테스트 추가 — `kind='replay'` 지갑의 미채점 주문이 T+1 채점에 **잡히지 않는다**. 지금은 잡힌다(실패를 먼저 확인)
- [ ] T013 `scoring/ScoringEngine.java:133`의 `findByScoredAtIsNullOrderByExecutedAtAsc()`에 지갑 종류 조건을 넣는다 (T012 통과). 10분 폴링이 리플레이 주문을 오늘 종가로 채점하는 것을 막는다
- [ ] T014 [P] `wallet/OrderRepository` 집계 여섯 개(`:18·31·39·52·68·103`)의 회귀 테스트 — 확인율·기여도·컷인 판정·내 주문 목록에 `kind='replay'` 주문이 섞이지 않는다
- [ ] T015 `wallet/OrderRepository.java`의 여섯 쿼리에 `orders.wallet_id`를 통한 `kind='live'` 조건을 넣는다 (T014 통과). **리플레이 주문이 0건인 지금은 결과가 달라지지 않아야 한다** — 기존 테스트가 전부 초록인지 함께 본다
- [ ] T016 [P] `order/OrderPlacementTest` — 체결 코어가 가격·환율·체결시각을 **인자로** 받고 같은 값이면 같은 결과를 내는지. 수수료·세금·평단 갱신이 실시간과 세션에서 한 산식인지
- [ ] T017 `order/OrderPlacement.java:68`에서 체결 코어를 뽑아낸다 (T016 통과). 실시간 경로는 지금처럼 `quoteService.getQuote`·`fxGate.getUsdKrwRate()`·`now()`를 구해 코어에 넘긴다. `wallet/Order.java:112`의 `executedAt`도 인자로 받는다

### 환율 as-of

- [ ] T018 [P] `fx/FxGateTest.java:166-176`의 `atArgumentIsIgnored()`를 **뒤집는다** — `at`을 주면 그 시점 이하의 최신 고시값이 나온다. 지금은 무시가 계약이라 반드시 실패한다
- [ ] T019 `fx/FxRateRepository`에 `findTopByAsOfLessThanEqualOrderByAsOfDesc(Instant)`를 더하고 `fx/RedisFxGate.java:62-87`이 `at`이 있을 때 그 경로를 쓰게 한다 (T018 통과). `at`이 없으면 지금 동작 그대로다
- [ ] T020 `Nf01FxConsistencyIT`·`NfConsistencyIT`·`RankingConsistencyIT` 세 개가 그대로 초록인지 확인한다. **빨간불이면 머지하지 않는다**(헌법 IX)

**Checkpoint**: `./gradlew check` 초록. 1차 동작이 그대로이고, 리플레이가 들어올 자리가 비어 있다.

---

## Phase 3: User Story 1 — 과거 시장 데이터 소급 적재 (P1) 🎯 MVP

**Goal**: 확정 구간 안의 어느 날이든 거래일 여부·종가·환율·S&P500 종가를 답할 수 있게 한다. 화면을
만들지 않고 **나머지 전부가 읽을 바닥을 깐다.**

**Independent Test**: 확정 구간 안의 임의 날짜 30개를 질의해 네 값이 모두 나오고, 두 번 질의해도 같은
값이 나온다.

**⚠️ 순서가 정해져 있다**: 일봉 → 달력 → 환율. 거래일 여부를 종가 유무로 판정하므로 종가가 먼저이고,
`FxGate`의 stale 판정이 달력을 읽으므로 달력이 환율보다 먼저다(R2).

### 커버리지 기록 — 다른 전부가 이것을 읽는다

- [ ] T021 [P] [US1] `ai/tests/test_coverage.py` — 파티션 완료 시 `backfill_coverage`에 한 행, 재실행은 `DO NOTHING`으로 멱등
- [ ] T022 [US1] `ai/common/coverage.py` 구현 (T021 통과). `dataset`·`scope`·`covered_on` upsert 한 함수

### 일봉과 지수

- [ ] T023 [P] [US1] `ai/tests/test_calendar_backfill.py` — ① `calendar_rows(start, end)`가 구간을 만든다 ② 주말이 아니어도 **그 시장의 종가가 없는 날은 거래일이 아니다** ③ 기존 행을 덮지 않는다(`7889ae5`가 넣은 `DO NOTHING`이 소급 경로에서도 유지되는지)
- [ ] T024 [US1] `ai/collector/batch_daily.py:152`의 `calendar_rows(start, days=365)`를 `calendar_rows(start, end)`로 바꾸고 `--calendar-from/--calendar-to`를 낸다. **거래일 여부를 넣기 전에 `daily_price`로 판정한다** (T023 통과)
- [ ] T025 [US1] 스케줄러(`infra/scheduler/pipeline-daily.sh:167-169`)가 지금처럼 앞으로 1년을 유지하는지 확인한다. 소급은 백필 명령이 한 번만 돈다
- [ ] T026 [P] [US1] `ai/tests/test_daily_backfill.py`에 구간 교체 가드 회귀 추가 — `plan_window_replacement`(`batch_daily.py:398-426`)의 "받은 행이 기존보다 적으면 지우지 않는다"가 **소급 구간을 나눠 받을 때 조용한 스킵을 만들지 않는지**
- [ ] T027 [US1] 소급 일봉 적재를 구간 인자로 돌리고 `backfill_coverage`에 `dataset='daily_price'`를 남긴다
- [ ] T028 [P] [US1] `ai/tests/test_batch_macro.py`에 `sp500` 추가 — 변수 집합 네 곳의 거울이 맞는지
- [ ] T029 [US1] S&P500 수집 — `ai/collector/price_kis.py:417 fetch_overseas_daily`에 `SPY`를 태워 `macro_daily(variable='sp500')`에 종가를 넣는다. 거울 넷을 함께 고친다: `ai/collector/batch_daily.py:51`·`ai/common/dictionaries.py:22`·`seed/pipeline/generate_mock.py:97`·테스트 (T028 통과)

### 환율

- [ ] T030 [P] [US1] `ai/tests/test_fx_backfill.py` — ① 이미 가진 날짜를 건너뛴다 ② 통신 오류가 런을 죽이지 않고 재시도 목록에 남는다 ③ **`macro_daily`와 `fx_rate` 양쪽에 쓴다**
- [ ] T031 [US1] `ai/collector/batch_daily.py:328-340 fetch_fx_series`에 스킵·재시도 목록을 넣고 `fx_rate`(as_of = 그 날 11:00 KST) 적재를 더한다 (T030 통과). 일 1,000회 한도를 두 번 태우지 않는 것이 스킵의 목적이다

### 백필 가드

- [ ] T032 [P] [US1] `ai/tests/test_backfill.py`에 사전 가드 테스트 추가 — ① 상한을 넘는 구간은 **파티션을 하나도 처리하지 않고** 예상 소모와 남은 예산을 알린다 ② 디스크 여유가 임계 미만이면 시작하지 않는다
- [ ] T033 [US1] `ai/backfill/run.py`의 루프 **앞에** 사전 크레딧 추정(파티션 수 × 최근 실측 하루 평균)과 `shutil.disk_usage` 확인을 넣는다 (T032 통과). 지금 `:128-138`의 사후·누적 가드는 그대로 둔다
- [ ] T034 [US1] 백필이 파티션을 끝낼 때 `backfill_coverage`에 `dataset='topic'`을 남긴다 (T022 사용)

### 실행과 판정

- [ ] T035 [US1] 확정 구간을 실제로 백필한다. **007 오매핑 재검수(SC-004·SC-011)가 닫힌 뒤에 판단한다** — 구간이 늘면 오매핑도 는다. 예상 소모와 실제 소모를 기록해 차이가 20% 이내인지 본다(SC-009)
- [ ] T036 [US1] 재개 검증(SC-008) — 임의 지점에서 죽이고 같은 명령을 다시 실행해 **끝난 파티션의 재처리가 0건**이고 결과가 끊김 없이 실행한 것과 일치하는지 본다
- [ ] T037 [US1] [quickstart.md](quickstart.md) US1 표의 확인 항목을 전부 돌린다 — 임의 날짜 30개에 네 값, 두 번 질의 동일, `FxGate.getUsdKrwRate(과거)`가 stale이 아님
- [ ] T038 [US1] 채운 구간과 구멍을 기록한다. 이 값이 달력 UX 밀도와 프리셋 개수의 입력이다(R1)

**Checkpoint**: 과거 방향이 채워졌다. US2~US5가 읽을 바닥이 섰다.

---

## Phase 4: User Story 2 — 과거 날짜의 뉴스 열람 (P2)

**Goal**: 뉴스 페이지에서 날짜를 고르면 그 날의 토픽이 지구본과 브리핑 패널에 함께 나온다. 아무것도
고르지 않으면 1차와 똑같다.

**Independent Test**: 1차 미니 백필 구간(거래일 18일, 2026-06-10~07-03)만 있어도 검증할 수 있다. 구간
안의 날짜는 토픽이 나오고 밖의 날짜는 미생성 안내가 나온다.

**as-of 게이트를 걸지 않는다**(FR-015). 채점이 없는 순수 조회라 2020년 토픽을 보면서 오늘 주가를 봐도 된다.

### 백엔드

- [ ] T039 [P] [US2] `topic/NewsDateResolverTest` — `resolve(LocalDate)`가 인자를 그대로 쓰고, 인자가 없으면 지금처럼 `max(occurred_on)`을 쓴다
- [ ] T040 [US2] `topic/NewsDateResolver.java:36`의 `resolve()`에 `LocalDate` 인자를 더하고 소비처 넷(`NewsGlobeService:77`·`TopicCardService:107·143`·`NewsOverlapService:63`)에 전달한다 (T039 통과). **날짜를 정하는 곳은 여전히 여기 하나다**
- [ ] T041 [P] [US2] `replay/CoverageRepository` + 테스트 — `backfill_coverage`에서 열람 가능한 범위와 그 안의 구멍을 읽는다
- [ ] T042 [US2] `GET /api/news/coverage` 구현 (T002 계약). 달력이 이것만 읽는다(FR-008)
- [ ] T043 [US2] 네 컨트롤러(`NewsGlobeController`·`NewsTopicController`·`NewsOverlapController`·`NewsHeadlineController`)에 `@RequestParam(required=false) date`를 더한다
- [ ] T044 [US2] `GlobeView`에 `covered`를 채운다 — 커버리지 밖이면 거짓. **토픽 0건과 구분된다**(FR-013·SC-005)

### 프론트엔드

- [ ] T045 [P] [US2] `frontend/src/lib/__tests__/newsDate.test.ts` — `dateOrNull`이 잘못된 형식을 오늘로 떨어뜨린다(400을 내지 않는다). `lib/industry.ts:53`의 `industryOrNull`과 같은 모양
- [ ] T046 [US2] `frontend/src/lib/news.ts`에 **URL과 쿼리 키를 함께 만드는 함수 하나**를 두고 여섯 훅이 공유하게 한다. `lib/search.ts:93 searchParams()`를 `queryKeys.ts:100`이 그대로 키로 쓰는 형태를 베낀다 (R12)
- [ ] T047 [US2] `frontend/src/lib/queryKeys.ts:76-92`의 뉴스 키에 날짜 축을 더한다. **빠뜨리면 어제 캐시가 오늘 탭에 나온다** — 같은 사고의 기록이 `:79-83·86-91` 주석에 있다
- [ ] T048 [P] [US2] `frontend/src/components/news/DatePicker.tsx` — `◀ ▶` 하루 이동, 가운데를 누르면 달력, `오늘로` 버튼. 달력에서 **열람 가능 구간과 미생성 구간을 눈으로 구분**한다(FR-010). 색은 `@theme` 토큰만, 상태는 `AreaState`(toast 금지)
- [ ] T049 [US2] `frontend/src/app/news/page.tsx`에서 날짜를 **URL이 소유**하게 한다 — `useSearchParams` + `router.replace`, `useState` 사본 없음. Suspense 경계는 `app/stocks/page.tsx:101`의 형태를 따른다. `lib/globe/store.ts:13-15`의 "국가는 URL에 두지 않는다"는 그대로다(FR-017)
- [ ] T050 [US2] 주소 생성 함수를 `frontend/src/lib/routes.ts`에 둔다. 화면에서 문자열을 잇지 않는다(`frontend/AGENTS.md:567`)
- [ ] T051 [P] [US2] `frontend/src/components/news/__tests__/DatePicker.test.tsx` — 기본값이 오늘일 때 **요청에 `date`가 붙지 않는다**(FR-009). 미생성 날짜에서 문구가 나오고 직전 날짜가 지워지지 않는다. 부르면 나올 응답을 일부러 넣어 가짜 초록불을 막는다(`SideNav.test.tsx:163` 방식)
- [ ] T052 [US2] [quickstart.md](quickstart.md) US2 표를 돌린다. **SC-004(1초, 95백분위)**를 `lib/perf.ts`의 기존 계측으로 잰다

**Checkpoint**: 과거 뉴스가 열린다. US1이 채운 범위를 화면으로 확인할 수 있다.

---

## Phase 5: User Story 3 — 시나리오 선택과 지갑 격리 (P3)

**Goal**: `과거 모의 투자`로 들어가 프리셋을 고르면 플레이 지갑 ₩10,000,000이 새로 생기고 세션이 시작된다.

**Independent Test**: 세션을 시작하고 바로 종료하는 것만으로, 실시간 지갑 잔고와 랭킹 순위가 1원도
1계단도 움직이지 않는 것을 확인할 수 있다.

### 프리셋

- [ ] T053 [P] [US3] `ai/tests/test_presets.py` — 후보가 4~26주이고 구간 전체가 커버리지 안에 든다
- [ ] T054 [US3] `ai/backfill/presets.py` — `keyword_daily.spike_ratio`(뉴스 급증)와 `daily_price`의 20일 변동성을 겹쳐 후보를 뽑아 `scenario_preset`에 `reviewed=false`로 넣는다 (T053 통과)
- [ ] T055 [US3] 후보를 사람이 검수해 30~50개를 `reviewed=true`로 확정한다. **`품질이 낮을 수 있습니다`라고 써 붙이고 내보내지 않는다**(FR-020)
- [ ] T056 [P] [US3] `replay/ScenarioPresetRepositoryTest` — 목록 쿼리가 `reviewed`와 커버리지를 **둘 다** 본다
- [ ] T057 [US3] `GET /api/replay/presets` 구현 (T056 통과). 타임라인 히트맵 자료를 함께 싣는다(FR-019)

### 세션과 지갑

- [ ] T058 [P] [US3] `replay/ReplaySessionIT` — ① 시작하면 `kind='replay'` 지갑이 `SEED_KRW`로 생긴다 ② 같은 프리셋 재플레이는 `run_id`가 다른 새 회차다 ③ 진행 중인데 새로 시작하면 `409`
- [ ] T059 [US3] `wallet/Wallet.java`에 `kind`·`runId`를 받는 생성자를 더한다. 지금은 `(userId, cashKrw)` 2개짜리뿐이다. 시드는 `Constants.SEED_KRW`를 그대로 쓴다
- [ ] T060 [US3] `replay/ReplaySession.java` 엔티티와 `replay/ReplaySessionService` — 시작·조회·종료 (T058 통과). 사용자당 하나는 **부분 유니크 인덱스**가 보장한다(앱에서 세지 않는다)
- [ ] T061 [US3] `POST /api/replay/sessions` · `GET /api/replay/sessions/current` · `POST /api/replay/sessions/{id}/finish` 구현
- [ ] T062 [US3] ★ **격리 증명 테스트** `replay/ReplayIsolationIT` — 과거 플레이 10회차를 매매까지 돌린 뒤 **실시간 지갑 잔고 변화 0원, 랭킹 순위 변화 0계단**(SC-003). 확인율·기여도·컷인·내 주문 목록도 함께 본다(T013·T015가 여기서 값을 한다)

### 프론트엔드

- [ ] T063 [P] [US3] `frontend/src/components/shell/AccountMenu.tsx:128-136`에 `과거 모의 투자` 진입점을 더한다. **좌측 레일에 두지 않는다** — `navItems.ts:35`의 "네 개다" 결정을 뒤집지 않고, `SideNav.test.tsx:145-153`의 모드 토글 가드도 그대로 통과한다 (R13)
- [ ] T064 [US3] `frontend/src/app/replay/page.tsx` — 10년 타임라인 + 뉴스 급증 × 변동성 히트맵 + 프리셋 목록
- [ ] T065 [US3] `frontend/src/lib/replay.ts` 훅과 `lib/queryKeys.ts`에 리플레이 키. 세션 상태는 서버가 소유하므로 **Zustand에 사본을 두지 않는다**(`frontend/AGENTS.md:439-456`)
- [ ] T066 [US3] 세션 중 화면 가장자리 글로우(FR-026)와 종료 후 흔적 없음(FR-025)을 확인한다

**Checkpoint**: 들어갔다 나올 수 있고, 지갑이 섞이지 않는다는 것이 테스트로 증명된다.

---

## Phase 6: User Story 4 — 주 단위 진행과 as-of 게이트 (P4) ★ 최대 리스크

**Goal**: 한 주씩 전진하며 그 시점에 존재하던 정보만 보고 매매한다. 되돌릴 수 없다.

**Independent Test**: 커서를 임의 주차에 두고 그 세션이 호출하는 모든 조회의 응답을 모아, 커서 종료일보다
뒤의 날짜를 가진 레코드가 한 건도 없는지 확인한다.

### 커서

- [ ] T067 [P] [US4] `replay/WeekCursorIT` — ① 한 주씩만 전진한다 ② 뒤로 가는 요청이 `409` ③ 여러 주 건너뛰기가 `409` ④ 같은 요청을 두 번 보내면 두 번째가 `409`(중복 전진 없음)
- [ ] T068 [US4] 전진을 **낙관적 갱신 한 문장**으로 구현한다 — `UPDATE … SET current_week = current_week + 1 WHERE id = ? AND current_week = ? AND status = 'active'`, 영향 행 0이면 거절 (T067 통과). 클라이언트가 보낸 주차는 일치 확인에만 쓴다(FR-042)
- [ ] T069 [US4] `POST /api/replay/sessions/{id}/advance` 구현. `finish`의 `skip`은 전진이 아니라 종료다(FR-032)

### 세션 전용 읽기 경로

- [ ] T070 [P] [US4] `replay/ReplayQueryRepositoryTest` — 모든 조회 메서드가 커서를 **필수 인자로** 받고, 조건이 [asof-gate.md §2](contracts/asof-gate.md)의 표와 같다
- [ ] T071 [US4] `replay/ReplayQueryRepository` 구현 — 가격·토픽·포지션 조회. 전부 `<= weekEndOn` (T070 통과)
- [ ] T072 [P] [US4] `ai/tests/test_week_metrics.py` — 주차 재무가 **공시일 기준**이고 회계기간 기준이 아니다. 2월 공시분과 5월 공시분이 둘 다 있을 때 3월 커서는 2월 것만 본다 (SC-013)
- [ ] T073 [US4] `ai/backfill/week_metrics.py` — 프리셋 확정 시 주차마다 `compute_snapshot(..., as_of=주차_종료일)`(`ai/collector/financial.py:161`)을 그대로 불러 `replay_week_metric`에 넣는다 (T072 통과). **산식을 Java에 다시 쓰지 않는다**(R9). 007 T081이 닫혀야 채울 팩트가 있다
- [ ] T074 [US4] 업종 평균은 기존 순수 함수 `company/calc/IndustryMetricAverage`를 그대로 쓰고 **입력만** `replay_week_metric`에서 뽑는다. 뷰 `industry_metric_avg`는 건드리지 않는다 — 읽는 코드가 없다(R9)
- [ ] T075 [P] [US4] `replay/ReplayValuationServiceTest` — 평가가 그 주차 종가로만 되고 Redis 현재가를 읽지 않는다
- [ ] T076 [US4] `replay/ReplayValuationService` 구현 (T075 통과). `wallet/AssetValuationService.valuate()`를 부르지 않는다 — 그 안이 현재가와 현재 환율을 읽는다(FR-037)

### 주차 화면과 체결

- [ ] T077 [US4] `GET /api/replay/sessions/{id}/week` — 주차 화면 네 가지(주가 변화·그 주 토픽·그 시점 재무·포트폴리오 변화)와 as-of 배지 값(FR-033·FR-040)
- [ ] T078 [P] [US4] `replay/ReplayOrderIT` — ① 체결가가 그 주차 종가다 ② 환산 환율이 그 주차 시점 환율이다(SC-010) ③ 거래일이 없는 주차는 매매가 `409`이고 평가만 된다(FR-030) ④ 국내 종목은 `400`(FR-022)
- [ ] T079 [US4] `replay/ReplayOrderService` — T017의 체결 코어에 주차 종가·주차 환율·주차 종료일을 넘긴다 (T078 통과). **돈 계산은 한 곳에서만 돈다**
- [ ] T080 [US4] `POST .../orders/preview` · `POST .../orders` · `GET .../order-panel` 구현
- [ ] T081 [US4] `POST .../views` — 그 주차에 연 토픽을 `replay_week_view`에 남긴다. 체결에는 `orders.replay_week`를 채운다(FR-047의 원천)

### 프론트엔드

- [ ] T082 [P] [US4] `frontend/src/components/replay/WeekScreen.tsx` — 네 가지 + `3주차 / 21주` 진행 바 + as-of 배지. **`이전 주` 버튼을 만들지 않는다**
- [ ] T083 [P] [US4] `frontend/src/components/replay/AsOfBadge.tsx` — 값은 응답이 싣고 오고 화면이 계산하지 않는다
- [ ] T084 [US4] 체결 다이얼로그와 컷인은 1차 것을 그대로 쓰고 **주차 표기만 더한다**(FR-034). 새 컴포넌트를 만들지 않는다
- [ ] T085 [US4] `남은 기간 건너뛰고 결과 보기` — 누르면 즉시 채점으로 가고 이후 매매 경로가 없다(FR-032)
- [ ] T086 [P] [US4] `frontend/src/components/replay/__tests__/WeekScreen.test.tsx` — 화면 어디에도 되돌리는 조작이 없다. 렌더 결과가 아니라 **실제로 일어난 일**을 단언한다(`frontend/AGENTS.md:575-592`)

### 누출 0건 ★

- [ ] T087 [US4] `replay/ReplayAsOfLeakIT` — 구간 20개 × 주차 전수를 돌며 세션 응답의 **모든 날짜 필드**를 재귀로 훑어 `weekEndOn` 이후가 0건임을 단언한다. 필드 이름을 열거하지 않는다 — 열거하면 새 필드가 검사에서 빠진다 (SC-001)
- [ ] T088 [US4] 픽스처를 **커서 이후에 데이터가 반드시 존재하도록** 만든다. 없으면 "안 샜다"가 아니라 "샐 것이 없었다"가 되어 초록불이 가짜가 된다
- [ ] T089 [US4] 배지와 본문의 대조를 T087의 판정 항목에 더한다 — 배지 날짜와 그 화면 데이터의 최신 날짜가 어긋난 사례 0건 (SC-002)
- [ ] T090 [US4] 되돌리기 차단을 **요청으로** 확인한다 — 주소·API를 통틀어 0개인지 [quickstart.md](quickstart.md) US4의 `curl` 시나리오로 본다 (SC-012)

**Checkpoint**: 커서 이후 데이터가 새지 않고, 그 사실을 빌드가 지킨다.

---

## Phase 7: User Story 5 — 즉시 채점과 판단 이력 (P5)

**Goal**: 구간이 끝나는 즉시 채점이 돌고, 몇 주차에 무엇을 사고팔았는지가 타임라인으로 보인다.

**Independent Test**: 주차별 주문 목록과 시계열을 고정값으로 넣고 채점을 돌려, 초과수익률·최대 낙폭·
종목별 기여도·환율 효과가 손으로 계산한 값과 일치하는지 본다.

- [ ] T091 [P] [US5] `replay/calc/BenchmarkTest` — 같은 기간 S&P500 매수 후 보유와 전액 현금 수익률. **구간 양끝 `value`의 비율**이고 `change_pct`를 누적하지 않는다
- [ ] T092 [US5] `replay/calc/Benchmark` 구현 (T091 통과). `macro_daily(variable='sp500')`를 읽는다. **지수에 구멍이 있으면 열을 숨기고 사유를 적는다 — 보간하지 않는다**(FR-044)
- [ ] T093 [P] [US5] `replay/calc/ExcessReturnTest` — 초과수익률. **코드가 0줄이라 전부 신규다**(R10)
- [ ] T094 [US5] `replay/calc/ExcessReturn` 구현 (T093 통과)
- [ ] T095 [P] [US5] `replay/ReplayScoringTest` — 주차별 시계열을 만들어 `scoring/Scorecard.mddPct`·`contributions`에 넣었을 때 **1차와 같은 값**이 나온다(SC-007). 두 순수 함수는 그대로 쓴다
- [ ] T096 [US5] 주차별 시계열을 만든다. 1차는 `ranking_snapshot`(userId 기준)에서 나오는데 세션에는 그 스냅샷이 없다 — 주차 종가 평가값으로 만든다(R10)
- [ ] T097 [P] [US5] `replay/calc/FxEffectTest` — 환율 효과. **`wallet/AssetValuationService:132-138`의 `Pnl.of`는 못 쓴다** — Redis 현재가와 현재 환율을 읽는 서비스다(R10). 주차 환율로 도는 순수 함수를 새로 만든다
- [ ] T098 [US5] `replay/calc/FxEffect` 구현 (T097 통과)
- [ ] T099 [US5] `replay/ReplayScoringService` — 구간 단위 채점 진입점. `ScoringEngine.scoreT1()`은 인자 0개 전량 스캔이라 **부르지 않는다**(R10). 확인율은 1차 `scoring/CheckRate`를 그대로 쓴다(FR-046)
- [ ] T100 [US5] `GET /api/replay/runs/{runId}/scorecard` · `GET /api/replay/runs` 구현. **응답에 순위·등수 필드가 없다**(FR-048)
- [ ] T101 [P] [US5] `frontend/src/components/replay/Scorecard.tsx` — 초과수익률·최대 낙폭·기여도·환율 효과·확인율·벤치마크
- [ ] T102 [P] [US5] `frontend/src/components/replay/DecisionTimeline.tsx` — 주차별 판단 이력. `replay_week_view`와 `orders.replay_week`의 **차집합**으로 `3주차에 팬데믹 뉴스를 보고도 안 팔았다`가 나온다
- [ ] T103 [US5] 랭킹에 반영되지 않는 것을 확인한다 — `ranking/RankingRefresher.java:56·73`이 `KIND_LIVE`를 하드코딩해 구조상 이미 성립한다. 테스트로 굳힌다(FR-048)
- [ ] T104 [US5] [quickstart.md](quickstart.md) US5 표를 돌린다. **환율 효과와 초과수익률은 1차와 대조할 대상이 없으므로 손 계산과 맞춘다**

**Checkpoint**: 다섯 스토리가 전부 독립적으로 동작한다.

---

## Phase 8: Polish & Cross-Cutting

- [ ] T105 [P] 2차 화면에 면책 문구를 둔다(FR-049). 문구는 상수로(`frontend/AGENTS.md:369-370`)
- [ ] T106 [P] 접근성 — as-of 배지와 진행 바에 `sr-only` 설명, 아이콘 버튼에 `aria-label`. **호버로만 되는 정보를 만들지 않는다**(`frontend/AGENTS.md:489-516`)
- [ ] T107 1차 회귀 전수 — `./gradlew check` · `cd frontend && pnpm test` · `cd ai && pytest`. 날짜를 건드리지 않은 뉴스 페이지와 세션 밖 종목 상세·주문이 1차와 똑같은지 본다(SC-014)
- [ ] T108 [P] 새로 만든 가드를 **일부러 부숴서** 확인한다 — T010(소스 스캔)·T087(누출)·T067(커서)·T062(격리) 넷에 대해 무엇을 부수면 그 테스트만 빨개지는지 적는다
- [ ] T109 SC 대조표를 만든다 — SC-001~SC-015에 측정값을 채운다. **SC-015(26주 완주율 70%)는 자동으로 못 재므로** 사용자 테스트 일정에 붙인다
- [ ] T110 [P] Cushion 문서 둘을 반영한다 — `glossary.md §8`에 `리플레이`를 내부 용어로, `spec/features.md`에 2차 기능 ID 구간. **MCP 서버 `cushion`이 연결되면** 바로 넣는다
- [ ] T111 [P] 프론트엔드 주석 여섯 곳의 끊어진 `009` 참조를 고친다. **대상이 정해진 뒤에** 한다 — 근거는 [spec.md](spec.md)의 "상위 문서 정정 사항"과 [research.md](research.md) R14
- [ ] T112 `seed/R__007_replay.sql`을 새로 만든다(필요하면). **기존 `R__` 파일에 줄을 더하지 않는다** — 체크섬이 바뀌면 `TRUNCATE`가 다시 돈다(`S15P21E103-172`)

---

## Dependencies & Execution Order

### 페이즈 의존

- **Phase 1 (계약)**: 의존 없음. 계약이 없으면 `OpenApiDiffTest`가 구현을 막는다
- **Phase 2 (Foundational)**: Phase 1 완료 후. **모든 US를 막는다**
- **Phase 3~7 (US1~US5)**: Phase 2 완료 후. 다만 아래 스토리 간 의존이 있다
- **Phase 8 (Polish)**: 원하는 스토리가 끝난 뒤

### 스토리 간 의존 — 완전히 독립적이지 않다

```
US1 (소급 적재) ─┬─→ US2 (뉴스 열람)      … 커버리지 기록을 읽는다
                 ├─→ US3 (프리셋)          … 백필된 구간에서만 만든다
                 └─→ US5 (벤치마크)        … S&P500 원천이 US1에 있다
US3 (세션·지갑) ──→ US4 (주차 진행)        … 커서가 세션에 붙는다
US4 ─────────────→ US5 (채점)              … 채점할 대상이 US4에서 나온다
```

**US2만 US1의 일부로도 검증된다** — 1차 미니 백필 구간(거래일 18일)이면 화면이 돈다. 그래서 US1의
실행(T035)을 기다리지 않고 T038 전에 시작할 수 있다.

### 스토리 안에서

- 테스트가 구현보다 먼저이고, **먼저 실패하는 것을 확인한다**
- 순수 함수 → 리포지토리 → 서비스 → 엔드포인트 → 화면
- 돈 경로(T012~T020·T062·T078·T091~T098)는 **리뷰어 2명**(헌법 IX)

### 병렬 기회

- Phase 1의 T003·T004
- Phase 2의 테스트 T012·T014·T016·T018 (전부 다른 파일)
- Phase 3의 T021·T023·T026·T028·T030·T032
- Phase 6에서 백엔드(T070~T081)와 프론트(T082~T086)를 다른 사람이
- Phase 7의 순수 함수 넷(T091·T093·T095·T097)

---

## Parallel Example: Phase 2 돈 경로 테스트

```bash
# 테스트 넷을 함께 쓴다. 전부 다른 파일이고 지금은 전부 실패해야 한다.
Task: "scoring/ScoringEngineIT에 리플레이 주문 T+1 제외 회귀 테스트"
Task: "wallet/OrderRepository 집계 여섯 개의 지갑 종류 회귀 테스트"
Task: "order/OrderPlacementTest — 체결 코어 인자화"
Task: "fx/FxGateTest의 atArgumentIsIgnored 뒤집기"
```

---

## Implementation Strategy

### MVP (US1까지)

1. Phase 1 계약 → 2. Phase 2 Foundational → 3. Phase 3 US1 → **멈추고 판정**

US1은 화면이 없어서 데모할 것이 없지만, **나머지 넷이 전부 여기에 선다.** 백필이 460시간짜리
작업이라(10년 기준) 가장 먼저 시작해야 하고, 예산 결정을 기다리는 동안 US2~US5의 앞부분을 짤 수 있다.

### 증분 전달

1. Setup + Foundational → 1차가 그대로인 채 자리가 선다
2. US1 → 과거 방향이 채워진다
3. US2 → **첫 사용자 가치.** 과거 뉴스가 열린다. 채점이 없어 as-of 게이트를 기다리지 않는다
4. US3 → 들어갔다 나올 수 있고 지갑이 격리된다
5. US4 → 학습 루프가 돈다. **여기가 최대 리스크다**
6. US5 → 결론이 보인다

### 병렬 팀

Foundational 이후 셋으로 가른다.

- **파이프라인** — US1 전체(T021~T038), US4의 주차 재무(T072~T073)
- **백엔드** — US3·US4·US5의 서버(T056~T062·T067~T081·T091~T100)
- **프론트엔드** — US2 화면(T045~T052), US3~US5 화면(T063~T066·T082~T086·T101~T102)

US2 백엔드(T039~T044)는 작아서 프론트 담당이 함께 가져가도 된다.

---

## Notes

- `[P]` = 다른 파일, 미완 태스크 의존 없음
- 태스크 하나 또는 논리적 묶음마다 커밋한다. **브랜치 하나에 커밋 하나**가 이 레포의 관례다(`mr` 스킬)
- 체크포인트에서 멈춰 스토리를 독립적으로 검증한다
- 스키마를 고칠 때는 `schema.sql`과 `Vn`을 **함께** 고친다. `V1`은 동결이다
- `seed/R__*.sql`을 편집하지 않는다. 내용이 바뀌면 `TRUNCATE`가 다시 돈다
