---

description: "Task list for 001-foundation implementation"
---

# Tasks: 펭귄밀크 기반 기능 (001-foundation)

**Input**: Design documents from `/specs/001-foundation/` — plan.md · spec.md(Clarifications 2026-08-28) · research.md(R-01~R-12) · data-model.md · schema.sql · contracts/openapi.yaml · contracts/jamo-decomposition.md · quickstart.md

**Prerequisites**: plan.md (required), spec.md (required for user stories), research.md, data-model.md, contracts/

**Tests**: 헌법 IX — **돈 경로(환율 게이트·총 평가자산·시드 지급·탈퇴 연쇄 삭제)는 테스트 태스크가 구현 태스크 앞에 온다.** NF-01 통합 테스트는 머지 게이트(008 FR-016). 계약·헌법 검사(OpenAPI diff·ArchUnit·Jamo 벡터)도 테스트로 둔다. UI는 quickstart 수동 시나리오로 대체(헌법 IX).

**Organization**: Phase 1·2 = Jira **`S15P21E103-9` [001] 골격**. Phase 3~7 = 스토리 이슈 **`-17`(US1 AU-01) · `-18`(US2 FX-01) · `-19`(US3 GL-01) · `-20`(US4 AU-06) · `-21`(US5 AU-08)**. 런북 §7-1: Phase 2가 dev에 머지된 뒤 스토리가 Ready.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1~US5)
- 경로는 저장소 루트 기준. 백엔드 패키지 루트 `backend/src/main/java/com/penguinmilk/backend/` = `B/`, 테스트 루트 `backend/src/test/java/com/penguinmilk/backend/` = `BT/`, 프론트 `frontend/src/` = `F/`

## Path Conventions

- Web app (plan.md): `backend/`(Spring Boot 3.3 · Java 21) · `frontend/`(Next.js 15 · React 19 · TS 5 · Tailwind 4) · `seed/`(Flyway `R__` 목 데이터) · `specs/001-foundation/`(문서)
- 스키마 진실 `specs/001-foundation/schema.sql`, 계약 진실 `specs/001-foundation/contracts/openapi.yaml`

---

## Phase 1: Setup (Shared Infrastructure) — Jira `S15P21E103-9` ①

**Purpose**: 스캐폴드(Spring Boot 3.3.4 · Vite)를 plan의 스택으로 맞춘다. 코드 로직 없음.

- [X] T001 `backend/build.gradle.kts`에 의존성 추가 — `spring-boot-starter-security`, `spring-boot-starter-oauth2-client`, `spring-session-data-redis`, `spring-boot-starter-data-jpa`, `spring-boot-starter-data-redis`, `spring-boot-starter-validation`, `flyway-core` + `flyway-database-postgresql`, `org.postgresql:postgresql`, `springdoc-openapi-starter-webmvc-ui`, `micrometer-registry-prometheus`; test: `spring-boot-starter-test`, `spring-boot-testcontainers`, `testcontainers:postgresql`, `testcontainers:junit-jupiter`, `com.tngtech.archunit:archunit-junit5`, ~~`org.openapitools.openapidiff:openapi-diff-core`~~ → `io.swagger.parser.v3:swagger-parser`(구현 중 대체 — openapi-diff 2.0.1이 계약의 oneOf null 참조에서 NPE, T030 참조). Java 21 toolchain 유지 (R-09·plan Technical Context)
- [X] T002 [P] `frontend/`를 Next.js 15 App Router로 교체 — `package.json`(next 15 · react 19 · react-dom 19 · typescript 5 · tailwindcss 4 · `openapi-typescript` dev · 스크립트 `dev/build/start/gen:api`), `next.config.ts`, `tsconfig.json`, `postcss.config.mjs`, `F/app/globals.css`(Tailwind 4 `@import`), `F/app/layout.tsx`·`F/app/page.tsx` 최소 껍데기. Vite 파일(`vite.config.ts`·`index.html`·`src/main.tsx`) 삭제 (008 Clarifications 2026-08-28)
- [X] T003 [P] `backend/src/main/resources/application.yml` — datasource(`POSTGRES_*`), `spring.data.redis`, 세션은 `spring-session-data-redis` 의존성으로 자동 구성(Boot 3에서 `spring.session.store-type`은 제거됨 — 쓰지 않음) + `spring.session.redis.namespace=session` + `spring.session.timeout=7d` + `server.servlet.session.cookie.name=SESSION`, `spring.flyway.locations=classpath:db/migration`, `management.endpoints.web.base-path=/`·`exposure.include=health,prometheus`·`health.show-details=never`, `springdoc.api-docs.path=/v3/api-docs`; `application-seed.yml` — `spring.flyway.locations=classpath:db/migration,filesystem:/seed` (R-10·R-12)
- [X] T004 [P] `backend/src/main/resources/logback-spring.xml` — JSON 한 줄 로그(`ts, level, logger, requestId, userId, method, path, status, ms, msg`), MDC 키 `requestId`·`userId`. 콘솔 appender만 (R-12)
- [X] T005 [P] `docker-compose.yml` — backend-blue/green에 `./seed:/seed:ro` 마운트 + `SPRING_PROFILES_ACTIVE=core,seed` + 환경 변수(`arch/infra.md §7` DB·Redis·GOOGLE_*·SESSION_SECRET·SEED_KRW·FX_CACHE_TTL); frontend 서비스를 Next.js(`npm run build && npm run start`, 3000)로; `nginx/conf.d/default.conf`가 `/api/`·`/health`만 backend로 프록시하고 `/prometheus`·`/v3/api-docs`는 프록시하지 않음을 확인 (R-12) — **완료** — 백엔드 몫(seed 마운트·프로파일·env·nginx /api 버그 수정)에 이어 frontend 서비스를 Next.js standalone(3000)으로 전환하고 nginx `location /`도 3000으로 맞췄다(2026-09-01). SESSION_SECRET은 앱이 읽지 않아 미연결(세션은 서버 저장 — infra §7과의 차이는 008에서 정리)
- [X] T006 [P] `B/common/config/Constants.java` — `SEED_KRW = 10_000_000L`, `FX_CACHE_TTL_SECONDS = 3600`, `NICKNAME_PATTERN = "^[가-힣A-Za-z0-9]{2,12}$"`, `SESSION_TTL_DAYS = 7`, `RIVAL_MAX = 20` — 값은 `spec/plan.md §14`와 동일(헌법 추가 제약). 환경 변수 `SEED_KRW`·`FX_CACHE_TTL`은 개발용 오버라이드로만 읽음

---

## Phase 2: Foundational (Blocking Prerequisites) — Jira `S15P21E103-9` ②

**Purpose**: 스키마·엔티티·에러 출구·보안 골격·목 seed·계약 골격·프론트 셸 뼈대. **이 Phase가 dev에 머지되기 전에는 US1~US5 스토리를 집지 않는다**(런북 §7-1).

**⚠️ CRITICAL**: `-9` 완료 조건 = "`docker compose --profile core up` 후 프론트에서 목 종목 목록이 보인다" + "마이그레이션이 빈 DB에서 처음부터 돈다".

### 스키마 · 엔티티

- [X] T007 `backend/src/main/resources/db/migration/V1__baseline.sql` = `specs/001-foundation/schema.sql` 복사. `backend/build.gradle.kts`에 Gradle 태스크 `verifySchemaSync`(두 파일 SHA-256 비교, 불일치 시 실패)를 만들고 `check`에 연결 (R-09)
- [X] T008 [P] JPA 엔티티 + Spring Data 리포지토리 — `B/user/User.java`·`UserRepository`(`google_sub`·`nickname`·`created_at`만, `existsByNicknameIgnoreCase`), `B/user/Rival.java`·`RivalRepository`(복합 PK, `deleteByRivalUserId`), `B/wallet/Wallet.java`·`WalletRepository`(`kind`·`run_id`·`cash_krw`·`seeded_at`, `findByUserIdAndKind`), `B/wallet/Position.java`·`PositionRepository`(복합 PK, `findByWalletId`) — 컬럼·타입은 `data-model.md §3-1` 그대로, `ddl-auto=validate`
- [X] T009 [P] JPA 엔티티 + 리포지토리 — `B/company/Company.java`·`CompanyRepository`(`market`·`code`·`name`·`industry`·`currency`), `B/fx/FxRate.java`·`FxRateRepository`(`findTopByOrderByAsOfDesc`), `B/market/MarketCalendar.java`·`MarketCalendarRepository`(`findLatestTradingDayOnOrBefore(market, date)`), `B/wallet/Order.java`(읽기 전용 매핑 — `orders` 컬럼 전부, 쓰기는 003) — `data-model.md §3-1·3-2`

### 에러 출구 · 요청 ID · 관측 (R-06 · R-07 · R-12)

