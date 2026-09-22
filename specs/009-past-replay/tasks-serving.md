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

- [X] **S01** [P] `scoring/ScoringEngineIT`에 회귀 테스트 — `kind='replay'` 지갑의 미채점 주문이 T+1 채점에 **잡히지 않는다.** 지금은 잡히므로 실패를 먼저 확인한다
- [X] **S02** `scoring/ScoringEngine`의 미채점 주문 스캔에 지갑 종류 조건을 넣는다 (S01 통과). 10분 폴링이 2020년 플레이 주문을 오늘 종가로 채점하는 것을 막는다
- [X] **S03** [P] `wallet/OrderRepository` 집계 여섯의 회귀 테스트 — 확인율(전체·개인)·기여도·컷인 첫 매수·내 주문 목록·최근 매도에 `kind='replay'` 주문이 섞이지 않는다
- [X] **S04** `wallet/OrderRepository`의 여섯 쿼리에 `orders.wallet_id`를 통한 `kind='live'` 조건을 넣는다 (S03 통과). **기존 테스트가 전부 그대로 초록인지 함께 본다** — 리플레이 주문 0건에서 결과가 달라지면 1차 회귀다
- [X] **S05** [P] `order/OrderPlacementTest` — 체결 코어가 가격·환율·체결 시각을 **인자로** 받고, 같은 값이면 같은 결과를 낸다. 수수료·세금·평단 갱신이 실시간과 세션에서 한 산식인지
- [X] **S06** `order/OrderPlacement`에서 체결 코어를 뽑아낸다 (S05 통과). 실시간 경로는 지금처럼 현재가·현재 환율·현재 시각을 구해 코어에 넘긴다. `wallet/Order`의 체결 시각도 인자로 받는다
- [X] **S07** [P] `fx/FxGateTest`의 `atArgumentIsIgnored()`를 **뒤집는다** — `at`을 주면 그 시점 이하의 최신 고시값이 나온다. 지금은 무시가 계약이라 반드시 실패한다
- [X] **S08** `fx/FxRateRepository`에 as-of 조회 메서드를 더하고 `fx/RedisFxGate`가 `at`이 있을 때 그 경로를 쓰게 한다 (S07 통과). `at`이 없으면 지금 동작 그대로다
- [X] **S09** `Nf01FxConsistencyIT`·`NfConsistencyIT`·`RankingConsistencyIT` 셋이 그대로 초록인지 확인한다. **빨간불이면 머지하지 않는다**(헌법 IX)

**Checkpoint**: `./gradlew check` 초록. 1차 동작이 그대로이고 플레이가 들어올 자리가 비었다.

---

## Phase S-B — 계약과 스키마

**Goal**: 코드보다 계약이 먼저다. `contract/OpenApiDiffTest`가 계약 없는 구현을 머지 차단으로 막는다.

- [X] **S10** `specs/001-foundation/contracts/openapi.yaml`에 공유 파라미터 `AsOfDate`를 더하고 뉴스 네 경로가 `$ref`로 받게 한다. 응답에 그 날의 **백필 여부와 토픽 건수**를 싣는다(FR-013이 미생성과 0건을 가른다). `x-fr: 009 FR-009, FR-011`
- [X] **S11** 같은 파일에 `# ── replay (009) ──` 배너와 `replay` 태그를 열고 [plan-serving.md](plan-serving.md) §계약의 경로 열셋을 쓴다. **되돌리는 경로를 만들지 않는 것이 계약이다**(SC-012)
- [X] **S12** [P] `cd frontend && pnpm gen:api`로 `src/api/schema.d.ts` 재생성. **직접 편집하지 않는다**
- [X] **S13** [P] `contract/ReplayContractTest` — 009 소유 경로를 springdoc `/v3/api-docs`와 대조. 005 `NewsContractTest`와 같은 방식
- [X] **S14** `Vn__과거_모의투자_표를_세운다.sql`과 `specs/001-foundation/schema.sql`을 **함께** 고친다 — 새 표 넷(`scenario_preset`·`replay_session`·`replay_week_metric`·`replay_week_view`)과 `orders.replay_week`. 정의는 [plan-serving.md](plan-serving.md) §데이터 모델 그대로. **`V1`은 편집하지 않는다.** `schema/SchemaSyncIT`가 대조한다
- [X] **S15** [P] `arch/ReplaySourceScanTest` — `replay` 패키지에서 `QuoteService`·무인자 `getUsdKrwRate()`·`OffsetDateTime.now()`·`LocalDate.now()`·`Instant.now()`를 금지한다. `arch/FxSourceScanTest`의 소스 스캔 방식을 그대로 복제한다 (SC-011)
- [X] **S16** `arch/ConstitutionArchTest`의 원화 환산 허용 패키지에 `replay`를 더한다. **저수준 접근 허용 목록에는 더하지 않는다** — 그대로 두면 커서를 Redis에 두는 일이 자동으로 막힌다
- [X] **S17** S15를 **일부러 부숴서** 확인한다 — `replay`에 `QuoteService` 참조를 한 줄 넣었을 때 그 테스트만 빨개지는지
- [X] **S18** `replay/package-info.java`와 `replay/AsOfCursor` — **무엇을 하지 않는가**를 선언하고, 커서 값(세션·회차·주차·주차 종료일·지갑)을 정의한다. 이 패키지의 모든 조회가 첫 인자로 받는다

**Checkpoint**: 계약과 스키마가 서고, 금지 목록을 빌드가 안다.

---

## Phase S-C: User Story 2 — 과거 날짜의 뉴스 열람 (P2) 🎯 첫 사용자 가치

**Goal**: 날짜를 고르면 그 날 토픽이 지구본과 브리핑 패널에 함께 나온다. 아무것도 고르지 않으면
1차와 똑같다.

**Independent Test**: 이미 채운 창 하나만 있어도 검증된다. 창 안의 날짜는 토픽이 나오고, 창 밖은
미생성 안내가 나오며, 창 안인데 토픽 0건인 날은 1차의 빈 상태 문구가 나온다.

**as-of 게이트를 걸지 않는다**(FR-015). 채점이 없는 순수 조회다.

