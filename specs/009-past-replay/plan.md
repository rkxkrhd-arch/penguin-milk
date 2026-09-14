# Implementation Plan: 과거 뉴스 열람과 과거 모의투자 (009-past-replay)

**Branch**: `docs-S15P21E103-<번호>-009-plan` (스펙 디렉터리 `009-past-replay`, gitlab-convention)
| **Date**: 2026-09-14 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/009-past-replay/spec.md` (Status: Draft, 2026-09-14).
코드 확인은 [research.md](research.md)에 있다 — 스펙 Assumptions가 "1차가 열어 두었다"고 적은 여덟
가지 중 **여섯은 맞았고 둘은 달랐다.**

## Summary

2016년 8월 이후의 어느 날짜든 뉴스를 열어 보고, 큐레이션한 과거 구간을 골라 **그 시점에 실제로
존재하던 정보만 보면서** 한 주씩 매매한 뒤 즉시 채점받는 기능을 만든다. 스토리 다섯 개가 그대로 독립
배포 단위다 — US1 소급 적재(P1) → US2 과거 뉴스 열람(P2) → US3 진입과 지갑 격리(P3) → US4 주 단위
진행과 as-of 게이트(P4) → US5 즉시 채점(P5).

기술 접근은 네 축이다.

1. **바닥 깔기** — 일별 시세·거래일 달력·환율·S&P500을 **이 순서로** 소급 적재한다. 달력 생성기에
   과거 방향 경로를 새로 내고 **거래일 여부는 그 시장의 종가가 있는지로 판정한다**(R2 — 그래서
   시세가 달력보다 먼저다). 환율은 `macro_daily`와 `fx_rate` **양쪽에** 넣어 `FxGate`가 단일 경로로 과거를 읽게
   한다(R3). S&P500은 새 표가 아니라 `macro_daily`의 `CHECK` 확장으로 들어간다(R4). 백필 앞에 사전
   크레딧 추정과 디스크 확인을 붙이고(R5), 채운 구간을 `backfill_coverage`에 남긴다(R6).
2. **날짜 인자 얹기** — 백엔드는 `NewsDateResolver.resolve()` 한 곳에 인자를 더하고, 프론트는 **요청
   URL과 쿼리 키를 같은 함수에서 만드는 통과 지점**을 새로 만든다(R12). 날짜의 소유자는 URL이다.
3. **세션 전용 읽기 경로** — 새 패키지 `com.penguinmilk.backend.replay`를 두고 세션이 부르는 조회를
   전부 그 안에 새로 낸다. 기존 서비스에 "세션이면 커서 기준" 분기를 **넣지 않는다** — 실시간 현재가를
   읽는 지점이 9곳, 현재 환율을 읽는 지점이 8곳이라 분기를 심으면 반드시 한 곳을 빠뜨린다(R7).
   커서는 DB가 소유하고 낙관적 갱신 한 문장으로 전진한다(R8).
4. **돈 계산은 한 곳** — 체결에서 가격·환율·체결시각을 인자로 받는 코어를 뽑아 실시간과 세션이 같은
   산식을 쓴다. 채점은 순수 함수를 그대로 쓰되 구간 단위 진입점을 새로 낸다(R10).

**스펙이 낙관한 세 곳을 plan이 고쳐 잡았다**: 채점은 "호출 지점만 더하기"로 안 되고, 환율 효과는 순수
함수가 아니며, 업종 평균은 뷰가 아니다. 근거는 R9·R10에 있고 `spec.md` 정정 대상이다(아래 Constitution
Check I).

## Technical Context

**Language/Version**: Backend **Java 21** / Spring Boot 3.3.4 (Kotlin 아님 — `src/main/java`) ·
Frontend **TypeScript 5** / Next.js 15 · React 19 (App Router) · Pipeline **Python 3.12**

**Primary Dependencies**: Backend — Spring Data JPA · Spring Security OAuth2 · Flyway · Lettuce(Redis).
Frontend — TanStack Query 5 · Zustand 5 · Tailwind 4 · lucide-react · `openapi-typescript`(계약 생성).
Pipeline — `pyspark` 3.5.7 · `pandas`·`pyarrow` · `sentence-transformers`(기존 배치 재사용). **새 의존성
0개** — 009가 추가하는 라이브러리가 없다.

**Storage**: PostgreSQL 16 — **새 표 다섯 개 + 컬럼 하나 + `CHECK` 확장 하나**(`V3`,
[data-model.md](data-model.md) §1). HDFS Parquet — 백필 산출물(007 `parquet-layout.md` 그대로,
`_SUCCESS` 마커). Redis — **세션은 쓰지 않는다**(R8·R7의 ArchUnit 규칙).

**Testing**: Backend `./gradlew check` — JUnit 5 · AssertJ · Testcontainers(postgres 16.15 + redis
7.4.11) · **ArchUnit**(`ConstitutionArchTest` 갱신 + `ReplaySourceScanTest` 신규) · swagger-parser(계약
diff). Frontend `pnpm test` — vitest + Testing Library. Pipeline `pytest`. **돈 경로 테스트 선행 +
리뷰어 2명**(헌법 IX) — 체결 코어 추출·채점 범위 좁히기·집계 조건 추가가 전부 여기 해당한다.

**Target Platform**: Docker Compose `core` 프로파일(backend·frontend·PostgreSQL·Redis)에서 세션 기능
전체가 돈다. 백필만 `data` 프로파일 + pm·pma의 네이티브 HDFS/YARN을 쓴다. 브라우저는 1차와 같다.

**Project Type**: web application — `backend/`(새 패키지 `replay`) + `frontend/`(새 라우트와 컴포넌트) +
`ai/`(기존 `collector`·`backfill` 확장)

**Performance Goals**: 날짜 선택 → 토픽 표시 1초 이내(95백분위, SC-004 — 005 SC-001과 같은 예산) ·
주차 화면 조회도 같은 예산 · 백필은 구간에 비례(10개월 기준 약 40시간, 10년이면 460시간)

**Constraints**: 세션 경로에서 실시간 현재가를 읽는 코드 0곳이고 **빌드가 막는다**(SC-011) · 커서 이후
데이터 노출 0건(SC-001) · 되돌리는 경로가 화면·주소·API를 통틀어 0개(SC-012) · 재무는 공시일 기준
(SC-013) · 1차 화면의 동작을 바꾸지 않는다(FR-050·SC-014) · 예산 가드 상한 6만 크레딧(FR-006) ·
`core`가 `data`에 기동 의존하지 않는다(헌법 추가 제약)

**Scale/Scope**: 확정 구간 약 10개월 추정(R1 — 예산 60,000크레딧 ÷ 실측 하루 188토픽 ≈ 319일) · 프리셋
30~50개 × 4~26주 · 종목 48 · 국가 5 · `replay_week_metric` 최대 약 6만 행 · `backfill_coverage` 약
1,500행 · 새 엔드포인트 12개 + 기존 4개에 인자 추가

**NEEDS CLARIFICATION**: 없다. 스펙이 열어 둔 세 가지(백필 구간 길이·미생성 구간 처리·동시 세션 수)는
FR이 이미 값에 종속되지 않게 쓰였거나(R1) 스펙 Assumptions가 정했다. 오너 확인이 필요한 두 건은 아래
Constitution Check 뒤에 적었다.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.* — 헌법 **1.0.2** 기준.

| 원칙 | 판정 | 근거 |
| --- | --- | --- |
| **I 스펙이 진실** | **예 (조건부)** | FR-001~050만 구현하고 새 FR을 만들지 않는다. **다만 research가 스펙의 사실 오류 셋을 찾았다** — FR-038의 "업종 평균은 뷰다"(읽는 코드 0곳), FR-043의 "호출 지점만 더한다"(`scoreT1()`은 인자 0개 전량 스캔), FR-045의 "환율 효과도 순수 함수"(서비스이고 Redis를 읽는다). 헌법 I이 "스펙과 코드가 어긋나면 스펙을 먼저 고친다"·"코드 MR에 `spec.md` 변경을 섞지 않는다"고 정했으므로 **이 셋과 R14의 정정 둘(008의 `disclosed_at`, `financial_normalize.py`의 낡은 주석)을 `docs` 타입 MR 하나로 먼저 낸다.** 그 MR이 머지되기 전에는 구현 MR을 내지 않는다. R14가 찾은 프론트엔드 주석 여섯 곳의 끊어진 `009` 참조는 **고치지 않고 오너 판단으로 남긴다** — 대상이 001인지 010인지 근거가 갈린다 |
| **II 정보 위계** | **예** | 주차 화면의 재무(FR-033 ③)는 3급 지표다 — 참고 지표 스트립 하나에 담고 카드형으로 쪼개지 않으며, **업종 평균 없이 표시하지 않는다.** `replay_week_metric`이 주차별 업종 평균의 입력을 제공하는 이유가 이것이다(data-model §5). ⓘ 툴팁 3줄은 `metric_help`를 그대로 쓴다 |
| **III 환율 단일 통과** | **예** | 세션 환산도 `getUsdKrwRate(at)` 하나만 통과한다. **R3이 백필을 `fx_rate`에도 적재하기로 한 이유가 정확히 이것** — `macro_daily`에만 넣으면 as-of 환율이 `FxGate` 밖으로 새고 그 순간 이 원칙이 깨진다. 체결 환율은 `Order.fx_rate`에 저장한다(주차 시점 환율). `ConstitutionArchTest:112-113`의 환산 허용 패키지에 `replay`를 더하는 것은 **규칙 목록 갱신이지 원칙 완화가 아니다** — 환산 경로는 여전히 `FxGate` 하나다 |
| **IV LLM 격리** | **예** | 009는 LLM을 새로 부르지 않는다. 백필이 기존 `report-generate`를 그대로 쓰고 `GMS_KEY`는 그 컨테이너에만 있다. 서빙 경로 호출 0건 — 세션·채점·프리셋 어디에도 LLM이 없다. 프리셋 후보 생성도 규칙 기반(급증 × 변동성)이다(R11) |
| **V 단순성** | **예** | 새 표 다섯 개의 필요성을 각각 적었다(data-model). **만들지 않은 것이 더 많다** — 주차 롤업은 표가 아니라 조회이고(§7), 벤치마크는 새 표가 아니라 `CHECK` 확장이며(§8), 업종 평균은 저장하지 않고 기존 순수 함수가 계산한다(§5). ES·MSA 없음. 새 Kafka 채널 0개. 새 의존성 0개 |
| **VI 2차 확장 대비** | **예** | 009가 그 2차다. 1차가 열어 둔 넷을 실제로 쓴다 — 리포지토리 계층(위반 0건), `getUsdKrwRate(at)`(시그니처가 이미 있어 구현만), `Wallet.kind`·`run_id`(**스키마 변경 없음**), 채점 엔진 분리(트리거는 분리돼 있고 순수 함수는 재사용, 진입점만 신규 — R10). 새 조회도 전부 리포지토리 계층에만 둔다 |
| **VII 인증·개인정보** | **예** | 세션은 로그인 + 닉네임 확정이 필요하다(지갑을 만든다). 저장은 `google_sub`만 그대로. **회차 기록과 판단 이력은 본인만 조회한다** — 남의 회차를 여는 경로를 만들지 않는다. RK-09(포트폴리오 열람에서 주문 시각·개별 체결 이력 비노출)는 남의 포트폴리오에 대한 조항이라 내 판단 이력에는 걸리지 않는다. 탈퇴 시 `replay_session`·`wallet`이 `ON DELETE CASCADE`로 함께 지워진다 |
| **VIII 용어** | **예** | 사용자에게 보이는 이름은 **`과거 모의 투자`**, 코드·패키지·표 이름은 `replay`. `glossary.md §8`에 이 구분을 한 줄 더한다(docs MR). 도메인 `토픽`과 Kafka 토픽 구분은 009가 Kafka를 건드리지 않으므로 그대로 |
| **IX 테스트** | **예** | 돈 경로를 셋 바꾼다 — 체결 코어 인자화, `ScoringEngine`의 지갑 종류 조건, `OrderRepository` 집계 여섯 개의 지갑 조건. **셋 다 테스트를 먼저 쓰고 MR은 리뷰어 2명이다.** NF-01 세 개(`Nf01FxConsistencyIT`·`NfConsistencyIT`·`RankingConsistencyIT`)가 머지 게이트로 그대로 선다. UI는 `quickstart.md`의 수동 시나리오로 대체한다 |
| 추가 제약 — 확정 상수 | **예** | 플레이 지갑 시드는 `Constants.SEED_KRW`(10,000,000)를 그대로 쓴다 — 값을 새로 두지 않는다. 거래 시장 미국만(FR-022), 기준 통화 KRW는 §14 그대로 |
| 추가 제약 — core 프로파일 | **예** | 세션·채점·날짜 열람이 전부 backend·frontend·PostgreSQL 안에서 돈다. **`backfill_coverage`를 새로 만든 이유의 절반이 이것** — HDFS `_SUCCESS` 마커를 백엔드가 읽으면 `core`가 `data`에 기동 의존하게 된다(R6) |

**위반 없음 — Complexity Tracking을 비운다**(Governance).

### 오너 확인이 필요한 두 건

1. **진입점을 계정 메뉴에 둔다**(R13). FR-018의 "메뉴"가 좌측 레일인지 계정 메뉴인지 스펙이 정하지
   않았다. 레일에 두면 `navItems.ts:35`의 "네 개다" 결정을 뒤집고 상시 레일이 전역 모드처럼 읽히는데,
   FR-018은 오히려 "전역 모드 전환이 아니다"라고 적었다. 계정 메뉴를 골랐으나 확인을 받는다.
2. **진행 중 세션은 사용자당 하나**(FR-027). 스펙 Assumptions가 "기획서가 정하지 않은 값이며 오너 확인이
   필요하다"고 적어 둔 항목이다. plan은 이 값을 부분 유니크 인덱스로 스키마에 박았다(data-model §4) —
   바뀌면 마이그레이션이 함께 바뀐다.

### Post-Design 재확인 (Phase 1 후)

`data-model.md`가 새 표 다섯 개의 필요성을 각각 근거와 함께 적었고 **만들지 않기로 한 셋**(주차 롤업 표,
벤치마크 표, 업종 평균 저장)을 명시해 V를 지킨다. `contracts/asof-gate.md`가 III(환율 단일 통과)와
FR-036(단일 계층)을 **패키지 경계의 계약**으로 고정하고, 금지 목록을 `ReplaySourceScanTest`가 소스
스캔으로 강제한다 — 1차의 `FxSourceScanTest`와 같은 방식이다. `contracts/README.md`가 계약 파일을
복제하지 않고 001의 `openapi.yaml` 하나만 고치기로 해 I을 지킨다. **통과.**

## Project Structure

### Documentation (this feature)

```text
specs/009-past-replay/
├── spec.md                  # 2026-09-14 작성 (Draft)
├── plan.md                  # 이 파일
├── research.md              # Phase 0 — 결정 R1~R15 + 스펙 주장 대조표
├── data-model.md            # Phase 1 — V3 마이그레이션 · 새 표 5 · 만들지 않는 것
├── contracts/
│   ├── README.md            #   001 openapi.yaml에 더할 경로와 인자 · 쓰지 않는 것
│   └── asof-gate.md         #   세션 읽기 계층의 규약 · 금지 목록 · 누출 0건 증명법
├── quickstart.md            # Phase 1 — US1~US5 검증 시나리오 + 1차 회귀
├── checklists/requirements.md
└── tasks.md                 # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
backend/src/main/java/com/penguinmilk/backend/
├── replay/                      # ★ 신규 — 세션 전용. 이 패키지 밖을 읽지 않는다 (R7)
│   ├── package-info.java        #   무엇을 하지 않는가 (기존 order·ranking·scoring 관례)
│   ├── AsOfCursor.java          #   커서 값. 모든 조회 메서드의 첫 인자
│   ├── ReplaySession.java       #   엔티티 + 낙관적 전진 (R8)
│   ├── ScenarioPreset.java      #   프리셋 엔티티 · 검수 게이트
│   ├── ReplayQueryRepository.java   # 주차 롤업 조회 — 전부 커서 기준
│   ├── ReplayValuationService.java  # 주차 종가 평가 (FR-037)
│   ├── ReplayOrderService.java  #   체결 코어에 주차 값을 넘긴다
│   ├── ReplayScoringService.java#   구간 단위 채점 진입점 (R10)
│   ├── calc/                    #   초과수익률 · 벤치마크 — 순수 함수 (신규)
│   └── dto/
├── order/OrderPlacement.java    # ✂ 체결 코어를 인자로 분리 (실시간·세션 공용)
├── scoring/ScoringEngine.java   # ✂ 미채점 스캔에 kind='live' 조건
├── wallet/OrderRepository.java  # ✂ 집계 6개에 지갑 조건
├── fx/FxRateRepository.java     # ✚ as-of 조회 메서드 하나
├── fx/RedisFxGate.java          # ✚ at 인자 구현 (지금은 무시한다)
└── topic/NewsDateResolver.java  # ✚ resolve(LocalDate) — 소비처 4곳