- [X] T010 [P] `B/common/error/ErrorCode.java` — `openapi.yaml` `Error.code` enum과 1:1(`UNAUTHENTICATED`·`NICKNAME_REQUIRED`·`NICKNAME_TAKEN`·`VALIDATION`·`NOT_FOUND`·`MARKET_CLOSED`·`INSUFFICIENT_CASH`·`INSUFFICIENT_QTY`·`FX_UNAVAILABLE`·`QUOTE_UNAVAILABLE`·`RIVAL_LIMIT`·`RIVAL_SELF`·`UPSTREAM_UNAVAILABLE`·`INTERNAL`) + HTTP 상태·`retryable` 기본값; `B/common/error/CustomError.java`(RuntimeException — `code`·`userMessage`·`retryable`·`details`); `B/common/error/ErrorResponse.java`(`code, message, retryable, requestId, timestamp, details?`)
- [X] T011 `BT/common/error/GlobalExceptionHandlerTest.java` — (MockMvc) CustomError → 매핑된 상태·본문, `MethodArgumentNotValidException` → 400 `VALIDATION` + `details`, `DataIntegrityViolationException`(닉네임 유니크) → 409 `NICKNAME_TAKEN`, 미상 `RuntimeException` → 500 `INTERNAL` **본문에 스택·원인 문구 없음** + ERROR 로그 1건, 모든 응답에 `requestId`가 `X-Request-Id` 헤더와 같음. **실패 상태로 먼저 커밋**
- [X] T012 `B/common/error/GlobalExceptionHandler.java`(`@RestControllerAdvice`) — T011을 통과시키는 유일한 출구. 서비스·컨트롤러에 try/catch를 두지 않는다는 규칙을 클래스 Javadoc에 명시
- [X] T013 [P] `BT/common/web/FilterExceptionBridgeTest.java` — 필터 안에서 던진 `CustomError`·`RuntimeException`이 `HandlerExceptionResolver`를 거쳐 같은 `ErrorResponse`로 나오는지. 먼저 실패
- [X] T014 `B/common/web/RequestIdFilter.java`(`X-Request-Id` 수신 또는 UUID 생성 → MDC `requestId` → 응답 헤더) + `B/common/web/FilterExceptionBridge.java`(`OncePerRequestFilter`, 예외를 `HandlerExceptionResolver.resolveException(req, res, null, ex)`로 위임). 필터 순서: RequestId → Bridge → Security
- [X] T015 [P] `B/common/observability/RequestLogFilter.java`(요청 완료 시 JSON 한 줄 — `method`·`path`·`status`·`ms`, MDC에 `userId`가 있으면 포함) + `B/common/observability/Metrics.java`(`Counter fx_cache_hit_total{result=hit|miss|last}` 등록, `http_server_requests` 태그 `uri`·`status`·`outcome`는 기본)

### 자모 분해 계약 (R-11)

- [X] T016 [P] `BT/common/text/JamoTest.java` — `contracts/jamo-decomposition.md` 테스트 벡터 11개 전부(`엔비디아`→`ㅇㅔㄴㅂㅣㄷㅣㅇㅏ` 포함). 먼저 실패
- [X] T017 `B/common/text/Jamo.java` — `decompose(String)`: U+AC00~D7A3 분해(초성 19·중성 21·종성 28, 종성 0 생략, 호환 자모), 그 외 문자 그대로. 006이 사용

### 보안 골격 (R-01 · R-02)

- [X] T018 `B/common/config/SecurityConfig.java` — OAuth2 Login(구글, Spring 표준 `/oauth2/authorization/google`), `SESSION` 쿠키·Redis 세션, **CSRF = `CookieCsrfTokenRepository.withHttpOnlyFalse()` + `XorCsrfTokenRequestAttributeHandler`(쿠키 `XSRF-TOKEN` → 프론트가 `X-XSRF-TOKEN` 헤더로 되돌림, R-13)** — 상태 변경 요청(POST/DELETE) 전부 보호, `/health`·`/v3/api-docs/**`는 제외, `permitAll` 목록 = `openapi.yaml`에서 `security: []`인 경로(`/api/auth/me`·`/api/fx/usdkrw`·`/api/quotes/**`·`/api/users/nickname-available`·`/api/companies/**`·`/api/news/**`·`/api/topics/**`·`/api/search`·`/health`·`/v3/api-docs/**`) + 나머지 `authenticated`, `AuthenticationEntryPoint` → `CustomError(UNAUTHENTICATED)` → resolver, `AccessDeniedHandler` → `CustomError(NICKNAME_REQUIRED 또는 FORBIDDEN)` → resolver
- [X] T019 [P] `B/auth/GoogleOAuth2UserService.java` — `OAuth2UserService` 커스텀: 속성에서 **`sub`만** 꺼내 `PenguinPrincipal(googleSub, userId?)`를 만든다. 이메일·이름·사진은 principal에 싣지 않음(헌법 VII). `users`에 행이 있으면 `userId` 채움, 없으면 null(= 닉네임 미확정)
- [X] T020 [P] `B/auth/AuthStatusController.java` — `GET /api/auth/me` 계약 ①: 비로그인 `{authenticated:false, nicknameConfirmed:false, user:null}`, 구글 인증만 `{true, false, null}`, 확정 `{true, true, {id, nickname}}`. 응답 스키마 `AuthStatus`

### 환율·현재가 골격 (계약 ②③ — 전체 동작은 US2)

- [X] T021 [P] `B/fx/FxGate.java` 인터페이스 `FxQuote getUsdKrwRate(@Nullable Instant at)` + `B/fx/FxQuote.java`(`rate, asOf, stale`) + `B/fx/FxUnavailableException extends CustomError(FX_UNAVAILABLE, 503, retryable)` + `B/fx/FxCacheWarmer.java`(`warmFromDb()` — `fx_rate` 최신 1행을 `fx:usdkrw`·`fx:usdkrw:last`에 SET; **`fx:` Redis 키를 쓰는 유일한 다른 진입점**, SeedRunner·007 수집기 훅이 호출) + **임시 구현** `B/fx/DbOnlyFxGate.java`(`fx_rate` 최신 1행, `stale=false`, 없으면 예외) — US2가 `RedisFxGate`로 교체. `at`은 무시(헌법 VI 시그니처만)
- [X] T022 [P] `B/quote/QuoteService.java`(Redis `price:{mkt}:{code}` → `{price, currency, asOf, delayedMinutes(US 15/KR 0), prevClose, changePct}`, 키 없으면 `CustomError(QUOTE_UNAVAILABLE, 503, retryable)`) + `B/quote/QuoteController.java` `GET /api/quotes/{companyId}` 계약 ③ (404 `NOT_FOUND` 종목 없음)

### 목 seed (R-10)

- [X] T023 [P] `seed/R__001_company.sql` — 종목 48(업종 6 × KR 4 · US 4, `spec/plan.md §14` 유니버스 후보; 코드·이름·통화) `TRUNCATE company CASCADE` 후 INSERT
- [X] T024 [P] `seed/R__002_calendar_fx.sql` — `market_calendar` KR·US 2026-01-01~2026-12-31(주말·주요 공휴일·개폐 시각, 미국 서머타임) + `fx_rate` 1행(`as_of` = 최근 영업일 11:00 KST, `rate` 1384.2000)
- [X] T025 [P] `seed/R__003_prices.sql` — `daily_price` 48종목 × 최근 90거래일(결정적 난수 — 시드 고정 함수, 거래량 급증일 종목당 2~3일 포함)
- [X] T026 [P] `seed/R__004_topics.sql` — `topic` ~30건(5개국 × 업종, 최근 3개월, 라벨 있음/없음 혼합, `cluster_id` 결정적) · `topic_company` · `topic_article`(발행국 포함) · `keyword`(`term_jamo`는 `contracts/jamo-decomposition.md` 규칙으로 미리 계산) · `keyword_alias`(`Fed`→금리, `semiconductor`→반도체, `NVDA`·`엔비디아`→종목) · `topic_keyword` · `keyword_related` · `keyword_daily` 90일 · `keyword_blacklist` 3행
- [X] T027 [P] `seed/R__005_financial.sql` — `financial_fact`·`financial_snapshot` 48종목(결손 지표 일부 NULL) · `metric_help` 7행(`caveat` 필수)
- [X] T028 [P] `seed/R__006_users.sql` — 사용자 `penguin1`(US 종목 보유 · 주문 3건)·`penguin2`·`penguin3`(펭귄2가 3을 라이벌 등록) + 지갑·포지션·주문·`ranking_snapshot`. `google_sub`는 `mock-sub-1..3`. **NF-01 테스트 픽스처와 같은 값**
- [X] T029 `B/common/config/SeedRunner.java`(`@Profile("seed")`, `ApplicationRunner`) — Flyway 적용 후 DB에서 읽어 Redis 채움: `price:{mkt}:{code}`(최근 종가 기준 현재가, `QuoteService` 경유), 환율 캐시는 **`FxCacheWarmer.warmFromDb()` 호출**(SeedRunner가 `fx:` 키를 직접 쓰지 않음 — 헌법 III·T031), `ranking:live` ZSET은 seed 사용자마다 **`AssetValuationService.valuate(walletId).totalAssetKrw`로 ZADD**(별도 계산 금지 — NF-01·R-05). 멱등