- [X] **S19** [P] [US2] `replay/NewsDayStatusRepository` + 테스트 — US1이 채운 `news_day_status`에서 열람 가능한 날짜 목록과 날짜별 토픽 건수를 읽는다. **쓰지 않는다**
- [X] **S20** [US2] `GET /api/news/coverage` 구현 (S19). 달력이 이것만 읽는다(FR-008). **창 셋 사이가 비어 있는 것이 정상으로 보여야 한다**
- [X] **S21** [P] [US2] `topic/NewsDateResolverTest` — 날짜 인자를 그대로 쓰고, 없으면 지금처럼 적재된 최신 날짜를 쓴다
- [X] **S22** [US2] `topic/NewsDateResolver`에 날짜 인자를 더하고 소비처 넷에 전달한다 (S21). **날짜를 정하는 곳은 여전히 여기 하나다**
- [X] **S23** [US2] 뉴스 컨트롤러 넷에 `date` 파라미터를 더하고, 응답에 백필 여부와 토픽 건수를 싣는다
- [X] **S24** [P] [US2] `frontend/src/lib/__tests__/newsDate.test.ts` — `dateOrNull`이 잘못된 형식을 오늘로 떨어뜨린다(400을 내지 않는다). `lib/industry.ts`의 `industryOrNull`과 같은 모양
- [X] **S25** [US2] `frontend/src/lib/news.ts`에 **요청 URL과 쿼리 키를 함께 만드는 함수 하나**를 두고 여섯 훅이 공유하게 한다. `lib/search.ts`의 `searchParams()`를 `queryKeys.ts`가 그대로 키로 쓰는 형태를 베낀다 (S7)
- [X] **S26** [US2] `frontend/src/lib/queryKeys.ts`의 뉴스 키에 날짜 축을 더한다. **빠뜨리면 어제 캐시가 오늘 탭에 나온다**
- [X] **S27** [P] [US2] `frontend/src/components/news/DatePicker.tsx` — `◀ ▶` 하루 이동, 가운데를 누르면 달력, `오늘로` 버튼(FR-010·FR-012). **열람 가능 구간과 미생성 구간을 눈으로 구분한다**(FR-010). 색은 `@theme` 토큰만, 실패는 `AreaState`(toast 금지)
- [X] **S28** [US2] `frontend/src/app/news/page.tsx`에서 날짜를 **URL이 소유**하게 한다 — `useSearchParams` + `router.replace`, `useState` 사본 없음. Suspense 경계는 `app/stocks/page.tsx`의 형태를 따른다. 국가는 지금처럼 URL에 두지 않는다(FR-017)
- [X] **S29** [US2] 주소 생성 함수를 `frontend/src/lib/routes.ts`에 둔다. 화면에서 문자열을 잇지 않는다
- [X] **S30** [P] [US2] `DatePicker` 테스트 — 기본값이 오늘일 때 **요청에 `date`가 붙지 않는다**(FR-009). 미생성 날짜에서 문구가 나오고 **직전 날짜가 지워지지 않는다**(FR-013). 토픽 0건인 날에 그 문구가 뜨지 않는다(SC-005). 부르면 나올 응답을 일부러 넣어 가짜 초록불을 막는다
- [X] **S31** [US2] 열람 가능 구간이 언제부터인지 화면에서 알 수 있게 한다(FR-014). **창 셋이라 "언제부터"가 하나가 아니다** — 목록으로 보인다
- [X] **S32** [US2] SC-004(1초, 95백분위)를 `lib/perf.ts`의 기존 계측으로 잰다. 그리고 **종목 상세의 관련 뉴스와 차트 토픽 마커가 넓어진 구간을 그대로 보는지** 확인한다 — 조회가 이미 구간 인자를 받으므로 계약도 화면도 고치지 않는다(FR-016)

**Checkpoint**: 과거 뉴스가 열린다. US1이 채운 창을 화면으로 검증할 수 있다.

---

## Phase S-D: User Story 3 — 시나리오 선택과 지갑 격리 (P3)

**Goal**: 문제를 골라 들어가면 플레이 지갑 ₩10,000,000이 새로 생기고 세션이 시작된다.

**Independent Test**: 세션을 시작하고 바로 종료하는 것만으로, 실시간 지갑 잔고와 랭킹 순위가 1원도
1계단도 움직이지 않는 것을 확인할 수 있다.

- [X] **S33** [P] [US3] `replay/ScenarioPresetRepositoryTest` — 목록 쿼리가 `reviewed`와 커버리지를 **둘 다** 본다. 해설 없이 확정된 프리셋이 없다(스키마 CHECK). 길이가 4~26주 밖이거나 확정 창을 벗어난 프리셋이 목록에 오르지 않는다 (FR-021·SC-006)
- [~] **S34** [US3] 프리셋 셋을 확정 창에서 만들고 사람이 검수해 해설과 함께 확정한다(FR-020·FR-049-A). **SC-006의 네 조건을 전부 만족해야 한다**: 길이 4~26주이되 착수 시점 셋은 **12주 이하**, 구간 전체가 확정 창 안, 사람 검수 통과, 해설 존재. 그리고 **사건 발생일보다 2주 이상 앞에서 시작한다**(FR-005-A — 그 부분을 깎으면 문제가 성립하지 않는다). **해설에 정답을 적지 않는다** — 무슨 일이 있었는지만 적는다
  <br>**진행 2/3**(2026-09-17). 문구는 오너가 읽고 승인했고, SQL은 `infra/replay/`에 남겼다.
  마이그레이션도 seed도 아니다 — 프리셋은 운영 데이터이고 검수 상태가 바뀐다.

| 프리셋 | 구간 | 주 | 사건 위치 | 파일 | 목록에 뜨나 |
| --- | --- | ---: | --- | --- | --- |
| 코로나 침체 · 첫 4주 | 2020-02-17 ~ 03-15 | 4 | 급락 시작이 2주차 | `w1_preview_preset.sql` | ✅ |
| 러우전쟁 충격 · 첫 4주 | 2022-02-17 ~ 03-16 | 4 | 침공이 2주차 | `w2_preview_preset.sql` | 🔄 마무리 대기 |
| SVB 파산 | 미정 | 4 | 파산이 2주차 | — | 백필 진행 중 |

  <br>**길이를 4주로 확정했다**(오너 결정). 스펙 §7-2에 W1·W2를 12주로 적은 대목이 남아 있지만
  실제 프리셋은 둘 다 4주다. FR-021의 하한이 4주라 규격 안이고, **둘의 모양을 맞추는 것**이
  스펙이 밝힌 의도(§7-2)라 그쪽을 지켰다. SVB도 같은 규격으로 간다.
  <br>⚠️ **넣는 것과 뜨는 것이 다르다.** 목록 게이트가 구간의 **모든 거래일**에 완료 기록을
  요구한다(FR-020 · `ScenarioPresetRepository.PLAYABLE`). 제목이 다 안 붙은 날이 하나라도 있으면
  막힌다. 러우전쟁은 넣은 시점에 2022-02-21 · 03-04 · 03-14 세 날이 막고 있었고, `backfill.sweep`이
  그것을 채우면 코드 변경 없이 저절로 뜬다.
  <br>**주차 재무는 따로 채운다** — `backfill.week_metrics --preset-id <id> --apply`. 러우전쟁은
  192행(4주 × 48종목)을 넣었고 48종목 중 23종목에 지표가 있다(코로나는 22종목).
- [X] **S35** [US3] `GET /api/replay/presets` 구현 (S33). 타임라인 히트맵 자료를 함께 싣는다(FR-019)
- [X] **S36** [P] [US3] `replay/ReplaySessionIT` — ① 시작하면 `kind='replay'` 지갑이 `SEED_KRW`로 생긴다 ② 같은 문제를 다시 풀면 `run_id`가 다른 새 회차이고 지갑이 다시 `SEED_KRW`에서 시작한다(FR-023) ③ 진행 중인데 새로 시작하면 `409`
- [X] **S37** [US3] `wallet/Wallet`에 종류와 회차를 받는 생성자를 더한다. 지금은 `(userId, cashKrw)` 둘뿐이다. 시드는 `Constants.SEED_KRW`를 그대로 쓴다
- [X] **S38** [US3] `replay/ReplaySession` 엔티티와 `replay/ReplaySessionService` — 시작·조회·종료 (S36). 사용자당 하나(FR-027)는 **부분 유니크 인덱스**가 보장한다
- [X] **S39** [US3] `POST /api/replay/sessions` · `GET .../current` · `POST .../finish` 구현
- [X] **S40** [US3] ★ **격리 증명** `replay/ReplayIsolationIT` — 과거 플레이 열 회차를 매매까지 돌린 뒤 **실시간 지갑 잔고 0원 · 랭킹 0계단 · 확인율 불변 · 기여도 불변 · 주문 목록 건수 불변 · 플레이 주문의 T+1 채점 0건**(SC-003). S02·S04가 여기서 값을 한다
- [X] **S41** [P] [US3] `frontend/src/components/shell/AccountMenu.tsx`에 `과거 모의 투자` 진입점을 더한다(FR-018). **좌측 레일에 두지 않는다**(S8) — `navItems.ts`의 "네 개다" 결정을 뒤집지 않고 `SideNav.test.tsx`의 모드 토글 가드도 그대로 통과한다
- [X] **S42** [US3] `frontend/src/app/replay/page.tsx` — 타임라인 + 히트맵 + 프리셋 목록 *(아래 "S35·S42의 '타임라인 + 히트맵'이 FR-019와 어긋난다" 참고 — 만든 것은 프리셋 카드 목록뿐이다. **2026-09-22에 그 카드를 사건 사진 + 오버레이로 바꿨다**(FR-019-A) — `components/replay/ScenarioList.tsx`의 `ScenarioCard`와 `scenarioImage.ts`, 사진은 `public/replay/`)*
- [X] **S43** [US3] `frontend/src/lib/replay.ts` 훅과 쿼리 키. 세션 상태는 서버가 소유하므로 **Zustand에 사본을 두지 않는다**
- [X] **S44** [US3] 세션 중 화면 가장자리 글로우(FR-026)와 종료 후 흔적 없음(FR-025)

