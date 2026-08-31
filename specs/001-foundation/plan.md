# Implementation Plan: 펭귄밀크 기반 기능 (001-foundation)

**Branch**: `docs-S15P21E103-101-001-plan` (스펙 디렉터리 `001-foundation`) | **Date**: 2026-08-28 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/001-foundation/spec.md` (Clarifications Session 2026-08-28 반영)

**Note**: This template is filled in by the `/speckit-plan` command; its definition describes the execution workflow.

## Summary

구글 OAuth 단일 로그인 → 닉네임 확정 시 계정·live 지갑(₩10,000,000) 생성, 원화 환산 전부가 통과하는 **환율 게이트 하나**, 전 화면이 들어가는 전역 셸, 비로그인 열람 + 로그인 유도, 로그아웃·탈퇴(연쇄 삭제). 그리고 002~008이 재사용하는 **엔티티(FR-027)·공유 계약 4종(FR-028)**을 이 스펙이 확정한다.

기술 접근: Spring Boot 3 모듈러 모놀리스(헌법 V) 위에 (1) `FxGate` 단일 서비스 — Redis `fx:usdkrw`(1h) → `fx:usdkrw:last` → `fx_rate` 테이블, 서빙 경로에 외부 호출 없음(수집은 007), (2) `AssetValuation` 단일 서비스 — 헤더·지갑·랭킹이 같은 함수로 총 평가자산 계산(NF-01), (3) `CustomError` + 전역 예외 핸들러 단일 출구(FR-028 ④·FR-029), (4) Flyway V1 = `schema.sql`(이미 확정, `S15P21E103-97`) + 목 seed(002~006 병행 개발), (5) 요청 ID·구조화 로그·`/health`·메트릭 노출(008이 수집).

**이 plan이 새로 만든 산출물**: `plan.md`, `research.md`, `quickstart.md`, `contracts/jamo-decomposition.md`, `openapi.yaml` Error 스키마 보강(`requestId`·`timestamp`·`INTERNAL`). **이미 있던 산출물**(dev 머지 `b49e263`, `S15P21E103-97`): `data-model.md`, `schema.sql`, `contracts/openapi.yaml` — 이 plan은 그것을 전제로 하고 재작성하지 않는다. `data-model.md §6`의 001 정정 후보 7건은 이 브랜치에서 spec.md Key Entities에 반영했다.

## Technical Context

**Language/Version**: Backend **Java 21 / Spring Boot 3.3.x**(스캐폴드 3.3.4; 메이저 3 고정, 패치 핀은 008 FR-003) · Frontend **TypeScript 5 / Next.js 15 / React 19 / Tailwind CSS 4**(008 Clarifications 2026-08-28; 메이저를 여기서 고정하고 전 스펙이 따른다 — 런북 부록 E. 현 스캐폴드 Vite + React 18은 `-9`에서 교체) · Pipeline Python 3.12(007, 이 plan 범위 밖)

**Primary Dependencies**: Spring Security OAuth2 Client(구글, 헌법 VII 위임) · Spring Session Data Redis(세션 쿠키 `SESSION`, `session:{id}` 7d) · Spring Data JPA + Flyway · Spring Data Redis · springdoc-openapi(`/v3/api-docs` ↔ `contracts/openapi.yaml` diff, `arch/api.md §5`) · Micrometer Prometheus registry · ArchUnit(헌법 III·VI 검사) · Frontend: `openapi-typescript`(타입 생성) · `@stoplight/prism-cli`(목 서버)

**Storage**: PostgreSQL 16.15(`pg_trgm`, `schema.sql` 테이블 23·인덱스 14·뷰 1) · Redis 7.4.11(AOF·noeviction — `fx:usdkrw`, `fx:usdkrw:last`, `session:*`, `wallet:{userId}` 5m, `price:*`)

**Testing**: Backend JUnit 5 + Spring Boot Test + **Testcontainers(PostgreSQL 16·Redis 7 실컨테이너)**. 돈 경로(환율 게이트·총 평가자산·시드 지급·탈퇴 연쇄 삭제)는 **테스트 선행**(헌법 IX). **NF-01 환율 일관성 테스트**는 통합 테스트로, 실패 시 머지 차단(008 FR-016). Frontend 컴포넌트 테스트 최소, UI 흐름은 `quickstart.md` 수동 시나리오로 대체(헌법 IX)

**Target Platform**: Docker Compose `core` 프로파일(postgres·redis·backend blue/green·frontend·nginx, ≤3GB) — Windows 개발 노트북 16GB. Nginx가 `/api`·`/health`만 backend로 프록시

**Project Type**: web application — `backend/` · `frontend/` · `seed/` · `specs/`(문서). `pipeline/`은 007

**Performance Goals**: 헤더 자산·기준환율 표시 p95 1초(SC-009) · 조회 p95 200ms(008 FR-021) · 환율 게이트 캐시 히트 1ms 미만 · 닉네임 중복 검사 p95 100ms(실시간 입력)

**Constraints**: 기준 통화 KRW · 원화 환산은 `FxGate` 한 경로만(SC-004 검사) · 저장 식별 정보 `google_sub`·닉네임만, 응답·로그에 실명·이메일·프로필 이미지 0건(SC-005) · 서빙 경로에 외부 API 호출 없음(환율·시세 원천은 007 수집기가 DB/Redis에 적재) · `core` 프로파일만으로 기동 · 헌법 V: ES·MSA 금지, 새 테이블은 001 spec → `data-model.md` → `schema.sql` 순서

**Scale/Scope**: 사용자 수백 · 종목 48 · 토픽 3~5천 · 일봉 약 2만 행 · 화면 셸 1 + 인증 화면 2(닉네임·로그인 다이얼로그) · API 001 소유 = `shared` 3 + `auth` 4(+ Spring 표준 OAuth 시작 경로) + `wallet` 1(003과 공유)

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.* — 헌법 1.0.2 기준(II 문구 PATCH는 001 N/A). 001에 걸리는 항목을 예/아니오로 판정하고 나머지는 해당 없음(N/A)을 명시한다.

| 원칙 | 판정 | 근거 |
| --- | --- | --- |
| **I 스펙이 진실** | **예** | 모든 태스크가 FR-001~029를 구현. 새 FR 없음. 이 plan에서 spec.md에 반영한 것은 `data-model.md §6` 정정 후보 7건(Key Entities만, FR 번호·SC 불변) — Clarifications 세션에 기록 |
| II 정보 위계 | N/A | 001에 3급 지표 화면 없음. `metric_help.caveat NOT NULL`은 schema.sql이 지킴(002 소비) |
| **III 환율 단일 통과** | **예** | `FxGate.getUsdKrwRate(at?)` 하나. 호출 지점 = `AssetValuation`(헤더·지갑·랭킹), 주문 체결(003), 화면 표시 API. 다른 곳의 환율 조회·캐시 금지 — ArchUnit 규칙으로 `fx:` Redis 키·`fx_rate` 테이블 접근을 `fx` 패키지에만 허용(SC-004 검사). stale은 매매를 막지 않음(FR-019). 성공값 부재만 미국 매매 차단(clarify Q4) |
| IV LLM 격리 | N/A | 001에 LLM 없음. `ANTHROPIC_API_KEY`는 backend 환경 변수에 없음 |
| **V 단순성** | **예** | 모듈러 모놀리스 1개 프로세스. 새 테이블·Kafka 토픽·이벤트 없음(schema.sql 그대로). 컷인·확인율 관련 테이블 없음(`orders.saw_*` 4컬럼) |
| **VI 2차 확장 대비** | **예** | DB 조회는 리포지토리 계층에만(ArchUnit: `@Repository` 밖 `EntityManager`·`JdbcTemplate`·Redis 템플릿 직접 사용 금지) · `getUsdKrwRate(at?)` 시그니처 열어 둠(1차 `at` 무시) · `wallet.kind`·`run_id` 처음부터(schema.sql) · 채점 엔진은 004 |
| **VII 인증·개인정보** | **예** | 구글 OAuth 단일, Spring Security OAuth2 Client 위임 · `users`에 `google_sub`·`nickname`·`created_at`만 · `/api/auth/me` 응답에 PII 없음 · 로그 MDC에 내부 `userId`만 · 탈퇴 시 `ON DELETE CASCADE` + `ranking:live` ZREM + 나를 등록한 `rival` 행 삭제 + 세션 전부 무효 |
| VIII 용어 | 예 | 도메인 `토픽`만 등장. Kafka 없음 |
| **IX 테스트** | **예** | 돈 경로 테스트 선행 — tasks에서 각 US의 테스트 태스크가 구현 태스크 앞. NF-01 통합 테스트 = 머지 게이트. UI는 quickstart 수동 시나리오 |
| 추가 제약 — 확정 상수 | 예 | 시드·환율 TTL은 `spec/plan.md §14`와 같은 값의 상수 클래스에서 읽음. `SEED_KRW`·`FX_CACHE_TTL` 환경 변수는 개발용 오버라이드만 |
| 추가 제약 — core 프로파일 | 예 | backend는 postgres·redis만 의존. Kafka·HDFS 클라이언트 의존성 없음 |
| Complexity Tracking | 비어 있음 | 위반 없음 |

**Post-design 재확인(Phase 1 후)**: `data-model.md`·`schema.sql`이 III·VI·VII를 DB 제약으로 강제(users 컬럼 3개, wallet `UNIQUE NULLS NOT DISTINCT`, CASCADE, `nickname` CHECK). `openapi.yaml` Error 스키마에 `requestId`·`INTERNAL` 추가는 계약 확장이며 헌법 항목 무관. **통과.**

## Project Structure

### Documentation (this feature)

```text
specs/001-foundation/
├── spec.md              # Clarifications Session 2026-08-28 + Key Entities 정정 7건 반영
├── plan.md              # 이 파일
├── research.md          # Phase 0 — 결정 13건 (근거·기각 대안)
├── data-model.md        # Phase 1 — 이미 확정 (S15P21E103-97). 테이블 23·인덱스 14·뷰 1
├── schema.sql           # Phase 1 — Flyway V1 원본 (S15P21E103-97)
├── contracts/
│   ├── openapi.yaml     # 공유 계약 4종 + 001~006 엔드포인트 27 (S15P21E103-97) — Error에 requestId·timestamp·INTERNAL 보강
│   └── jamo-decomposition.md  # 006(Java) ↔ 007(Python) 자모 분해 계약 — 같은 테스트 벡터
├── quickstart.md        # Phase 1 — US1~US5 수동 시나리오 + 자동 테스트 실행
├── checklists/requirements.md
└── tasks.md             # Phase 2 (/speckit-tasks) — 79 태스크, Phase 1·2 = -9, US1~5 = -17~-21
```

### Source Code (repository root)

```text
backend/                                  # Spring Boot 3.3 · Java 21 · Gradle Kotlin DSL (스캐폴드 있음)
├── build.gradle.kts                      # + security-oauth2-client · session-data-redis · data-jpa · data-redis · flyway · springdoc · micrometer-prometheus · testcontainers · archunit · verifySchemaSync 태스크
├── src/main/java/com/penguinmilk/backend/
│   ├── BackendApplication.java
│   ├── common/
│   │   ├── error/                        # CustomError · ErrorCode(enum ↔ openapi Error.code) · GlobalExceptionHandler(@RestControllerAdvice) · ErrorResponse
│   │   ├── web/                          # RequestIdFilter(X-Request-Id → MDC·응답 헤더) · FilterExceptionBridge(HandlerExceptionResolver 위임)
│   │   ├── observability/                # 요청 로그(JSON 한 줄) · Micrometer 태그 · fx_cache_hit_total 카운터
│   │   ├── text/                         # Jamo (contracts/jamo-decomposition.md 구현, 006이 사용)
│   │   └── config/                       # SecurityConfig(EntryPoint·AccessDeniedHandler·OAuth2 성공 핸들러) · RedisConfig · JpaConfig · Constants(시드·TTL = spec/plan.md §14)
│   ├── auth/                             # /api/auth/me · /api/auth/logout · 인증 상태 계약 ① · OAuth2UserService(sub만 추출)
│   ├── user/                             # users 엔티티·리포지토리 · 닉네임 검사/확정(+ 지갑 지급 트랜잭션) · 탈퇴(연쇄 삭제 + ZREM + 세션 무효)
│   ├── wallet/                           # wallet·position 리포지토리 · AssetValuationService(총 평가자산 = 현금 + Σ 수량×현재가×환율) · /api/wallet
│   ├── fx/                               # FxGate(getUsdKrwRate(at?)) · RedisFxGate · FxCacheWarmer(seed·수집기 훅) · FxRateRepository · Redis fx:usdkrw / fx:usdkrw:last · stale 판정(market_calendar) · /api/fx/usdkrw · 계약 ② — fx: 키·fx_rate 접근은 이 패키지만
│   ├── quote/                            # QuoteService(Redis price:{mkt}:{code} → 마지막 값) · /api/quotes/{companyId} · 계약 ③
│   ├── company/                          # company 엔티티·리포지토리 (002가 확장)
│   └── market/                           # market_calendar 리포지토리 (fx stale · 003 장 개폐 · 004 T+1이 공유)
├── src/main/resources/
│   ├── application.yml                   # management base-path / · exposure health,prometheus · session store redis · flyway locations(+ seed 프로파일)
│   ├── db/migration/V1__baseline.sql     # = specs/001-foundation/schema.sql (verifySchemaSync가 SHA-256 동일성 검사)
│   └── logback-spring.xml                # JSON 로그 · MDC requestId·userId
└── src/test/java/com/penguinmilk/backend/
    ├── fx/FxGateTest · fx/Nf01FxConsistencyIT   # 돈 경로 테스트 선행 · NF-01 머지 게이트
    ├── wallet/AssetValuationTest · user/SeedGrantIT · user/WithdrawCascadeIT
    ├── common/error/GlobalExceptionHandlerTest · common/web/FilterExceptionBridgeTest · common/text/JamoTest
    ├── arch/ConstitutionArchTest         # VI 리포지토리 계층 · III fx 접근 격리 (ArchUnit)
    └── contract/OpenApiDiffTest          # /v3/api-docs ↔ contracts/openapi.yaml