### 계약·헌법 검사 (테스트 인프라)

- [X] T030 [P] `BT/contract/OpenApiDiffTest.java` — 컨텍스트 기동 후 `/v3/api-docs`를 받아 `specs/001-foundation/contracts/openapi.yaml`과 `openapi-diff`: **구현된 경로가 계약에 없는 것은 실패**, 계약에 있지만 미구현인 경로는 경고(다른 스펙 담당) — 001 소유 경로 **명시 목록**(`GET /api/auth/me`·`POST /api/auth/logout`·`GET /api/users/nickname-available`·`POST /api/users/me/nickname`·`DELETE /api/users/me`·`GET /api/fx/usdkrw`·`GET /api/quotes/{companyId}`·`GET /api/wallet`·`GET /health`)은 스키마까지 일치 필수. `/api/users/me/orders`·`/api/users/{userId}/portfolio`는 004 소유라 목록에서 제외
- [X] T031 [P] `BT/arch/ConstitutionArchTest.java`(ArchUnit) — (III) `fx:` Redis 키 문자열·`FxRateRepository`·`fx_rate` 접근은 `..fx..` 패키지만; (VI) `EntityManager`·`JdbcTemplate`·`RedisTemplate` 직접 사용은 `..repository..`/`@Repository`·`..fx..`·`..quote..`·`SeedRunner`만; 컨트롤러는 리포지토리를 직접 주입받지 않음
- [X] T032 [P] `BT/support/PostgresRedisContainers.java` — Testcontainers 공용 베이스(`postgres:16.15`·`redis:7.4.11`, Flyway V1 + `seed/` 적용, `@DynamicPropertySource`)

### 프론트 뼈대 (R-01 · 셸 골격)

- [X] T033 [P] `frontend/package.json` 스크립트 `gen:api` = `openapi-typescript ../specs/001-foundation/contracts/openapi.yaml -o src/api/schema.d.ts` 실행 → `F/api/schema.d.ts` 커밋
- [X] T034 `F/api/client.ts` — `fetch` 래퍼: 쿠키 포함, **상태 변경 요청에 `XSRF-TOKEN` 쿠키 값을 `X-XSRF-TOKEN` 헤더로 자동 첨부**(R-13), `Error` 스키마 파싱 → `ApiError{code, message, retryable, requestId}`; `401 UNAUTHENTICATED` → 전역 이벤트 `auth:required`(US4의 LoginDialog가 구독), `403 NICKNAME_REQUIRED` → `/onboarding/nickname`으로; `retryable`이면 호출자가 `RetryCard`(T060)로 카드 단위 재시도를 그릴 수 있게 `ApiError`를 그대로 반환
- [X] T035 [P] `F/app/layout.tsx`(셸 자리 — `<Header/>`·`<main>`·`<Footer/>` 슬롯, z-index `screens.md §3`) + 라우트 껍데기 `F/app/page.tsx`(뉴스)·`F/app/stocks/page.tsx`·`F/app/stocks/[companyId]/page.tsx`·`F/app/wallet/page.tsx`·`F/app/ranking/page.tsx`·`F/app/onboarding/nickname/page.tsx` — 각 페이지는 제목만. `stocks/page.tsx`는 `GET /api/companies`를 호출해 **목 종목 목록**을 표로 보임(`-9` 완료 조건; 002가 스크리너로 교체)
- [X] T036 [P] `B/company/CompanyController.java` `GET /api/companies` **최소 구현**(정렬·필터 없이 48종목 + 현재가·등락률, `openapi.yaml` `CompanyCard` 스키마 준수) — 002가 FR-001~007로 확장. T035 목록의 데이터 원천
- [X] T037 `-9` 완료 조건 검증 — 빈 볼륨에서 `docker compose --profile core up` → `/health` `UP` → Flyway V1 + `seed/` 적용 로그 → `http://localhost/stocks`에 목 종목 48개 → `./gradlew check`(verifySchemaSync·T011·T013·T016·T030·T031 녹색). 결과를 `specs/001-foundation/quickstart.md §0`에 맞춰 확인하고 Jira `-9` 코멘트 — **2026-09-01 통과**: 빈 볼륨에서 Flyway `Successfully applied 7 migrations, now at version v1` · seed 48 price keys · `/api/companies` count=48 · 프론트 라우트 6개 200 · 컨테이너 전부 healthy · `./gradlew check` BUILD SUCCESSFUL(4m18s). 부수 수정 2건 — frontend healthcheck를 127.0.0.1로(컨테이너 localhost가 IPv6로 풀려 실패), 패키지 매니저 pnpm 전환 + Node 22 LTS

**Checkpoint**: Foundation ready — `-9` MR → dev. 이후 US1~US5 스토리 이슈 Ready.

---

## Phase 3: User Story 1 - 첫 로그인과 지갑 지급 (Priority: P1) 🎯 MVP — Jira `S15P21E103-17`

**Goal**: 구글 로그인 → 닉네임 확정(실시간 중복 검사) → 계정 + live 지갑 ₩10,000,000 한 트랜잭션 → 헤더에 자산·현금. 재로그인 시 재지급 없음. PII 0건.

**Independent Test**: quickstart §1 US1 1~6. 자동: `SeedGrantIT`·`NicknameServiceTest`.

### Tests for User Story 1 (돈 경로 — 먼저 작성, 실패 확인)

- [X] T038 [P] [US1] `BT/user/SeedGrantIT.java` — 닉네임 확정 시 `users` 1행 + `wallet(kind='live', cash_krw=10_000_000, run_id NULL)` 1행이 **같은 트랜잭션**(지갑 INSERT 실패 시 users도 롤백); 같은 `google_sub` 재확정 시도 → 409 `NICKNAME_TAKEN`; 대소문자만 다른 닉네임 → 409; 확정 후 `GET /api/auth/me` = `{true, true, {id, nickname}}`
- [X] T039 [P] [US1] `BT/user/NicknameServiceTest.java` — 형식 검사(`a`·13자·공백·`!` 거절, `한글abc12` 통과), `available` 판정 대소문자 무시, `reason` 값(`FORMAT`·`TAKEN`)

### Implementation for User Story 1

- [X] T040 [US1] `B/user/NicknameService.java` — `check(nickname) → {available, reason}`(정규식 `Constants.NICKNAME_PATTERN` → `existsByNicknameIgnoreCase`) (R-08)
- [X] T041 [US1] `B/user/RegistrationService.java` — `@Transactional confirmNickname(googleSub, nickname)`: `users` INSERT → `wallet` INSERT(`Constants.SEED_KRW`) → principal 갱신(`userId` 채움). 유니크 위반은 잡지 않고 던짐(전역 핸들러가 `NICKNAME_TAKEN`) (R-06·R-08, FR-003·004·024·025)
- [X] T042 [US1] `B/user/UserController.java` — `GET /api/users/nickname-available?nickname=`(`security: []`, 200 `{available, reason?}`) · `POST /api/users/me/nickname`(구글 인증 세션 필요, 201 `AuthStatus`, 400 `VALIDATION`) — `openapi.yaml` `/api/users/**`
- [X] T043 [US1] `B/common/config/SecurityConfig.java` 보강 — 닉네임 미확정 principal(`userId == null`)이 `permitAll`·`/api/users/me/nickname`·`/api/auth/**` 밖의 경로에 접근하면 `AccessDeniedHandler` → 403 `NICKNAME_REQUIRED` (FR-003 "확정 전 진입 불가")
- [X] T044 [US1] `B/wallet/WalletController.java` `GET /api/wallet` — `AssetValuationService.valuate(walletId)` 결과(`totalAssetKrw, cashKrw, stockKrw, pnlKrw, pnlPct, priceEffectKrw, fxEffectKrw, cashRatioPct, fx, asOf, positions[]`). 이 Phase에서는 `B/wallet/AssetValuationService.java`를 **현금 + Σ(수량 × 현재가 × FxGate 환율)** 골격으로 만들고(환율 1회 조회, 합산 후 1회 반올림), 손익 분해·NF-01 확정은 US2 (FR-011·026)
- [X] T045 [P] [US1] `F/app/onboarding/nickname/page.tsx` — 입력 300ms 디바운스 → `GET /api/users/nickname-available`, 형식/`사용 중` 안내, 응답 전·불가 시 제출 비활성, 제출 → `POST /api/users/me/nickname` → 성공 시 `returnTo` 또는 `/`; 409면 재입력 안내 (FR-004, US1-2)
- [x] T046 [P] [US1] `F/components/shell/Header.tsx` 1차 — `GET /api/auth/me` + `GET /api/wallet`로 총 평가자산·현금(원화) 표시, 비로그인은 `로그인` 버튼(US3에서 탭·랭킹·색 완성) · `F/lib/money.ts`(`₩10,000,000` 포맷)
  - 2026-09-01 — US3 T059가 헤더를 통째로 완성하면서 함께 끝났다. 별도 작업 없음.