**Checkpoint**: 들어갔다 나올 수 있고, 격리가 테스트로 증명된다.

---

## Phase S-E: User Story 4 — 주 단위 진행과 as-of 게이트 (P4) ★ 최대 리스크

**Goal**: 한 주씩 전진하며 그 시점에 존재하던 정보만 보고 매매한다. 되돌릴 수 없다.

**Independent Test**: 커서를 임의 주차에 두고 그 세션이 호출하는 모든 조회의 응답을 모아, 커서
종료일보다 뒤의 날짜를 가진 레코드가 한 건도 없는지 확인한다.

- [X] **S45** [P] [US4] `replay/WeekCursorIT` — ① 한 주씩만 전진(FR-028) ② 뒤로 가는 요청 `409`(FR-029) ③ 여러 주 건너뛰기 `409` ④ **같은 요청을 두 번 보내면 두 번째가 `409`**(중복 전진 없음, Clarifications 2026-09-15)
- [X] **S46** [US4] 전진을 **낙관적 갱신 한 문장**으로 구현한다 (S45). 영향 행 0이면 거절. 클라이언트가 보낸 주차는 일치 확인에만 쓴다(FR-042)
- [X] **S47** [US4] `POST .../advance` 구현. `finish`의 `skip`은 전진이 아니라 종료다(FR-032)
- [X] **S48** [P] [US4] `replay/ReplayQueryRepositoryTest` — 모든 조회가 커서를 **필수 인자로** 받고 조건이 FR-035의 표, 곧 [plan-serving.md](plan-serving.md) §재사용 표의 as-of 조건과 같다
- [X] **S49** [US4] `replay/ReplayQueryRepository` 구현 (S48) — 가격·토픽·포지션. 전부 `<= week_end_on`
- [X] **S50** [US4] **커서 없이 게이트에 도달하면 오류로 실패한다**(fail-closed). 빈 결과로 대체하지 않고 로그·지표에 남긴다(FR-036, Clarifications)
- [X] **S51** [P] [US4] `ai/tests/test_week_metrics.py` — 주차 재무가 **공시일 기준**이다. 2월 공시분과 5월 공시분이 둘 다 있을 때 3월 커서는 2월 것만 본다 (SC-013)
- [X] **S52** [US4] `ai/backfill/week_metrics.py` — 프리셋 확정 시 주차마다 `compute_snapshot(..., as_of=주차_종료일)`을 그대로 불러 `replay_week_metric`에 넣는다 (S51). **산식을 Java에 다시 쓰지 않는다**(FR-038·S4). 007 T081 선행
- [X] **S53** [US4] 업종 평균은 순수 함수 `company/calc/IndustryMetricAverage`를 그대로 쓰고 **입력만** `replay_week_metric`에서 뽑는다. 뷰 `industry_metric_avg`는 건드리지 않는다 — 읽는 코드가 없다
- [X] **S54** [P] [US4] `replay/ReplayValuationServiceTest` — 평가가 그 주차 종가로만 되고 Redis 현재가를 읽지 않는다
- [X] **S55** [US4] `replay/ReplayValuationService` 구현 (S54). `wallet/AssetValuationService.valuate()`를 부르지 않는다 — 그 안이 현재가와 현재 환율을 읽는다(FR-037)
- [X] **S56** [US4] `GET .../week` — 주차 화면 네 가지와 as-of 배지 값(FR-033·FR-040). **기사 본문은 없다**(FR-009-A) — 제목·테마·톤만 보인다
- [X] **S57** [P] [US4] `replay/ReplayOrderIT` — ① 체결가가 그 주차 종가 ② 환산이 그 주차 환율(SC-010) ③ 거래일 없는 주차는 매매 `409`, 평가만(FR-030) ④ 국내 종목 `400`(FR-022) ⑤ **체결 시각이 주차 종료일**이다
- [X] **S58** [US4] `replay/ReplayOrderService` — S06의 체결 코어에 주차 종가·주차 환율·주차 종료일을 넘긴다 (S57). **돈 계산은 한 곳에서만 돈다**
- [X] **S59** [US4] `POST .../orders/preview` · `POST .../orders` · `GET .../order-panel` 구현
- [X] **S60** [US4] `POST .../views` — 그 주차에 연 토픽을 `replay_week_view`에 남기고, 체결에는 `orders.replay_week`를 채운다(FR-047의 원천)
- [X] **S61** [P] [US4] `frontend/src/components/replay/WeekScreen.tsx` — 네 가지 + `3주차 / 12주` 진행 바(FR-031) + as-of 배지. **`이전 주` 버튼을 만들지 않는다**
- [X] **S62** [P] [US4] `frontend/src/components/replay/AsOfBadge.tsx` — 값은 응답이 싣고 오고 화면이 계산하지 않는다
- [X] **S63** [US4] 체결 다이얼로그와 컷인은 1차 것을 그대로 쓰고 **주차 표기만 더한다**(FR-034). 새 컴포넌트를 만들지 않는다
- [X] **S64** [US4] `남은 기간 건너뛰고 결과 보기`(FR-032) — 누르면 즉시 채점으로 가고 이후 매매 경로가 없다
- [X] **S65** [P] [US4] `WeekScreen` 테스트 — 화면 어디에도 되돌리는 조작이 없다. 렌더 결과가 아니라 **실제로 일어난 일**을 단언한다
- [X] **S66** [US4] ★ `replay/ReplayAsOfLeakIT` — 프리셋 전수 × 주차 전수를 돌며 세션 응답의 **모든 날짜 필드**를 재귀로 훑어 커서 이후가 0건임을 단언한다. **필드 이름을 열거하지 않는다** — 열거하면 새 필드가 검사에서 빠진다 (SC-001)
- [X] **S67** [US4] 픽스처를 **커서 이후에 데이터가 반드시 존재하도록** 만든다. 없으면 "안 샜다"가 아니라 "샐 것이 없었다"가 되어 초록불이 가짜가 된다
- [X] **S68** [US4] 배지와 본문의 대조를 S66의 판정에 더한다 — 배지 날짜와 화면 데이터의 최신 날짜가 어긋난 사례 0건 (SC-002)
- [X] **S69** [US4] 되돌리기 차단을 **요청으로** 확인한다 — 주소·API를 통틀어 0개(SC-012)
- [X] **S70** [US4] SC-016(주차 전진 → 네 가지 표시 1초, 95백분위)을 잰다. 못 지키면 토픽 조회부터 미리 만든다(S3)

**토픽 정렬 (FR-033-A, 2026-09-17 추가)**

> **2026-09-17 교차 검증 결과 (갱신)** — `replay/ReplayQueryRepositoryTest`는 실제 조회 결과가
> 아니라 리플렉션으로 메서드 시그니처·SQL 문자열만 보는 **아키텍처 테스트**라(FR-036 가드) 정렬
> 동작 검증에는 못 쓴다 — 새 통합 테스트가 필요하다(S91). `macro_daily`도 다시 조인할 필요가
> 없다 — 간접 토픽의 `confidence`가 이미 그 계산의 결과값이다(spec.md FR-033-A 참고).
>
> **뱃지 태스크(구 S93~S96)를 없앤다.** `WeekScreen.tsx:321`이 이미 `<ImpactBadge
> impact={topic.impact} />`를 그리고 있고, `topic.impact`(`direct`/`indirect`)는
> `topic_company` 연결 유무와 007 파이프라인에서부터 1:1로 대응한다. `ReplayWeek.Topic`에
> `impact` 필드도 이미 있다(DTO 기존 필드). 즉 **뱃지 요구사항은 이미 충족되어 있다** — 새 필드도
> 새 컴포넌트도 새 라벨도 필요 없다. 남는 일은 정렬 순서(S91·S92)뿐이다.