backend/src/main/resources/db/migration/V3__과거_모의투자_표를_세운다.sql
specs/001-foundation/schema.sql                    # 같은 내용을 함께 (SchemaSyncIT가 대조)
specs/001-foundation/contracts/openapi.yaml        # replay (009) 배너 + AsOfDate 파라미터

backend/src/test/java/com/penguinmilk/backend/
├── arch/ReplaySourceScanTest.java   # ★ 신규 — SC-011
├── arch/ConstitutionArchTest.java   # ✂ 환산 허용 패키지에 replay
├── replay/ReplayAsOfLeakIT.java     # ★ 신규 — SC-001 구간 전수
└── contract/ReplayContractTest.java # ★ 신규

frontend/src/
├── app/replay/                  # ★ 신규 라우트 — 시나리오 선택 · 주차 화면 · 결과
├── components/replay/           # ★ 신규 — 이 화면 전용. 두 번째 소비처가 생기면 shell로
├── components/news/DatePicker*  # ★ 신규 — 날짜 선택기 (FR-009·FR-010·FR-012)
├── lib/replay.ts                # ★ 신규 훅
├── lib/news.ts                  # ✚ 여섯 훅에 date 인자 + URL·키 공용 함수 (R12)
├── lib/queryKeys.ts             # ✚ 뉴스 키에 날짜 축
├── lib/routes.ts                # ✚ 주소 생성 함수
└── components/shell/AccountMenu.tsx  # ✚ `과거 모의 투자` 진입점 (R13)