- [X] T047 [US1] `B/auth/OAuth2SuccessHandler.java` — 로그인 성공 시 `users` 조회: 없으면 `/onboarding/nickname?returnTo=`, 있으면 `returnTo`(기본 `/`). `returnTo`는 같은 오리진 상대 경로만 허용 (FR-003; US4가 `returnTo` 보존 완성)
- [X] T048 [US1] `BT/user/PiiLeakTest.java` — `/api/auth/me`·`/api/wallet`·`/api/users/**` 응답 JSON에 `email`·`name`·`picture`·`given_name` 키 0건, 로그 라인에 닉네임·이메일 0건 (SC-005, US1-5)

**Checkpoint**: quickstart US1 1~6 통과. `SeedGrantIT`·`NicknameServiceTest`·`PiiLeakTest` 녹색.

---

## Phase 4: User Story 2 - 어디서나 같은 환율 (Priority: P1) — Jira `S15P21E103-18`

**Goal**: 환율 게이트 하나(Redis 1h → last → DB), stale은 직전 영업일 고시 기준, 성공값 없음만 미국 매매 차단. 지갑·랭킹·헤더 총 평가자산 원 단위 일치(NF-01, 머지 게이트).

**Independent Test**: quickstart §1 US2 1~6. 자동: `FxGateTest`·`Nf01FxConsistencyIT`·`AssetValuationTest`.

### Tests for User Story 2 (돈 경로 — 먼저 작성, 실패 확인)

- [X] T049 [P] [US2] `BT/fx/FxGateTest.java` — Redis hit → 그대로(`fx_cache_hit_total{hit}` +1); miss → `fx_rate` 최신 → `fx:usdkrw` EX 3600 + `fx:usdkrw:last` SET; DB 비어 있고 `last` 있음 → `stale=true`; 전부 없음 → `FxUnavailableException`(503 `FX_UNAVAILABLE`, retryable); **주말**(`market_calendar` 비거래일)에 금요일 11:00 `as_of` → `stale=false`; 거래일 11:00 이후 `as_of`가 어제 → `stale=true`; `at` 인자는 무시 (FR-017~020, R-03·R-04)
- [X] T050 [P] [US2] `BT/fx/Nf01FxConsistencyIT.java` — seed `penguin1`(US 포지션) 기준 환율 고정 → `AssetValuationService.valuate` 결과 `totalAssetKrw` == `ranking:live` 점수(seed/004 재계산 함수 동일 호출) **원 단위 동일**; 환율을 바꿔도 두 값이 함께 움직임; 국내 종목만 보유한 `penguin2`는 환율 무관. **이 테스트 실패 = 머지 차단**(008 FR-016) (FR-023, SC-002)
- [X] T051 [P] [US2] `BT/wallet/AssetValuationTest.java` — 현금 + Σ(수량 × 현재가 × 환율), 국내 환율 1, **합산 후 1회 반올림**(포지션별 반올림 아님), 손익 = 주가 효과 + 환율 효과 항등식(003 FR-013 정의 재사용), `cashRatioPct`, 현재가 조회 실패 시 `QUOTE_UNAVAILABLE` 전파 (FR-026)

### Implementation for User Story 2

- [X] T052 [US2] `B/fx/RedisFxGate.java` — T049를 통과시키는 구현(`FxGate` 주 구현으로 교체, `DbOnlyFxGate` 삭제): `StringRedisTemplate` `fx:usdkrw`/`fx:usdkrw:last`, `FxRateRepository`, `MarketCalendarRepository`로 기대 고시 시각 계산, `Metrics.fxCacheHit(result)` (R-03·R-04)
- [X] T053 [US2] `B/fx/FxController.java` `GET /api/fx/usdkrw` 계약 ② — `FxRate{rate, asOf, stale}`, 503 `FX_UNAVAILABLE` (FR-028 ②)
- [X] T054 [US2] `B/wallet/AssetValuationService.java` 완성 — T051 통과: 손익 분해(`priceEffectKrw`·`fxEffectKrw`), `pnlPct`, `cashRatioPct`, `fx` 스냅샷 1회. `public` API로 노출해 004(랭킹 점수)·007(FR-023 재계산)이 **같은 함수**를 호출 (FR-026, R-05)
- [X] T055 [P] [US2] `F/components/shell/FxRateLabel.tsx`(`오늘의 기준환율 ₩1,3xx.xx · 고시 HH:MM`) + `F/components/shell/StaleFxBadge.tsx`(`⚠ 환율 정보가 지연되고 있습니다`. `stale`이면 라벨 옆과 환산된 금액 옆) + `F/lib/fx.ts`(`GET /api/fx/usdkrw` 1분 폴링) — 미국 종목 화면·랭킹 화면에 배치(002·004가 그 화면에 삽입) (FR-015·FR-019, US2-2·3)
  - 2026-09-01 — 파일 3개(`lib/fx.ts`·`StaleFxBadge.tsx`·`FxRateLabel.tsx`)는 US3 T059가 먼저 만들었다.
    **남은 것은 002·004 화면에 배치하는 것뿐**이다.
  - 2026-09-04 — 좌측 레일에 있던 `compact` 배지를 내렸다(오너 결정). 지연 고지는 환산된 금액이
    실제로 놓인 다섯 자리에서만 한다: 뉴스 지갑 요약 카드 · 지갑 화면 카드 · `FxRateLabel` ·
    거래 확인 다이얼로그 · 거래 결과 다이얼로그. 레일에서는 어느 금액에 붙는 경고인지 알 수 없는
    채로 모든 화면에 상시로 남아 있었다. `compact` variant는 소비자가 사라져 함께 삭제했다.
    **FR-019의 고지 요구 자체는 그대로 유지된다.**
- [X] T056 [P] [US2] `F/components/shell/FxUnavailable.tsx` — 503 `FX_UNAVAILABLE`이면 미국 종목 원화 금액 자리에 `환율 정보 없음`, 미국 매매 버튼 비활성 신호(`useFx().unavailable`), 국내는 영향 없음 (clarify Q4, Edge Case)
- [X] T057 [US2] `BT/fx/FxGateCacheConsistencyIT.java` — 환율 갱신 후 1시간 안에 `/api/wallet`·`/api/fx/usdkrw`·`/api/ranking`(004 미구현이면 `AssetValuationService` 직접)이 같은 `rate`·`asOf` (FR-018, US2-5)

**Checkpoint**: quickstart US2 1~6 통과. NF-01 녹색 = 머지 가능.

---

## Phase 5: User Story 3 - 전역 셸 (Priority: P2) — Jira `S15P21E103-19`

**Goal**: 모든 화면 위 헤더(`뉴스 / 주식` 탭 · 총 평가자산 원화 · 🏆 랭킹 · 비로그인 `로그인`) + 면책 푸터 + 미국 종목 `15분 지연` 배지 + 랭킹 면책 문구. 002~006 화면이 이 셸 안에 들어간다.

**Independent Test**: quickstart §1 US3 1~6. 컴포넌트 테스트 `Header.test.tsx`.

### Tests for User Story 3

- [x] T058 [P] [US3] `frontend/src/components/shell/__tests__/Header.test.tsx` — 로그인 상태: 탭 2개·자산(원화, `pnlKrw` 부호에 따라 emerald/pink 클래스)·🏆 버튼·자산 클릭 시 `/wallet` 이동; 비로그인: `로그인` 버튼; 모드 토글 요소 없음 (FR-010·011·012)

### Implementation for User Story 3