- [X] **S91** [US4] `replay/ReplayWeekTopicSortIT`(신규, `WeekCursorIT` 패턴 — `@SpringBootTest`
  `@AutoConfigureMockMvc` `@ActiveProfiles("seed")` `@Transactional`, `PostgresRedisContainers`
  상속) — `GET .../week` 응답의 `topics` 배열로 검증 — ① `impact=direct`(종목 매핑 있음)
  토픽은 `daily_price` 등락률(절댓값) × `confidence` 내림차순 ② `impact=indirect`(매핑 없음)
  토픽은 `confidence` 그대로 내림차순 ③ 두 종류가 섞여도 **점수 하나로 합쳐 한 배열**로
  정렬(그룹 분리 없음) ④ 종목이 여러 개면 최댓값을 대표로 쓴다. ✅ 2026-09-17, `pma`에 임시
  JDK 21 + 기존 Docker로 검증(로컬 워크스테이션엔 Docker·JDK21 둘 다 없음). 토픽 5건(직접
  영향 3·간접 영향 2)으로 기대 순서 `C(0.95) > E(0.27=30%×0.9 최댓값) > A(0.072=8%×0.9) >
  D(0.05) > B(0.009=1%×0.9)`가 정확히 나옴 — 3 tests, 0 failures
- [X] **S92** [US4] `replay/ReplayQueryRepository.findWeekTopics` SQL 교체 (S91) — `topic_company`·
  `daily_price`만 조인한다(`macro_daily` 조인 없음). `impact=direct`면 `abs(등락률) *
  confidence`, `impact=indirect`면 `confidence` 그대로를 정렬 점수로 써서 `order by score
  desc`로 바꾼다. **`tone`·기사 수는 정렬에 쓰지 않는다**(FR-033-A) — 조회는 그대로 두되
  정렬 키에서 뺀다. `TopicRow`·`ReplayWeek.Topic` 필드는 바꾸지 않는다(`impact`로 이미 충분).
  ✅ 2026-09-17 — S91과 함께 초록. `replay` 패키지 전체(계산 유틸 포함 18개 테스트 클래스,
  `ReplayAsOfLeakIT`·`ReplayQueryRepositoryTest` 포함)도 회귀 없이 전부 통과 확인

- [X] **S93** [US4] **정정** — S92 배포 뒤 pm 실측(2026-09-17)에서 `impact=direct`인데
  `topic_company`가 없는 토픽(거래 유니버스 밖 회사, 예: 독일 Allianz)이 하루치 101건 중
  73건 `confidence=1.000` 동점으로 몰려 사실상 `id desc`로 정렬되는 것을 확인. `findWeekTopics`의
  coalesce 기본값을 `t.confidence` → `case when impact='indirect' then confidence else 0
  end`으로 교체(spec.md FR-033-A 정정). `ReplayWeekTopicSortIT`에 이 경우(토픽 F, direct·매핑
  없음·confidence 1.0)를 추가해 점수 0으로 최하단에 오는지 회귀 테스트로 고정. ✅ 2026-09-17,
  pma에서 재검증 — `ReplayWeekTopicSortIT` 4 tests, `replay` 패키지 전체 회귀 없이 통과

- [X] **S94** [US4] **독일(`de`) 토픽 제외**(FR-033-A 추가, 2026-09-17, 오너 요청) —
  `findWeekTopics`의 `where`에 `t.country_code <> 'de'` 추가. 번역 품질 문제로 사람이 못 읽는
  제목이 섞여 정렬 순서를 고쳐도 소용없었다. `ReplayWeekTopicSortIT`에 토픽 G(독일·종목
  연결·confidence 0.99 — 점수만 보면 최상단감)를 추가해 **점수와 무관하게** 목록에서 빠지는지
  검증. ✅ 2026-09-17, pma에서 재검증 — `ReplayWeekTopicSortIT` 5 tests, `replay` 패키지 전체
  회귀 없이 통과

- [X] **S95** [US4] **업종 필터 + `더 보기` 페이지네이션**(FR-033-B, 2026-09-17, 오너 요청) —
  `WeekScreen.tsx`의 "① 이 주의 주가 변화"·"② 이 주에 발생한 토픽"이 무한 스크롤이던 것을,
  공유 훅 `useIndustryPage`(업종 필터 + 10건 단위 `더 보기`)로 바꿨다. 서버 응답은 그대로다
  (FR-033) — 화면이 이미 다 받은 배열을 거르고 자르기만 한다. 업종이 하나뿐이면 필터 칩을
  그리지 않는다. `WeekScreen.test.tsx`에 신규 케이스 4개(업종 필터 적용·업종이 하나면 칩
  없음·더 보기 동작·②와 ①이 각각 독립적으로 필터됨) 추가. ✅ 2026-09-17 — `vitest run` 전체
  1239 tests·`tsc --noEmit` 0 errors

- [X] **정정** [US4] 오너가 "과거 모의투자가 실시간 모의투자와 자금을 공유하는지" 팩트체크를
  요청(2026-09-17). 코드 확인 결과 **이미 분리되어 있다** — `wallet.kind`(`live`/`replay`) +
  `run_id`(001 schema), `ReplaySessionService.start()`가 회차마다 `Wallet(userId,
  KIND_REPLAY, runId, SEED_KRW)`를 새로 만든다. 랭킹도 `RankingRefresher`가
  `Wallet.KIND_LIVE`만 읽어 replay 지갑을 보지 않는다. **코드 변경 없음** — spec.md
  Clarifications에 확인 결과만 기록

- [X] **S96** [US4] **거래 시장을 한국·미국 둘 다로 넓힌다**(FR-022 개정, 2026-09-17, 오너
  요청) — 시장 데이터(`market_calendar`·`daily_price`·`replay_week_metric`)는 원래부터
  한국·미국을 가리지 않고 이미 백필돼 있었고(`week_metrics.py`의 `SOURCE_BY_MARKET`이
  `KR`·`US` 둘 다 다룸), `topic_company`도 한국 연결이 이미 3,987건 있어(실측) 새 백필은
  필요 없었다. 애플리케이션 계층의 미국 전용 제한 다섯 곳을 걷었다:
  - `ReplayOrderService.usCompany()`(주문 거부) → `requireCompany()`로 이름을 바꾸고 시장
    검사를 없앤다
  - `ReplayOrderService.panel()` — `MaxQuantity.forBuy`에 항상 `US_COMMISSION`·환율을
    넘기던 것을, 1차 `OrderPanelService`와 같은 분기(`us ? US_COMMISSION : KR_COMMISSION`,
    `us ? fx.rate() : ONE`)로 바꾼다. 국내 종목은 환율을 곱하면 안 된다
  - `ReplayOrderService.preview()` — `CapitalGains.of` 호출을 `sell && us`로 가둔다
    (FR-026, 1차 `OrderService`와 같은 분기) — 국내 매도에 미국 양도소득세 안내가 뜨던
    것을 막는다
  - `ReplayWeekService.week()` — "이 주의 주가 변화"에서 국내 종목을 지우던
    `priceIds.removeIf(...)`를 없앤다
  - `ReplayQueryRepository.findTopicCompanyIds` — `c.market = 'US'` 필터를 없앤다
  - `ReplayQueryRepository.countUsTradingDays` → `countTradingDays`로 이름을 바꾸고
    `c.market = 'US'`를 `c.market in ('US', 'KR')`로 넓힌다(FR-030 개정) — 한국·미국 어느
    한쪽이라도 그 주에 거래일이 있으면 거래 가능. 종목별 체결가는 원래 있던 폴백(그 종목
    시장의 커서 이하 마지막 종가)을 그대로 쓴다(오너 결정 — 시장별로 요일 단위까지 정확히
    맞추지 않는다)
  - `ReplayOrderIT.domesticCompanyIsRejected`(국내 종목 400 검증)를
    `domesticCompanyTradesWithoutFx`로 교체 — 국내 종목이 거래되고, 환율을 안 곱하고,
    국내 수수료율을 쓰고, 매도에 양도소득세 안내가 안 뜨는 것을 검증
  - `weekWithoutTradingDaysIsMarketClosed`를 둘로 나눔 — 한쪽 시장만 쉬면 여전히 거래
    가능(`weekWithOnlyOneMarketClosedStaysTradable`, 신규)·양쪽 다 쉬어야 409
    (`weekWithoutAnyTradingDaysIsMarketClosed`)
  - `ReplayFixtures.closeUsMarket`를 시장을 인자로 받는 `closeMarket(market, from, to)`로
    일반화(기존 호출부는 유지)
  - spec.md FR-022·FR-030·Out of Scope·Clarifications 갱신
  ✅ 2026-09-17, pma에서 검증 — `replay` 패키지 78 tests 0 failures, **백엔드 전체 스위트
  1028 tests 0 failures**(계약 테스트 6개는 처음엔 스크래치 클론에 `specs/`를 안 옮겨서
  난 `NoSuchFileException`이었고 — 내 코드와 무관 — `specs/`를 옮긴 뒤 전부 통과)