ai/
├── collector/batch_daily.py     # ✚ --calendar-from/--to · fx 스킵 · SPY · coverage 기록
├── collector/price_kis.py       #   기존 fetch_overseas_daily 재사용 (변경 없음)
├── backfill/run.py              # ✚ 사전 크레딧 추정 · 디스크 가드 · coverage 기록
├── backfill/presets.py          # ★ 신규 — 프리셋 후보 생성 (R11)
└── backfill/week_metrics.py     # ★ 신규 — 주차 재무 적재 (R9, compute_snapshot 재사용)
```

**Structure Decision**: 1차가 만든 패키지 경계를 그대로 두고 **옆에 하나를 더한다.** `replay`가 새
최상위 패키지인 것은 기존 패키지가 전부 스펙 하나에 1:1로 대응하는 관례를 따른 것이고(`order`·`ranking`·
`scoring`·`topic`…), 더 중요하게는 **세션의 읽기를 한 울타리 안에 모아야 소스 스캔으로 금지 목록을
강제할 수 있기 때문이다**(R7). 기존 패키지에 대한 변경은 위 트리의 `✂`·`✚` 일곱 곳뿐이고 전부
"넓히기"다 — 인자를 더하거나 조건을 좁히는 것이라 1차 동작이 달라지지 않는다(FR-050).

프론트는 `frontend/AGENTS.md §10`을 따른다 — 과거 모드 전용 컴포넌트는 `components/replay/`에 두고
`ui/`·`shell/`로 올리지 않는다. 두 번째 소비처가 생기는 순간이 올릴 때다. 날짜 선택기만 `components/news/`
에 두는데, 뉴스 화면이 그 유일한 소비처이기 때문이다.

파이프라인은 `ai/`의 기존 구조를 그대로 쓴다. 새 디렉터리를 만들지 않고 `backfill/`에 파일 둘을 더한다 —
프리셋 후보 생성과 주차 재무 적재가 둘 다 백필이 끝난 뒤에 도는 후처리다.

## Complexity Tracking

> Constitution Check 위반 없음 — 표를 채우지 않는다.