- [x] T059 [US3] `F/components/shell/Header.tsx` 완성 — `screens.md §3` 토큰(플로팅 glass, `font-mono`, 활성 탭 `neon-blue`), 탭 라우팅(`/` 뉴스 · `/stocks` 주식), 자산 `▾` 클릭 → `/wallet`, 🏆 → `/ranking`, 비로그인 `로그인` → `/oauth2/authorization/google?returnTo=<현재 경로>`, stale이면 자산 옆 `⚠`(T055 재사용)
- [x] T060 [P] [US3] `F/components/shell/Footer.tsx` — 면책 문구 고정 "※ 본 서비스는 투자 조언이 아닌 데이터 기반 뉴스·재무 학습 및 모의 투자 훈련 목적입니다. 실제 투자와는 무관합니다." (FR-013) + `F/components/shell/RankingDisclaimer.tsx` "모의 투자 성적이며 실제 수익과 무관합니다"(004가 랭킹 화면에 삽입, FR-014) + **`F/components/shell/RetryCard.tsx`** — `ApiError.retryable`인 카드 자리에 `일시적으로 불러올 수 없습니다 · 다시 시도`(문구 고정, `onRetry` 콜백, 화면 나머지는 정상). 002~006이 공유 조회 실패 시 이 컴포넌트만 쓴다(FR-029)
- [x] T061 [P] [US3] `F/components/shell/DelayedBadge.tsx` — `quote.delayedMinutes > 0`이면 `15분 지연` 배지(현재가 근처, 002가 삽입). 국내는 렌더 안 함 (FR-016)
- [x] T062 [US3] `F/app/layout.tsx` 완성 — Header·Footer 고정(z-30), `<main>` z-20, 지구본 배경 슬롯(005), 다이얼로그 포털(z-40) — `screens.md §3` z-index 표
- [x] T063 [US3] `F/lib/perf.ts` + 수동 확인 — 화면 진입 → 헤더 자산·기준환율 표시 p95 1초(`/api/wallet`·`/api/fx/usdkrw` 호출, 쿼리 캐시) — quickstart US3-6 (SC-009)

**Checkpoint**: quickstart US3 1~6 통과. 002~006이 `layout.tsx` 안에서 개발 가능.

> 2026-09-01 — Phase 5(T058~T063) 완료. `pnpm test` 10 pass · `pnpm lint` 0 error · `pnpm build` 통과.
> T059가 `stale` 배지를 쓰려면 T055의 파일이 먼저 있어야 해서 `F/lib/fx.ts`·`StaleFxBadge.tsx`·`FxRateLabel.tsx`를
> 여기서 만들었다. **T055에 남은 것은 002·004 화면 배치뿐**이고, T056 `FxUnavailable.tsx`는 손대지 않았다.
> ~~`GET /api/fx/usdkrw`는 아직 404다~~ → **dev 머지로 T053 완료**(2026-09-01). 헤더의 stale 배지가 실제 값으로 동작한다.
> 2026-09-01 — 서버 상태 라이브러리를 **SWR → TanStack Query**로 이관(오너 결정). 위 "SWR" 표기는
> 라이브러리 이름이 아니라 stale-while-revalidate 패턴을 뜻했으므로 문구만 바꿨다. 규칙은 `frontend/AGENTS.md §4`.
> 헤더는 `auth/me` → `wallet` 워터폴이다(비로그인 401 가드 때문). 병렬인 것은 환율뿐.
> T063 브라우저 p95 실측은 사람이 해야 한다: `?perf=1`을 붙이면 콘솔에 `[perf] shell:ready NNNms`가 찍힌다.

---

## Phase 6: User Story 4 - 로그인 없이 체험, 필요할 때 로그인 유도 (Priority: P2) — Jira `S15P21E103-20`

**Goal**: 비로그인 뉴스·주식 열람. 매매·지갑·랭킹·포트폴리오·라이벌 시도 → 로그인 유도 다이얼로그(배경 유지) → 로그인 후 원래 위치 복귀.

**Independent Test**: quickstart §1 US4 1~4. 자동: `SecurityConfigIT`.

### Tests for User Story 4

- [X] T064 [P] [US4] `BT/auth/SecurityConfigIT.java` — 익명 `GET /api/companies`·`/api/auth/me`·`/api/fx/usdkrw`·`/api/quotes/1` 200; 익명 `GET /api/wallet`·`POST /api/orders`·`GET /api/ranking` 401 `UNAUTHENTICATED` **Error 형식**(requestId 포함); 구글 인증만(닉네임 미확정) `GET /api/wallet` 403 `NICKNAME_REQUIRED`; `returnTo=/stocks/3` 로그인 후 302 `/stocks/3`, `returnTo=https://evil` 무시 → `/` (FR-006·007, US4-1·2·3)

### Implementation for User Story 4

- [X] T065 [US4] `B/auth/OAuth2SuccessHandler.java` 완성 — `returnTo` 검증(상대 경로·같은 오리진만) + 세션에 보존(닉네임 화면 경유 후에도 복귀) (FR-007, US4-3)
- [X] T066 [P] [US4] `F/components/shell/LoginDialog.tsx` — `auth:required` 이벤트(T034) 또는 보호 라우트 진입 시 열림, 배경 화면 유지(z-40 포털), `구글로 로그인` → `/oauth2/authorization/google?returnTo=<현재 경로>`; 닫기 가능 (FR-007, US4-2)
- [X] T067 [P] [US4] `F/components/shell/RequireAuth.tsx` — `/wallet`·`/ranking`·포트폴리오 등 보호 라우트 래퍼: `GET /api/auth/me`가 비로그인이면 **뉴스 페이지를 배경으로** `LoginDialog` (Edge Case "URL 직접 진입"); `nicknameConfirmed=false`면 `/onboarding/nickname` (FR-003)
- [X] T068 [US4] `F/app/page.tsx`·`F/app/stocks/page.tsx` 비로그인 접근 확인 + 매수 버튼(003 패널 자리) 클릭 시 `auth:required` 발생하는 훅 `F/lib/useRequireLogin.ts` (002·003·004가 매매·라이벌 버튼에 사용) (US4-2)

**Checkpoint**: quickstart US4 1~4 통과. SC-007.

---

## Phase 7: User Story 5 - 로그아웃과 탈퇴 (Priority: P3) — Jira `S15P21E103-21`

**Goal**: 로그아웃은 현재 세션만. 탈퇴는 확인 단계 후 계정·지갑·포지션·주문·랭킹 스냅샷·ZSET 엔트리·나를 등록한 라이벌·세션 전부 정리.

**Independent Test**: quickstart §1 US5 1~4. 자동: `WithdrawCascadeIT`·`LogoutIT`.

### Tests for User Story 5 (돈 경로 — 지갑·주문 삭제, 먼저 작성)

- [x] T069 [P] [US5] `BT/user/WithdrawCascadeIT.java` — seed `penguin3` 탈퇴 → `users`·`wallet`·`position`·`orders`·`ranking_snapshot` 0행(CASCADE), `ranking:live`에서 ZREM, `rival(rival_user_id=3)` 0행 → `penguin2` 라이벌 수 1 감소, `penguin3`의 Redis 세션 전부 삭제(다른 기기 포함), 이후 `GET /api/auth/me` 비로그인; 같은 `mock-sub-3`로 재가입 시 새 `users.id` + 시드 재지급 (FR-009, SC-006, clarify Q2)
- [x] T070 [P] [US5] `BT/auth/LogoutIT.java` — 세션 A·B 생성 후 A `POST /api/auth/logout` 204 → A 401, **B 200 유지** (FR-008, Edge Case)

### Implementation for User Story 5

- [x] T071 [US5] `B/user/WithdrawalService.java` — `@Transactional withdraw(userId)`: `RivalRepository.deleteByRivalUserId` → `UserRepository.deleteById`(CASCADE가 지갑·포지션·주문·스냅샷·내가 등록한 라이벌 삭제) → flush로 DB 삭제를 확정한 뒤 **커밋 전에** `FindByIndexNameSessionRepository.findByPrincipalName`으로 세션 전부 삭제 + `ranking:live` ZREM (R-02, FR-009).
  커밋 후로 미루지 말 것 — 그때 Redis가 죽으면 계정은 사라졌는데 다른 기기는 로그인 상태로 남는다(SC-006 위반, 되돌릴 방법이 없다).
  커밋 전이면 실패가 롤백으로 이어져 "세션이 끊긴 멀쩡한 계정"만 남는다(다시 로그인하면 된다). `WithdrawCascadeIT`가 이 순서를 지킨다