- [X] **S97** [US4] **네 구획을 한 화면에 담는다**(FR-033-C 신설·FR-033-B 개정, 2026-09-18, 오너
  요청) — 주차 화면이 한 뷰포트에 들어오지 않아 ③·④를 보려면 화면을 내려야 했다. 세 가지를
  함께 고쳤다.
  - **밀도**: 머리 상자를 세 줄에서 한 줄로 합치고(제목·기준 배지·`다음 주로`·`건너뛰기`·진행
    바·`종료`), 네 구획의 패딩을 `md`에서 `sm`으로, 격자와 구획 사이 간격을 `gap-5`에서
    `gap-3`으로 줄였다. 2026-09-17에 정한 두 가지(조작이 머리 상자 안에 있다 · `다음 주로`와
    `종료`가 양끝이다)는 그대로이고, 이제 진행 바가 그 사이를 가른다
  - **줄 모양**: ①과 ④의 항목이 줄바꿈 없는 한 줄이 됐다(이름만 `truncate`로 줄고 숫자와
    단추는 폭을 지킨다). 그전에는 이름이 길면 `매매` 단추만 다음 줄로 넘어가 줄 높이를 미리
    알 수 없었다. ②는 `기사 N건`을 배지 줄로 옮겨 세 줄에서 두 줄이 됐고, ③은 지표 칸을
    3~4열에서 일곱 칸 한 줄로 폈다
  - **건수**: `PAGE_SIZE = 10` 고정을 `rowsForViewport()`로 바꿨다. 창 높이에서 고정 높이
    (약 462px)를 빼고 줄 높이(82px, 격자가 2열이라 위·아래 구획이 함께 는다)로 나눈 값이며,
    최소 3·최대 8로 가둔다. ①은 항목이 한 줄이라 한 줄을 더 편다(②가 정하는 칸 높이 안에서
    남는 자리다). ③은 ④가 이미 쓰는 높이에 닿을 때까지만 편다(3줄 이상이면 3종목). `더 보기`는
    ③·④에도 새로 붙었다
  헤드리스 크롬으로 실측: 1440×900·1600×900·1920×1080·2560×1440에서 문서 높이가 뷰포트를
  넘지 않는다(1366×768은 최소 3줄에서 약 50px 남는다 — 고정 높이가 창의 70%를 쓴다).
  `WeekScreen.test.tsx`의 "10건" 케이스를 창 높이를 고정하는 두 케이스로 바꿨다.
  ✅ 2026-09-18 — `vitest run` 전체 1309 tests·`tsc --noEmit` 0 errors·`eslint` 0 problems

- [X] **S98** [US4] **주차 화면을 세 열로 다시 세운다**(FR-033-D 신설·FR-033-B·C·FR-034 개정,
  2026-09-19, 오너 요청) — 네 구획 2×2 격자를 토픽 · 주가 · (포트폴리오·참고 지표·거래) 세 열로
  바꿨다.
  - **배치**: `lg` 이상에서 바깥 상자가 창 높이를 그대로 쓰고(`h-[calc(100svh-5rem)]`) 페이지
    스크롤이 없다. ①·②는 자기 카드 안에서 스크롤하고, 세 번째 열은 아래 두 장이 줄어들 수 없어
    낮고 좁은 화면에서 **열 전체가 스크롤한다**. `lg` 아래에서는 세로로 쌓이고 평소처럼 스크롤한다
  - **선택 하나**: ①에서 고른 종목이 ③ 참고 지표와 ⑤ 거래창을 함께 움직인다. 줄마다 있던 `매매`
    버튼과 떠 있는 주문 창(2026-09-17 결정)이 사라졌고, 읽음말이 `재무 보기`에서 `고르기`로
    바뀌었다. 재무가 없는 종목도 고를 수 있고 그때 ③은 일곱 자리를 남긴 채 `공시 자료 없음`을
    적는다(S15P21E103-280의 규칙을 `row === null` 자리에도 적용)
  - **걷어낸 것**: `더 보기`와 창 높이로 건수를 정하던 장치(`rowsForViewport`·`useShowMore`,
    2026-09-18 S97). 카드 안 스크롤이 그 일을 대신하므로 두 장치가 함께 있을 이유가 없다
  - **좁은 화면 실측 수정 둘**: 1024×668에서 세 번째 열이 넘친 채 잘려 `매수하기`에 닿을 수
    없었다(열 스크롤을 더하고 ④에 최소 높이를 줬다). 같은 폭에서 종목 이름이 `삼성...`으로
    잘렸다(날짜 칸을 `sm:`에서 `wide:`로 올렸다)
  - `WeekScreen.test.tsx`의 주문 다이얼로그 케이스 다섯 개를 인라인 거래창 기준으로 다시 썼고,
    `더 보기` 케이스를 "자르지 않고 전부 그린다"로 바꿨다
  헤드리스 크롬으로 실측: 1024·1280·1366·1920 폭에서 문서가 뷰포트를 넘지 않고, 390px에서는
  세로로 쌓여 스크롤한다. 종목을 바꿨을 때 ③·⑤가 함께 따라오고 그 자리에서 체결까지 된다.
  ✅ 2026-09-19 — `vitest run` 전체 1319 tests·`tsc --noEmit` 0 errors·`eslint` 0 problems