frontend/                                 # Next.js 15 · React 19 · TypeScript 5 · Tailwind 4 (Vite 스캐폴드를 -9에서 교체)
├── package.json
├── src/app/                              # App Router — layout.tsx(전역 셸) · page.tsx(뉴스) · stocks/ · onboarding/nickname/
├── src/components/shell/                 # Header(탭·자산·랭킹·로그인 버튼) · Footer(면책) · LoginDialog · StaleFxBadge · DelayedBadge
├── src/api/schema.d.ts                   # openapi-typescript 생성물 (커밋)
├── src/api/client.ts                     # fetch 래퍼 — Error 스키마 → 카드 단위 재시도(FR-029) · 401 → LoginDialog · 403 NICKNAME_REQUIRED → 닉네임 화면
└── src/lib/                              # 원화 포맷 · 색(emerald/pink) — 표시만, 계산 없음(NF-01)

seed/                                     # 목 데이터 (008 FR-005) — Flyway R__ · seed 프로파일에서만
├── R__seed_company.sql                   # 종목 48 (업종 6 × KR/US)
├── R__seed_calendar_fx.sql               # market_calendar 1년 · fx_rate 1행(초기 환율 — "성공값 없음" 상태를 만들지 않음)
├── R__seed_prices.sql                    # daily_price 90일 (Redis price:* 는 SeedRunner가 SET)
├── R__seed_topics.sql                    # topic·topic_company·topic_article·keyword(term_jamo 포함)·keyword_alias·topic_keyword·keyword_related·keyword_daily
├── R__seed_financial.sql                 # financial_fact·financial_snapshot·metric_help 7행
└── R__seed_users.sql                     # 목 사용자 3(penguin1~3) + 지갑·포지션·주문 (NF-01 테스트 픽스처와 공유)