- [x] T072 [US5] `B/auth/AuthController.java` — `POST /api/auth/logout`(현재 세션 무효화, 204) · `B/user/UserController.java`에 `DELETE /api/users/me`(204) 추가 (FR-008·009)
- [X] T073 [P] [US5] `F/components/shell/AccountMenu.tsx`(헤더 `⋮` — 로그아웃 · 탈퇴) + `F/components/shell/WithdrawDialog.tsx`("되돌릴 수 없습니다" 확인 단계 → `DELETE /api/users/me` → `/`로) (US5-1·3)
- [X] T074 [US5] `F/lib/auth.ts` — 로그아웃 후 계정 자리가 `로그인`으로 바뀌는 흐름, 탭 간 상태 동기(`storage` 이벤트)
  - 2026-09-04 — 이 줄은 원래 **"`auth/me` 재조회로 헤더가 바뀌는 흐름"**이었는데 두 군데가 사실과
    달랐다. 첫째, 헤더는 2026-09-03 셸 개편으로 없어졌고 그 자리는 좌측 레일과 하단 탭 바다.
    둘째, **재조회로 하지 않는다.** 재조회를 걸려면 인증 쿼리가 캐시에 있어야 하는데
    `queryClient.clear()`가 그것까지 지워서, 화면에 붙어 있던 관찰자가 고아가 된 채 옛 데이터를
    들고 있었다. 로그아웃해도 아바타가 사라지지 않은 원인이 이것이다(`S15P21E103-147`).
    **서버가 로그아웃을 확인해 주었으므로 답을 이미 안다** — 다시 묻지 않고 인증 쿼리에 그 답을
    제자리에서 넣는다. 왕복이 늘지 않고, 지갑을 다시 불러 401 → 로그인 다이얼로그가 뜨는 일도
    없다(FR-007). **탭 간 동기는 다르다** — 그 탭은 로그아웃인지 로그인인지 모르므로 답을 넣을 수
    없고, 세션에 딸린 것을 지운 뒤 인증만 무효화해 서버에 다시 묻는다.

**Checkpoint**: quickstart US5 1~4 통과. SC-006.

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: 스토리 전부 끝난 뒤 정합·성능·문서.

- [X] T075 [P] `README.md` — `seed` 프로파일, `gen:api`, Testcontainers(Docker 필요), NF-01 실행법, `/prometheus`는 내부 전용 갱신
- [x] T076 [P] `BT/arch/ConstitutionArchTest.java` 보강 — SC-004: `BigDecimal`/`long` 곱셈에 환율 리터럴·`fx_rate` 조회가 `..fx..`·`AssetValuationService` 밖에 없음(정적 스캔 규칙 추가)
  — 구현 시 두 갈래로 나눴다. **ArchUnit**(`krwConversionHappensOnlyInKnownPlaces`)은 `FxQuote.rate()`를 읽는 패키지를 `fx`·`wallet`·`order`·`company` 넷으로 고정한다.
  태스크 원문의 "`..fx..`·`AssetValuationService`"는 002·003이 오기 전에 쓴 것이라 실제 환산 지점과 다르다 — 넷 다 게이트를 거치므로 SC-004 위반이 아니고, 목록이 **세는** 것이 검사의 목적이다.
  **소스 스캔**(`BT/arch/FxSourceScanTest.java`)이 나머지를 맡는다: 환율 리터럴·`fx:` 캐시 키·`FROM fx_rate` 생 SQL. 셋 다 리터럴이라 컴파일 후 클래스 참조가 없어 ArchUnit의 사정권 밖이다(특히 `FxCacheWarmer.KEY_*`는 `static final String`이라 자바가 인라인한다)
- [X] T077 [P] `frontend/` 접근성·반응형 — `screens.md §8` 모바일(헤더 축약, 푸터 2줄), 키보드로 LoginDialog 닫기
- [ ] T078 `specs/001-foundation/quickstart.md` 전체 실행 — §1 US1~US5 · §2 6항목 · §3 전 테스트, 결과를 Jira `-17`~`-21`·`-9` 코멘트에 기록
- [X] T079 `docs`: `arch/api.md`·`arch/data-model.md`와 구현 어긋남 0건 확인(OpenApiDiffTest 결과), 어긋나면 **계약 먼저** docs MR

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 Setup**: 즉시. T001~T006 전부 병렬 가능(파일 겹침 없음)
- **Phase 2 Foundational**: Phase 1 후. **모든 스토리를 막는다.** 내부 순서 — T007(스키마) → T008·T009(엔티티) → 나머지 병렬. T011·T013·T016·T030·T031은 테스트 먼저(구현 T012·T014·T017 뒤에 녹색). T037은 마지막
- **Phase 3~7 (US1~US5)**: Phase 2 dev 머지 후. **권장 순서 US1 → US2 → US3 → US4 → US5**(오너 지시). 병렬 가능하지만 아래 공유 파일 주의
- **Phase 8 Polish**: 스토리 전부 후

### User Story Dependencies

- **US1**: Phase 2만. `AssetValuationService` 골격(T044)을 만들고 US2가 완성
- **US2**: Phase 2만. T052가 `DbOnlyFxGate`(T021)를 교체 — US1이 먼저 끝나 있으면 `/api/wallet`이 즉시 정확해짐. **NF-01(T050)은 머지 게이트**
- **US3**: US1의 `Header.tsx` 1차(T046)·US2의 `FxRateLabel`(T055)을 완성·배치. 두 스토리 뒤가 자연스럽지만 컴포넌트 단위로 독립 테스트 가능
- **US4**: Phase 2 `SecurityConfig`(T018)·`client.ts`(T034) 위. US1의 `OAuth2SuccessHandler`(T047)를 완성(T065)
- **US5**: US1(계정이 있어야 탈퇴)·seed 사용자. 나머지 독립

### 공유 파일 (같은 파일을 두 스토리가 수정 — 순서 지킬 것)

| 파일 | 만드는 태스크 | 완성하는 태스크 |
| --- | --- | --- |
| `B/common/config/SecurityConfig.java` | T018 (Phase 2) | T043 (US1) |
| `B/auth/OAuth2SuccessHandler.java` | T047 (US1) | T065 (US4) |
| `B/wallet/AssetValuationService.java` | T044 (US1) | T054 (US2) |
| `B/user/UserController.java` | T042 (US1) | T072 (US5) |
| `F/components/shell/Header.tsx` | T046 (US1) | T059 (US3) |
| `F/app/layout.tsx` | T035 (Phase 2) | T062 (US3) |
| `B/fx/FxGate` 구현 | T021 `DbOnlyFxGate` (Phase 2) | T052 `RedisFxGate` (US2, 교체) |

### Within Each User Story

- 테스트 태스크(돈 경로) → 실패 확인 → 구현 → 녹색
- 엔티티/리포지토리(Phase 2) → 서비스 → 컨트롤러 → 프론트
- 스토리 완료 = quickstart 해당 절 통과 + Jira 스토리 이슈 코멘트

### Parallel Opportunities

- Phase 1: T001~T006 6개 동시
- Phase 2: T008·T009·T010·T013·T015·T016·T019·T020·T021·T022·T023~T028·T030·T031·T032·T033·T035·T036 — 파일이 다 다름. 사람 2명이면 백엔드(T008~T022, T029~T032) / 프론트+seed(T023~T028, T033~T036)로 나눔
- US2: T049·T050·T051 세 테스트 동시 작성 → T052·T054 순차
- US3·US4·US5 프론트 컴포넌트(T060·T061·T066·T067·T073)는 서로 독립

---

## Parallel Example: Phase 2 (사람 2명)

```bash
# 개발자 A — 백엔드 골격
Task: "T008 users·rival·wallet·position 엔티티+리포지토리"
Task: "T010 ErrorCode·CustomError·ErrorResponse"
Task: "T011 GlobalExceptionHandlerTest (실패 상태 커밋)"
Task: "T018 SecurityConfig"
Task: "T021 FxGate 인터페이스 + DbOnlyFxGate"

# 개발자 B — seed + 프론트 뼈대
Task: "T023~T028 seed/R__001~006.sql"
Task: "T033 gen:api → schema.d.ts"
Task: "T035 layout.tsx + 라우트 껍데기 + /stocks 목 목록"
```

## Parallel Example: User Story 2

```bash
# 테스트 3개를 먼저, 동시에 (전부 실패해야 정상)
Task: "T049 FxGateTest — hit/miss/last/unavailable/주말 stale=false"
Task: "T050 Nf01FxConsistencyIT — 지갑 == 랭킹 원 단위"
Task: "T051 AssetValuationTest — 합산 후 1회 반올림·손익 항등식"

# 그다음 구현
Task: "T052 RedisFxGate" → Task: "T053 FxController" → Task: "T054 AssetValuationService 완성"
```

---

## Implementation Strategy

### MVP First (Phase 1 + 2 + US1)

1. Phase 1·2 = `-9` 골격 MR → dev (팀 전체의 병행 개발 언블록 — 002~006이 목 데이터·셸 위에서 시작)
2. US1 → 구글 로그인 → 닉네임 → ₩10,000,000 표시. **여기까지가 데모 가능한 첫 조각**
3. quickstart US1로 검증

### Incremental Delivery