- [X] **S99** [US4] **세 열의 폭·순서·배율을 다듬는다**(FR-033-D 개정·FR-033-E 신설, 2026-09-19,
  오너 요청) — S98의 세 열을 그대로 두고 다섯 가지를 고쳤다.
  - **폭**: 1·2열을 업종 칩 한 줄에 맞췄다(`24rem`). 실측으로 칩 일곱 개가 347px이고 카드
    좌우 패딩이 32px이라 379px이 필요하다. 3열은 남는 폭을 받되 `22rem`을 지킨다
  - **순서**: ③ 참고 지표를 ① 주가 아래로, ④ 포트폴리오를 ⑤ 거래 아래로 옮겼다. 종목을 누른
    자리와 재무가 바뀌는 자리가 같은 열에 있고, 열마다 하는 일이 하나가 된다
  - **등락률 빈 칸**: 1주차에는 직전 종가가 없어 모든 줄이 `—`였다. 칸을 비우고 폭은 남겼다
    (`AGENTS.md §5`의 예외로 적어 두었다)
  - **막대 없는 스크롤**: `no-scrollbar` 유틸리티를 더해 네 상자에 걸었다. 실측으로 스크롤은
    그대로 되고(`scrollTop` 이동 확인) 막대가 폭을 먹지 않는다(`offsetWidth - clientWidth = 0`)
  - **110% 배율**: `replay-zoom`·`replay-viewport-h`를 한 자리에 두었다. `zoom` 안에서 `100svh`가
    다시 확대되므로 높이를 배율로 나눈다 — 나누지 않으면 창보다 10% 길어져 페이지 스크롤이 생긴다
  - **빈 보유 목록**: ④가 제목만 남도록 접혀 위 칸이 흘러내렸다. 빈 상태에 최소 높이를 줬다
  1024·1280·1366·1920 폭에서 문서가 창을 넘지 않는다. 1366px 이하에서는 배율이 폭도 먹어 칩이
  두 줄로 접히고 열이 스크롤한다 — 받아들인 대가이고 스펙에 적었다.
  뒤이어 네 가지를 더 다듬었다(같은 날 오너 요청): ① 목록에서 체결일 칸을 빼고 금액을 폭 고정
  우측 정렬로 모았다 · ② 토픽 줄 사이 여백을 `py-1`에서 `py-2`로 벌렸다 · ④ 보유 목록 스크롤
  끝에 `pb-2`를 줬다(마지막 줄이 카드 테두리에 붙었다) · 1·2열을 고정폭으로 돌리고 모자라는
  폭을 3열이 물게 했다(레일을 펼치면 3열만 줄어드는 것을 실측 확인 — 422·422·669).
  마지막으로 ④에서 **빈 문구가 카드 밖으로 밀려나는 것**을 고쳤다. `min-h-*`가 flex의
  `min-height: auto`를 덮어써서 카드가 내용보다 작아질 수 있었고, `Surface`에 `overflow` 규칙이
  없어 그만큼이 테두리 밖으로 흘러나왔다(1366×668에서 104px, 1280×668에서 255px 실측). 숫자
  최소 높이를 걷어 카드가 내용에서 높이를 얻게 하고, 보유 목록 자리는 비어 있든 아니든 같은
  스크롤 상자로 합쳤다. 고친 뒤 다섯 크기 모두 글자가 카드 안쪽 54px에 선다.
  ✅ 2026-09-19 — `vitest run` 전체 1319 tests·`tsc --noEmit` 0 errors·`eslint` 0 problems

- [X] **S100** [US4] **세션 링크(S15P21E103-282)와 세 열 배치를 합친다**(FR-052 방식 개정,
  2026-09-19) — 두 작업이 같은 파일을 동시에 고쳐서, 최신 `origin/dev`에서 브랜치를 새로 떼고
  밀도·배치 작업을 그 위에 다시 얹었다.
  - **살린 것**: `focusIndustry`(FR-051)는 ①·② 필터의 첫 값으로, `focusCompanyId`(FR-052)는
    선택의 첫 값으로 그대로 들어간다. `replayTopicHref`·`ReplayLinkContext`와 "없는 종목이면
    알린다"도 그대로다
  - **바꾼 것**: `reveal`(지목한 줄까지 `더 보기`로 펼치기)을 **스크롤**로 바꿨다. `더 보기`가
    사라졌으므로 펼칠 것이 없고, 줄은 이미 목록에 있다. 테스트도 "펼쳤나"에서 "그 줄에 스크롤을
    요청했나"로 바꿨다(jsdom에는 배치가 없어 보이는지는 잴 수 없다)
  - **버린 것**: 내가 만든 `no-scrollbar` 유틸리티. upstream이 같은 구현을 `scrollbar-hidden`으로
    이미 넣어 두었다(`globals.css`) — 이름만 다른 두 벌을 두지 않는다
  ✅ 2026-09-19 — `vitest run` 전체 1367 tests·`tsc --noEmit` 0 errors·`eslint` 0 problems

**Checkpoint**: 커서 이후 데이터가 새지 않고, 그 사실을 빌드가 지킨다.

---

## Phase S-F: User Story 5 — 즉시 채점과 해설 (P5)

**Goal**: 구간이 끝나는 즉시 채점이 돌고, 해설과 주차별 판단 이력이 보인다.

**Independent Test**: 주차별 주문과 시계열을 고정값으로 넣고 채점을 돌려 손 계산과 맞춘다.

- [X] **S71** [P] [US5] `replay/calc/BenchmarkTest` — 같은 기간 S&P500 매수 후 보유와 전액 현금. **구간 양끝 종가의 비율**이고 `change_pct`를 누적하지 않는다
- [X] **S72** [US5] `replay/calc/Benchmark` 구현 (S71). US1이 채운 `macro_daily(variable='spx')`를 읽는다. **구멍이 있으면 열을 숨기고 사유를 적는다 — 보간하지 않는다**(FR-044)
- [X] **S73** [P] [US5] `replay/calc/ExcessReturnTest` — 초과수익률. **코드가 0줄이라 전부 신규다**
- [X] **S74** [US5] `replay/calc/ExcessReturn` 구현 (S73)
- [X] **S75** [P] [US5] `replay/calc/FxEffectTest` — 환율 효과. **1차 것을 못 쓴다** — `wallet/AssetValuationService`에 있고 Redis 현재가와 현재 환율을 읽는 서비스다. 주차 환율로 도는 순수 함수를 새로 만든다
- [X] **S76** [US5] `replay/calc/FxEffect` 구현 (S75)
- [X] **S77** [P] [US5] `replay/ReplayScoringTest` — 주차 시계열을 만들어 `scoring/Scorecard`의 최대 낙폭·기여도에 넣었을 때 **1차와 같은 값**이 나온다(FR-045·SC-007). 두 순수 함수는 그대로 쓴다
- [X] **S78** [US5] 주차별 시계열을 만든다. 1차는 `ranking_snapshot`에서 나오는데 세션에는 없다 — 주차 종가 평가값으로 만든다
- [X] **S79** [US5] `replay/ReplayScoringService` — 구간 단위 채점 진입점(FR-043). 기존 T+1 메서드는 인자 0개 전량 스캔이라 **부르지 않는다**. 확인율은 1차 `scoring/CheckRate`를 그대로 쓴다(FR-046)
- [X] **S80** [US5] `GET /api/replay/runs/{runId}/scorecard` · `GET /api/replay/runs` 구현. **응답에 순위·등수가 없다**(FR-048). **본인 회차만 조회된다**(헌법 VII)
- [X] **S81** [P] [US5] `frontend/src/components/replay/Scorecard.tsx` — 초과수익률·최대 낙폭·기여도·환율 효과·확인율·벤치마크
- [X] **S82** [P] [US5] `frontend/src/components/replay/Commentary.tsx` — 해설을 **채점 화면에서만** 보인다(FR-049-A). 주차 화면 응답에 해설이 실리지 않는 것을 테스트로 굳힌다. **채점 화면 100%에 해설이 있고 진행 중 노출이 0건**이다(SC-018)
- [X] **S83** [P] [US5] `frontend/src/components/replay/DecisionTimeline.tsx` — `replay_week_view`와 `orders.replay_week`의 **차집합**으로 `3주차에 팬데믹 뉴스를 보고도 안 팔았다`가 나온다
- [X] **S84** [US5] 랭킹에 반영되지 않는 것을 테스트로 굳힌다 — 랭킹 갱신이 `KIND_LIVE`를 하드코딩해 구조상 이미 성립한다(FR-048)

**Checkpoint**: 다섯 스토리가 전부 독립적으로 동작한다.

---

## Phase S-G — Polish

- [X] **S85** [P] 2차 화면에 면책 문구를 둔다(FR-049). 문구는 상수로
- [X] **S86** [P] 접근성 — as-of 배지와 진행 바에 `sr-only` 설명, 아이콘 버튼에 `aria-label`. **호버로만 되는 정보를 만들지 않는다**
- [X] **S87** 1차 회귀 전수 — `./gradlew check` · `pnpm test` · `pytest`. 날짜를 건드리지 않은 뉴스 페이지와 세션 밖 종목 상세·주문이 1차와 똑같은지 본다(SC-014)
- [X] **S88** [P] 새 가드를 **일부러 부숴서** 확인한다 — S15(소스 스캔)·S66(누출)·S45(커서)·S40(격리) 넷에 대해 무엇을 부수면 그 테스트만 빨개지는지 적는다
- [X] **S89** SC 대조표 — US2~US5 몫의 SC에 측정값을 채운다. **SC-015(26주 완주율 70%)는 자동으로 못 재므로** 사용자 테스트 일정에 붙인다
- [X] **S90** [P] ~~`glossary.md §8`에 `리플레이`를 내부 용어로 더한다~~ — 2026-09-17 닫힘(기획 문서를 더 두지 않는다)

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