docker-compose.yml                        # core: backend에 seed/ 마운트, SPRING_PROFILES_ACTIVE=core,seed
```

**Structure Decision**: 부록 E의 web application 구조(`backend/`·`frontend/`·`seed/`)를 그대로 쓴다. 백엔드는 **도메인 패키지 1단(`auth`·`user`·`wallet`·`fx`·`quote`·`company`·`market`) + `common`** — 모듈러 모놀리스(헌법 V)이되 패키지 경계를 ArchUnit으로 지킨다. `fx`와 `wallet.AssetValuationService`가 헌법 III의 "단일 통과 지점"이고, 다른 스펙(002~004)은 이 두 패키지를 **호출만** 한다. 프론트는 Next.js App Router의 `layout.tsx`가 전역 셸(US3)이라 002~006 화면이 그 안에 들어간다. `seed/`는 Flyway repeatable 마이그레이션(`R__`)으로 `seed` 프로파일에서만 적용 — 운영 프로파일에는 없다.

## Phase 0 — Research

[research.md](research.md) — 결정 13건: R-01 인증 위임 · R-02 세션(Redis) · R-03 환율 게이트 캐시 계층(서빙 경로 외부 호출 없음) · R-04 stale 판정(직전 영업일 고시 기준) · R-05 총 평가자산 단일 서비스 · R-06 에러 처리 단일 출구 · R-07 에러 코드 정합(`UNAUTHENTICATED`·`INTERNAL`) · R-08 닉네임 중복 검사 · R-09 Flyway V1 = schema.sql · R-10 목 seed · R-11 자모 분해 계약 · R-12 관측 노출 · R-13 CSRF(쿠키 토큰 + 헤더).

## Phase 1 — Design & Contracts

- `data-model.md`·`schema.sql`: **기존 산출물 유지.** 이 plan에서 바뀐 것은 §6 정정 후보 7건이 spec.md Key Entities에 반영되어 "후속 MR 대상" → "반영됨"으로 표시된 것.
- `contracts/openapi.yaml`: `Error`에 `requestId`(필수)·`timestamp`(선택), `code` enum에 `INTERNAL` 추가. 그 외 엔드포인트 불변. Cushion `arch/api.md §2-4·§4` 동기화 완료.
- `contracts/jamo-decomposition.md`: 신규 — 006 검색(Java)과 007 적재(Python)가 같은 규칙·같은 테스트 벡터.
- `quickstart.md`: US1~US5 수동 시나리오, 에러 형식·관측 확인, 자동 테스트 실행.

## Phase 2 — Tasks (다음 명령 `/speckit-tasks`)

Foundational(= `S15P21E103-9`): 스캐폴드 의존성 · Flyway V1 + `verifySchemaSync` · `seed/` + `SeedRunner` · `common/*`(에러·요청 ID·로그·health/metrics·Jamo) · SecurityConfig · 계약 ①②③ 구현 · 프론트 Next.js 교체 + 셸 골격 + `schema.d.ts`. 그 뒤 US1(닉네임·시드) → US2(FxGate·AssetValuation·NF-01) → US3(셸 완성) → US4(비로그인·다이얼로그·returnTo) → US5(로그아웃·탈퇴). 각 US는 **테스트 태스크 → 구현 태스크** 순(헌법 IX).

## Complexity Tracking

> **Fill ONLY if Constitution Check has violations that must be justified**

(비어 있음 — 헌법 위반 없음. 헌법 Governance: 이 표는 위반 정당화에 쓰지 않는다.)