1. US2 — 환율 게이트 완성 + NF-01 녹색 → 003(주문)·004(랭킹)가 `FxGate`·`AssetValuationService`를 호출할 수 있는 상태
2. US3 — 셸 완성 → 002~006 화면이 최종 레이아웃 안에 들어감
3. US4 — 비로그인 체험 + 로그인 유도 → 데모 진입 경로 완성
4. US5 — 로그아웃·탈퇴 → 헌법 VII 마무리
5. Phase 8 — quickstart 전체 실행, 문서 정합

### Parallel Team Strategy

001 오너 1명(최성우) 기준: Phase 2를 먼저 혼자 끝내고 dev 머지 → US1·US2를 순차(둘 다 돈 경로) → US3·US4·US5는 프론트 비중이 커서 프론트 담당과 나눌 수 있음(Header·LoginDialog·WithdrawDialog는 백엔드 없이 prism 목 서버로 개발 가능).

---

## 진행 상태 — US4 로그인 유도 (2026-09-02)

**T066·T067·T068 완료** (S15P21E103-20 AU-06). 004 랭킹·포트폴리오를 만들다 발견한 공백을
메운 것이다 — 004 오너가 001 파일을 건드렸으므로 001 오너 리뷰가 필요하다.

### 왜 지금 했나

`auth:required`를 **쏘는 곳이 셋인데 듣는 곳이 없었다.** 003 `OrderPanel`(매수·매도),
004 `/ranking`, 004 `/portfolio/[userId]`가 각각 그 이벤트를 쏘고 `LoginDialog`가 구독한다는
주석까지 달아 뒀는데 그 컴포넌트가 없었다. 결과적으로 비로그인 사용자가 매수를 눌러도
화면에 아무 일도 일어나지 않았다 — FR-007이 요구하는 "필요할 때 로그인 유도"의 그 순간이
전부 조용히 사라지고 있었다. `/wallet`은 가드가 아예 없어 401만 받고 빈 카드가 남았다.

### 한 것

- `components/shell/LoginDialog.tsx` — 전역에 하나. `auth:required`의 **유일한 구독자**다.
  `returnTo`는 이벤트가 실어 보낸 경로, 없으면 지금 화면. 닫을 수 있다(AU-06 "로그인 없이 체험").
- `components/shell/RequireAuth.tsx` — 보호 라우트 래퍼. 비로그인이면 뉴스 화면으로 보내고
  가려던 경로를 실어 다이얼로그를 띄운다. 닉네임 미확정은 다이얼로그가 아니라
  `/onboarding/nickname` 이동이다(FR-003).
- `lib/useRequireLogin.ts` — 진입은 자유롭고 **동작만** 막는 훅. 002·003·004의 매매·라이벌
  버튼이 쓴다. 판정은 `nicknameConfirmed` 하나로 고정했다.
- ★ `features/trade/DialogShell.tsx` → `components/shell/DialogShell.tsx` 이동.
  전역 셸이 기능 폴더를 import 하는 방향이 거꾸로였고, AGENTS.md §10이 정한 "전역 공유물"의
  자리가 맞다. import 3줄 변경(003 소유).
- ★ 004 `/ranking`·`/portfolio`의 손으로 짠 가드를 `RequireAuth`로 교체(그 파일들이 달아 둔
  "머지되면 교체한다" 주석대로) · `/wallet`에 가드 추가 · 003 `OrderPanel`의 즉석
  이벤트 발행을 훅으로 교체.

### 판단

- **비로그인이면 뉴스로 보낸다.** 보호 라우트에 빈 화면을 두고 다이얼로그만 올리면 닫았을 때
  막다른 길이 된다. 뉴스는 로그인 없이 볼 수 있는 화면이라(005 US4) 닫아도 할 일이 남는다.
- **판정을 `nicknameConfirmed`로 통일했다.** `authenticated`만 보면 구글 인증만 마친 사람이
  통과하고, 보호 API가 403 `NICKNAME_REQUIRED`를 내므로 결국 실패한다.
- **`useSearchParams`는 Suspense 경계 안에 뒀다.** `layout.tsx`에서 마운트되는 컴포넌트라
  경계가 없으면 앱 전체가 클라이언트 렌더로 내려간다(AGENTS.md §8).
- **T055는 이미 되어 있었다.** `FxRateLabel`·`StaleFxBadge`가 존재하고 004 랭킹 헤더가
  쓰고 있다 — 체크박스만 밀려 있었으므로 표시를 맞췄다. `FxUnavailable`(T056)은 실제로 없다.

### 검증

```
frontend: pnpm lint   →  0 issues
          pnpm test   →  28 files, 288 tests passed (신규 14: LoginDialog 7 · RequireAuth 4 · useRequireLogin 3)
          pnpm build  →  9/9
```

004 페이지 테스트 2건이 손으로 짠 가드를 단언하고 있어 새 동작(호출 0 + 뉴스 이동)으로 고쳤다.

### 남은 것 (001 US4·US5)

T045(닉네임 화면) · T056(`FxUnavailable`) · T073·T074(로그아웃·탈퇴 UI) ·
T075·T077·T078·T079(문서·접근성·quickstart).

---

## 진행 상태 — US1 닉네임 · US5 로그아웃·탈퇴 (2026-09-02)

**T045·T073·T074 완료.** US4(T066~T068)에 이어 붙인 것으로, 004 오너가 001 파일을
건드렸으므로 001 오너 리뷰가 필요하다.

### T045 — 닉네임 설정 화면이 막다른 길이었다

US4에서 만든 `RequireAuth`가 닉네임 미확정 사용자를 `/onboarding/nickname`으로 보내는데
**그 목적지가 4줄 스텁**이었다. 구글 인증은 끝났는데 계정을 만들 방법이 없어, 어떤 보호
화면에도 못 들어가는 상태에 갇혔다 — 내가 만든 리다이렉트가 만든 함정이라 먼저 메웠다.

- `lib/nickname.ts` — 300ms 디바운스 + 중복 검사(`useNicknameCheck`), 확정 mutation,
  `safeReturnTo`.
- `app/onboarding/nickname/page.tsx` — 입력·안내·제출.

**판단**

- **형식은 로컬에서 먼저 끊는다.** 계약이 형식 위반도 200 + `reason: FORMAT`으로 주기로 한 것은
  "입력 중 매 글자가 400이 되지 않게" 하려는 것이고, 그 목적은 아예 부르지 않으면 더 잘
  달성된다. 최종 판정이 서버라는 사실은 그대로다(제출 시 `POST`가 다시 검사).
- **"아직 모르는 상태"를 사용 가능과 구분했다.** 디바운스가 따라오지 못한 동안이나 응답
  전에는 `checking`이다. 이 구분이 없으면 마지막 글자를 지운 직후 예전 판정이 남아 형식이
  깨진 값으로 제출이 열린다 — 테스트로 굳혔다.
- **검사 API가 죽어도 가입은 막지 않는다.** `error` 상태에서는 제출을 열어 둔다. 서버가
  최종 판정이니 눌러 볼 수 있어야 한다 — 안내 API 장애가 가입 자체를 막는 것이 더 나쁘다.
- **`?returnTo=`를 그대로 믿지 않는다.** URL에서 오는 값이라 `//evil.example`을 넣으면 열린
  리다이렉트가 된다. 같은 출처의 절대 경로만 통과시킨다(`//`를 따로 막는 이유는 브라우저가
  프로토콜 상대 URL로 읽기 때문).
- **가드를 두지 않았다.** 이 화면은 닉네임 미확정 세션이 부르는 유일한 경로라
  (`SecurityConfig`가 `ROLE_PENDING`에 열어 둔 자리) `RequireAuth`로 감싸면 자기 자신을
  무한히 되돌린다.

### T073·T074 — 로그아웃할 방법이 화면에 없었다

`POST /api/auth/logout`과 `DELETE /api/users/me`가 구현돼 있고 004 탈퇴 연쇄 테스트까지
통과하는데, 사용자가 부를 수 있는 버튼이 어디에도 없었다.

- `components/shell/AccountMenu.tsx` — 헤더 `⋮`(로그인한 사람에게만).
- `components/shell/WithdrawDialog.tsx` — 확인 문구 `탈퇴` 입력 후에만 열린다.
- `lib/auth.ts` — `useLogout`·`useWithdraw`·`useSessionSync`.

**판단**

- **세션이 끝나면 캐시를 통째로 버린다.** `qk.auth`만 무효화하면 지갑·주문·랭킹·포트폴리오가
  남아 로그아웃 후에도 내 총자산이 한 프레임 더 보이고, 같은 브라우저의 다음 사람이 남의
  잔고를 본다. 세션이 바뀌면 그 세션으로 받은 것은 전부 남의 것이다.
- **탭 간 동기를 `storage` 이벤트로 한다.** 그 이벤트는 **쓴 탭에는 오지 않고 다른 탭에만**
  오므로 자기 자신을 다시 갱신하지 않는다. 값은 의미가 없고 발생 자체가 신호다.
  무엇으로 바뀌었는지는 추측하지 않고 서버에 다시 묻는다.