---

## 정정이 필요한 것

작업 중에 드러난 **문서와 코드의 어긋남**을 모은다(2026-09-16 기준). 항목마다 *무엇이 어긋났는지 ·
어느 쪽이 맞는지 · 왜 그렇게 판단했는지*를 적는다. **여기는 목록이고 고치는 곳이 아니다** — 스펙과
plan을 고치는 것은 별도 MR이다(헌법 I: *"스펙과 코드가 어긋나면 스펙을 먼저 고친다. 코드 MR에
`spec.md` 변경을 섞지 않는다"*).

### 1. S35·S42의 "타임라인 + 히트맵"이 FR-019와 어긋난다 — **스펙이 맞다**

- **어긋남**: 위 S35는 *"타임라인 히트맵 자료를 함께 싣는다(FR-019)"*, S42는 *"타임라인 + 히트맵 +
  프리셋 목록"*이라고 적었다.
- **스펙**: [spec.md](spec.md) FR-019가 **명시적으로 금지한다** — *"**10년 타임라인과 히트맵은 만들지
  않는다**: 시나리오가 셋이면 고를 것을 찾는 문제가 아니라 무엇인지 아는 문제이고, 히트맵이 덮을
  구간의 대부분은 뉴스가 없어 빈 채로 그려진다."*
- **판단**: 헌법 I에 따라 **스펙이 이긴다.** FR-019는 금지의 **이유까지** 적어 두었고, 태스크 쪽은
  이유 없이 자료 이름만 적었다.
- **구현 상태**: 카드 목록만 만들었다 — `frontend/src/components/replay/ScenarioList.tsx`(그 파일의
  주석이 이 어긋남을 이미 적어 두었다)와 `frontend/src/components/replay/__tests__/ScenarioList.test.tsx`의
  `카드 셋에 사건 이름·기간·주 수·한 줄 요약이 있고 히트맵이 없다`.
- **할 일**: **태스크 문구를 고친다.** S35에서 "타임라인 히트맵 자료"를 빼고, S42를 "프리셋 카드
  목록"으로 적는다.

### 2. 용어집 띄어쓰기 — **용어집이 맞고 스펙·plan을 고쳐야 한다**

- **어긋남**: 스펙과 plan이 사용자에게 보이는 이름을 `과거 모의 투자`(띄어쓰기)로 적었다 —
  [spec.md](spec.md) 네 곳(§49·§149·FR-018·§671), [plan-serving.md](plan-serving.md) 두 곳(Constitution
  Check VIII 행 · §S8), 이 문서 S41 한 곳.
- **용어집**: `glossary.md §8`(2026-09-16)이 **`과거 모의투자`(붙여쓰기)**로 확정했고
  `실시간 모의투자`와 짝을 이룬다.
- **판단**: **용어집이 맞다.** 짝이 되는 말끼리 띄어쓰기가 갈리면 같은 화면에 두 표기가 선다.
- **구현 상태**: 코드는 이미 붙여쓰기다 — `frontend/src/components/shell/AccountMenu.tsx`의
  `REPLAY_LABEL = "과거 모의투자"`, `frontend/src/components/replay/SessionGlow.tsx`의
  `SESSION_GLOW_LABEL = "과거 모의투자 세션 진행 중"`, `frontend/src/app/replay/page.tsx`의 제목,
  `backend/…/replay/ReplayOrderService`의 오류 문구. 두 프론트 파일은 주석에 용어집 근거까지 적어 두었다.
- **할 일**: 스펙·plan·이 문서의 일곱 자리를 붙여쓰기로 고친다. S90(`glossary.md §8`)은 2026-09-17에
  닫혔으므로 레포 안의 일곱 자리만 고치면 된다.

### 3. 새로 만든 문구 목록 — `screens.md` 등록은 닫혔다(2026-09-17)

⚠️ **`screens.md`와 대조하지 못했다.** 아래는 **코드를 열어 실제 문자열을 옮겨 적은 목록**이다.
2026-09-17에 기획 문서를 더 두지 않기로 했으므로 등록할 곳이 없고, 이 목록이 화면 문구의
기록으로 남는다. 스펙에 이미 있는 것은 그렇게 표시했다.

**뉴스 날짜(US2)**

| 문구 | 자리 | 스펙에 있나 |
| --- | --- | --- |
| `이 시기는 아직 준비되지 않았습니다` | `components/news/DayNotReadyNotice.tsx`의 `NOT_PREPARED_MESSAGE` | **있다** — FR-013이 글자 그대로 정했다 |
| `볼 수 있는 기간` | `components/news/DatePicker.tsx`의 구간 목록 라벨 | 없다 |
| `볼 수 있는 과거 날짜가 아직 없습니다` | 같은 파일의 `NO_COVERAGE_MESSAGE`(백필된 날이 하나도 없을 때) | 없다 — 그 파일 주석도 *"스펙에 문구가 없어 여기서 정했다 — 정정 요청 대상이다"*라고 적어 두었다 |
| `하루 전` · `하루 뒤` · `날짜` | 같은 파일의 `aria-label`(`◀`·`▶`·`<input type="date">`) | 없다 |
| `하루 전 · 준비되지 않은 날` · `하루 뒤 · 준비되지 않은 날` | 같은 파일 `stepLabel()` — 미생성 날짜로 가는 화살표. **색(3급)만으로 알리지 않으려고 이름에 붙였다** | 없다 |
| `오늘로` | 같은 파일의 버튼 | **있다** — FR-012 |

**과거 모의투자(US3~US5)**

| 문구 | 자리 | 스펙에 있나 |
| --- | --- | --- |
| `남은 기간 건너뛰고 결과 보기` | `components/replay/WeekScreen.tsx` | **있다** — FR-032 |
| `다음 주로` (누르는 동안 `넘어가는 중…`) · `종료` | 같은 파일의 조작 줄 | 없다 |
| `이 주에는 거래일이 없어 매매할 수 없습니다` | `components/replay/ReplayOrderBox.tsx`의 `NOT_TRADABLE_MESSAGE` | 없다. 백엔드 문구는 `이 주차에는 거래일이 없어 매매할 수 없습니다`로 **`주`/`주차`가 다르다** — 둘 중 하나로 맞춰야 한다 |
| `이 주에는 토픽을 보고도 매매하지 않았습니다` | `components/replay/DecisionTimeline.tsx`의 `SAW_BUT_DID_NOT_TRADE` | 없다. 상수 주석은 *"문구는 스펙 그대로다"*라고 적었지만, FR-047에 있는 것은 예시 문장 `3주차에 팬데믹 뉴스를 보고도 안 팔았다`뿐이다 |
| `과거 모의투자 세션 진행 중` | `components/replay/SessionGlow.tsx`의 `SESSION_GLOW_LABEL`(`sr-only`) | 없다 |
| `진행 중인 회차` · `지난 회차` · `종료하고 시작` · `고를 수 있는 시나리오가 아직 없습니다` · `아직 마친 회차가 없습니다` | `components/replay/ScenarioList.tsx` | 없다 |
| `회차 성적표` · `같은 기간 벤치마크` · `내 회차` · `전액 현금` · `종목별 기여도` · `벤치마크 없음` | `components/replay/Scorecard.tsx` | 없다 |
| `해설` · `그 구간에 실제로 무슨 일이 있었는지를 적은 글입니다. 정답이 아니며, 판단은 아래 벤치마크와 견줘 스스로 합니다.` | `components/replay/Commentary.tsx` | 없다 |
| `주차별 판단 이력` · `열어 본 토픽` · `매매` · `진행한 주차가 없습니다` · `열어 본 토픽도 매매도 없습니다` | `components/replay/DecisionTimeline.tsx` | 없다 |
| `이 화면의 기준 시점`(`sr-only`) + `N주차 · YYYY-MM-DD 기준` | `components/replay/AsOfBadge.tsx` | 없다 |
| `이 주에 보여 줄 종목이 없습니다` · `이 주에 발생한 토픽이 없습니다` · `공시 자료 없음` · `열어 봄` · `진행 중인 회차가 아닙니다` | `components/replay/WeekScreen.tsx` | 없다 |
| `찾을 수 없는 회차입니다` · `아직 진행 중인 회차입니다` · `과거 모의투자로` | `app/replay/runs/[runId]/page.tsx` · `app/replay/[sessionId]/page.tsx` | 없다 |
| 면책 문구 `본 서비스는 투자 조언이 아닌 …` | `components/replay/ReplayDisclaimer.tsx`의 `REPLAY_DISCLAIMER` | **있다** — FR-049 |

### 4. FR-046 확인율의 세션 해석 — **오너가 ①로 정했다 (2026-09-16)**

> **결정**: 지금 방식을 유지한다. 세션 확인율은 `news` 하나만 채운다.
>
> **그래서 남는 일은 스펙 쪽이다.** FR-046의 *"1차 것을 그대로 쓴다"*가 지금 코드와 어긋나므로
> **그 조항을 고쳐야 한다** — 세션에는 차트·거래량·참고 지표 영역이 없어 넷 중 셋을 판정할 자리가
> 없다는 사실을 조항에 적는다. SC-007은 확인율을 그대로 요구하므로 건드리지 않는다.
>
> **채점표를 읽는 사람이 오해하지 않게 하는 것이 남았다.** 세션 확인율은 구조적으로 최대 25%라
> 1차 확인율과 같은 자리에 같은 모양으로 두면 "이 사람은 확인을 거의 안 했다"로 읽힌다. 화면에
> 그 사실을 한 줄로 밝히는 것을 다음 작업으로 둔다.

아래는 결정 전에 적어 둔 경위다.


- **스펙**: FR-046은 *"확인 체크리스트와 확인율은 1차 것을 그대로 쓴다"*이다.
- **코드**: `frontend/src/components/replay/WeekScreen.tsx`가 주문 상자에 넘기는 `Saw`는 넷 중 하나만
  참일 수 있다 — `news`는 그 주차에 토픽을 열어 봤는지(서버가 `views`로 기록하고 응답의 `viewed`가
  그 값이다)이고, `chart`·`volume`·`fin`은 **고정 거짓**이다. 그 자리의 주석이 이유를 적었다:
  *"세션에는 `SawScope`(차트·거래량·지표 영역 판정)가 없다 — 이 화면에 그 영역이 없기 때문이다."*
- **왜 그대로 쓸 수 없나**: 1차의 확인 체크리스트(`frontend/src/lib/saw.ts`의 `SAW_ITEMS` 넷)는 종목
  상세 화면의 **영역을 실제로 봤는가**로 판정하는데, 주차 화면에는 차트도 거래량도 참고 지표 스트립도
  없다. 그러므로 세션 확인율은 구조적으로 **최대 25%**이고, 그대로 1차 산식(`scoring/CheckRate`)에
  넣으면 채점표의 확인율이 언제나 낮게 나온다.
- **선택지**: ① 세션의 분모를 `news` 하나로 줄인다 ② 주차 화면에 나머지 셋에 해당하는 영역을 만든다
  ③ 세션 채점표에서 확인율을 뺀다(SC-007이 여섯을 요구하므로 SC도 함께 고쳐야 한다).
- **판단**: 셋 다 스펙 변경이라 **오너가 정한다.** 지금 코드는 ①에 가깝게 동작하지만 산식은 1차
  그대로라, 화면과 스펙 어느 쪽도 그 선택을 적어 두지 않았다.

### 5. 계약 `Error.code`에 세션 충돌 코드가 없다 — **오너가 이대로 두기로 했다 (2026-09-16)**

> **결정**: `CONFLICT`를 더하지 않고 `MARKET_CLOSED`를 계속 쓴다. HTTP 상태가 409로 맞고, 화면은
> 코드가 아니라 `message`를 그대로 쓰므로(001 FR-028 ④) 사용자에게 보이는 것이 달라지지 않는다.
>
> **남는 위험을 적어 둔다.** 화면이 `code`로 분기하기 시작하면 세션 충돌과 장 마감이 같은 값으로
> 들어와 갈라지지 않는다. 그때는 `details`의 `sessionId` 유무로 가르지 말고 계약에 코드를 더한다.
> `ReplaySessionService`의 `conflict` 하나만 바꾸면 되도록 두었고, 그 사유를 클래스 주석에 남겼다.

아래는 결정 전에 적어 둔 경위다.


- **어긋남**: 세션 경합(진행 중 세션 있음 · 커서 불일치 · 이미 종료)은 상태 충돌이라 HTTP 409가
  맞는데, `specs/001-foundation/contracts/openapi.yaml`의 `Error.code` enum 열넷
  (`UNAUTHENTICATED`·`NICKNAME_REQUIRED`·`NICKNAME_TAKEN`·`VALIDATION`·`NOT_FOUND`·`MARKET_CLOSED`·
  `INSUFFICIENT_CASH`·`INSUFFICIENT_QTY`·`FX_UNAVAILABLE`·`QUOTE_UNAVAILABLE`·`RIVAL_LIMIT`·
  `RIVAL_SELF`·`UPSTREAM_UNAVAILABLE`·`INTERNAL`)에 그 뜻의 코드가 없다.
- **지금 무엇을 쓰고 있나**(코드 확인): `backend/…/replay/ReplaySessionService`가 **기존 409 코드인
  `MARKET_CLOSED`를 빌려 쓰고** 사용자 문구와 `details`로 뜻을 전한다. 그 자리의 정적 메서드
  `conflict(userMessage, details)` 하나가 전부이고, 클래스 주석이 사유와 `TODO(계약 정정)`을 적어
  두었다 — *"`Error.code`에 `CONFLICT`(또는 `SESSION_CONFLICT`)를 더하면 이 클래스의 `conflict`만
  바꾼다."*
- **범위**: 매매 경로의 "거래일 없는 주차 · 종료된 세션"은 계약이 **명시적으로** `MARKET_CLOSED`로
  정했으므로(`backend/…/replay/ReplayOrderService`가 그 근거를 주석에 적었다) 이 정정과 무관하다.
- **판단**: **계약이 진실이므로 계약을 먼저 고친다**(헌법 I). enum은 001이 소유하고 `ErrorCode`와
  1:1이라 009가 마음대로 더할 수 없다 — 001에 정정 요청을 넣는 것이 순서다.

### 6. 이 문서의 진행 상태 줄이 낡았다

- **어긋남**: 맨 위 인용 블록이 *"**0/90.** 시작 전이다. 서빙 코드는 아직 한 줄도 없다"*라고 적어
  두었는데, 2026-09-16 기준으로 `backend/src/main/java/com/penguinmilk/backend/replay/` 아래에 자바
  파일이 **41개**(하위 `calc/`·`dto/` 포함), 그 테스트가
  `backend/src/test/java/com/penguinmilk/backend/replay/` 아래에 **17개**(`calc/` 다섯 포함) 있고,
  `frontend/src/components/replay/`에 컴포넌트 아홉과 테스트 넷이 있다.
- **판단**: **코드가 맞다.** 체크박스는 다른 작업이 갱신하는 중이므로 이 문서는 건드리지 않았고,
  머리말 한 줄만 그 갱신과 함께 다시 적으면 된다.
- **왜 적어 두나**: 이 레포는 태스크 문서가 100커밋쯤 지나면 낡는다는 것을 이미 겪었다. 상태를
  판단할 때 **문서가 아니라 코드를 먼저 본다**는 규칙이 여기에도 그대로 적용된다.