- **탈퇴는 "정말요?" 한 번으로 부족하다.** 복구 경로가 없어 확인 문구를 직접 입력받는다.
  무엇이 사라지는지도 목록으로 적었다 — "데이터가 삭제됩니다"는 무엇이 사라지는지 알려 주지
  않는다. 특히 **남이 나를 등록한 라이벌 관계**가 사라지는 것은 예상하기 어렵다.
- **`<details>`를 쓰지 않았다.** 바깥 클릭으로 닫히지 않아 메뉴를 열어 둔 채 다른 곳을 눌러도
  남는다. `aria-expanded`를 직접 관리하는 쪽이 스크린리더에도 정확하다.

### 검증

```
frontend: pnpm lint   →  0 issues
          pnpm test   →  32 files, 322 tests passed (신규 21: 닉네임 10 · 계정 메뉴·탈퇴 11)
          pnpm build  →  11/11
```

`Header.test.tsx`에 `useRouter` 목을 더했다 — `AccountMenu`가 로그아웃 후 이동에 쓴다.

### 남은 것 (001)

T056(`FxUnavailable`) · T075(README) · T077(모바일 접근성·반응형) ·
T078(quickstart 실행) · T079(문서 대조).

---

## 진행 상태 — T056·T075·T077·T079 (2026-09-02)

**001 잔여가 5건 → 1건이 됐다.** 남은 것은 T078(quickstart 전체 실행)뿐이고, 그것도
구글 OAuth 자격증명이 있어야 끝난다.

### T056 — 환율 없음 문구의 주인을 하나로

`components/shell/FxUnavailable.tsx`를 만들고 **두 벌이던 문구를 모았다.**
002 `components/stock/DualCurrency.tsx`가 상수를 임시로 들고 있었고("T056이 생기면 이 상수를
지우고 그 컴포넌트를 쓴다"고 스스로 적어 뒀다), 001 `FxRateLabel.tsx`가 같은 문자열을
인라인으로 갖고 있었다. 한쪽만 고치면 같은 장애에서 화면마다 다른 말이 나온다.

- **`"use client"`를 붙이지 않았다.** 002가 남긴 경고 그대로다 — 지시자가 붙은 모듈에서
  상수 하나만 가져와도 `useFx` → `@tanstack/react-query` → `lucide-react`가 전부 가져오는
  쪽 그래프에 붙는다. `DualCurrency`는 서버 컴포넌트에서도 쓰이므로 훅도 상태도 두지 않았다.
- **미국 매매 차단은 이미 되어 있었다.** 003 `OrderPanel`의
  `tradable = … && (!us || panel.fx !== null)`이 서버 신호로 판정한다. `useFx().unavailable`로
  같은 판정을 클라이언트에서 한 번 더 하면 두 판정이 갈릴 수 있어 더하지 않았다.
- 국내 종목은 영향 없음을 테스트로 굳혔다(환율 장애가 국내 금액을 가리면 안 된다).

### T075 — README

`seed` 스프링 프로파일(compose 프로파일과 다르다) · 테스트 실행법 · Testcontainers가 Docker를
요구한다는 사실과 **싱글턴 컨테이너에서 바꾼 것은 되돌려야 한다**는 규칙 · NF-01 실행 명령 ·
`/prometheus`가 내부 전용이라는 것을 넣었다.

### T077 — 접근성·반응형

**헤더 축약은 이미 되어 있었다**(T059·T062). §3 '모바일 축약' 표의 다섯 항목(브랜드 마크만 ·
탭 `px-3` · 자산 `text-xs` · stale `⚠`만 · 알약 `gap-2 px-4 py-2.5` + `max-w-[calc(100vw-1.5rem)]`)이
모두 코드에 있다. 다이얼로그 ESC 닫기도 T066에서 끝났다.

**대신 §8의 다른 항목이 빠져 있었다 — S8 랭킹 모바일 2줄.** 004가 만든 6열 표에 반응형
처리가 없어 390px에서 가로 스크롤이 생긴다. 표에서 가로 스크롤은 "오른쪽에 무엇이 더 있는지
모르는" 상태를 만든다. 004 tasks에도 001 T077에도 명시되지 않아 아무도 잡지 않고 있었다.

- `tr`을 모바일에서 3열 그리드로 두면 셀 여섯 개가 **DOM 순서 그대로** 2줄에 채워진다
  (① 순위·닉네임·자산 ② 수익률·확인율·라이벌 — §8 문구와 같은 순서다).
  모바일용 목록을 따로 그리면 같은 데이터를 두 번 쓰게 되고 한쪽만 고쳐진다.
- 머리글은 모바일에서 숨기고 각 셀에 `sr-only` 라벨을 붙였다 — 머리글 없이 숫자만 읽어 주면
  무엇의 숫자인지 알 수 없다.

### T079 — 문서 대조

| 문서 | 결과 |
| --- | --- |
| `arch/data-model.md` | **0건** — §0의 테이블 23개가 `schema.sql`과 정확히 일치 |
| `arch/api.md` | **2건** — 반영 완료 |

`GET /api/news/overlaps`(005 FR-024)와 `GET /api/keywords/trending`(005 FR-025·006 FR-009)이
구현·`openapi.yaml`에는 있는데 `arch/api.md §3`에 없었다. 계약이 이미 갖고 있으므로 계약 변경은
필요 없고 문서만 밀린 경우였다 — §3-6·§3-7에 행을 더했다.

처음에 `/api/auth/me`·`/api/fx/usdkrw`·`/api/quotes/{companyId}`까지 5건으로 셌는데, 그 셋은
**§2 공유 계약 4종**에 이미 있었다(§3만 보고 오판). 다시 찾는 사람이 없도록 §3-1에
"공유 계약은 §2에 있다"는 한 줄을 남겼다. `/prometheus`·`/v3/api-docs` 내부 전용도 §3-8에 적었다.

계약 검사는 전부 초록이다 — `OpenApiDiffTest` 3 · `RankingContractTest` 3 ·
`CompanyContractTest` 2 · `NewsContractTest` 2 · `PublicPathContractTest` 1.

### 검증

```
backend:  sh gradlew test --tests 'com.penguinmilk.backend.contract.*'  →  BUILD SUCCESSFUL (11 tests)
frontend: pnpm lint   →  0 issues
          pnpm test   →  33 files, 331 tests passed
          pnpm build  →  ✓ Compiled
```

> **테스트 스위트가 이 기계에서 흔들린다.** 전체 실행 시 5초 기본 타임아웃에 걸려 매번 다른
> 3~5건이 실패한다. 제 변경을 stash한 **깨끗한 트리에서도 재현**되므로 부하 문제이고,
> 개별 파일로 돌리면 전부 통과한다. 002·003·005·006 소유 테스트라 손대지 않았다 —
> CI에서도 나온다면 `testTimeout`을 올리는 것이 첫 후보다.

### 남은 것 (001)

**T078 — `quickstart.md` 전체 실행.** `docker compose --profile core up` 후 §1 US1~US5를
사람이 확인하고 결과를 Jira `-17`~`-21`·`-9`에 코멘트하는 일이다. `.env`가 없고 로그인이
필요해 **구글 OAuth 자격증명이 있어야 한다** — 004 T070이 막힌 것과 같은 이유다.
자동 검증(위 명령들)은 그 자리를 상당 부분 메운다.

---

## Notes

- [P] = 다른 파일·의존 없음. 공유 파일 표의 순서는 지킬 것
- 돈 경로 테스트(T038·T049·T050·T051·T069)는 **실패하는 상태로 먼저 커밋**해 리뷰어가 테스트 선행을 확인할 수 있게 한다(헌법 IX)
- `verifySchemaSync`(T007)·`OpenApiDiffTest`(T030)·`ConstitutionArchTest`(T031)는 `./gradlew check`에 포함 — 매 MR CI에서 돈다(008 FR-016)
- 스펙에 없는 기능(닉네임 변경·비밀번호·이메일 로그인·프로필 이미지)은 만들지 않는다(헌법 I)
- **타 스펙 경계** — FR-021(주문 체결 환율 보존)은 001이 `orders.fx_rate` 컬럼을 확정(T009)하고 **쓰기는 003**. FR-015·016(기준환율 라벨·15분 지연 배지)은 001이 컴포넌트를 만들고(T055·T061) **화면 배치는 002·004**. `GET /api/companies` 최소 구현(T036)은 `-9` 완료 조건용 스텁 — 002 골격(`-10`)이 덮어쓴다
- 각 Phase 완료 시 Jira 이슈(`-9`, `-17`~`-21`)에 quickstart 결과를 코멘트
