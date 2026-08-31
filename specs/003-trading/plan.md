# Implementation Plan: 펭귄밀크 실시간 모의투자 (003-trading)

**Branch**: `003-trading` (스펙 디렉터리. 작업 브랜치는 `gitlab-convention` `<type>-<jira>-<desc>`) | **Date**: 2026-08-31 (rev2) | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification `specs/003-trading/spec.md` (+ Clarifications 2026-08-27, 16/16)

**rev2 사유**: rev1은 "001 미착수" 전제로 쓰였다. 그 뒤 `dev`에 **001 골격이 머지**됐고(커밋 `0f0cba0` `feat(001): 골격 백엔드`, 머지 `6a08e36`), 스키마·엔티티·에러 출구·환율 게이트·현재가·시장 캘린더가 이미 코드로 존재한다. 이 rev2는 003을 **머지된 001 baseline 위에 얹는 것**으로 다시 세운다. rev1이 계획했던 임시 스키마(`V1__trading_dev_schema.sql`)·포트 계층(`order/port/`)·임시 `common`·자체 Next.js 스캐폴드·`com.penguinmilk.order` 패키지 루트는 **전부 폐기**한다.

**참고 문서(Cushion `penguin-milk`)**: `spec/plan.md §3·§7·§9·§14`, `spec/features.md §6(OR)·§7(CI)·NF-01`, `spec/screens.md S5·S7·S10·§6·§7`, `arch/architecture.md §1-1·§3-3·§5`, `arch/api.md §1·§2·§3-3·§3-4·§4·§6`, `arch/infra.md §3(order.placed)·§5`, `arch/data-model.md §3-1`, `.specify/memory/constitution.md III·V·VI·IX`, ERD `erd.png`.

**로컬 baseline 문서**: `specs/001-foundation/{plan,tasks,data-model,research,quickstart,spec}.md` + `specs/001-foundation/schema.sql` + `specs/001-foundation/contracts/openapi.yaml` — **전부 존재**. Cushion 포인터 대신 이 경로를 원본으로 쓴다.

## Summary

로그인 사용자가 종목 상세의 주문 패널에서 국내·미국 주식을 **장중 즉시 전량 체결**로 사고판다. 핵심 셋:

1. **체결 전 확인 다이얼로그** — 패널의 `매수`/`매도`는 체결하지 않고 `TradeConfirmDialog`를 연다. 예상 주문금액·항목별 비용·총 출금/입금액·주문 후 현금과 시장 기본 정보 3줄(매수)·양도소득세 안내(미국 매도)를 보여 주고, 다이얼로그의 버튼이 확정한다. `취소`·바깥 클릭은 어떤 상태도 바꾸지 않는다.
2. **매매 비용 실차감** — 위탁수수료(매수·매도), 국내 증권거래세·미국 SEC 수수료(매도만)를 **원화 체결금액에 요율 적용**해 항목별 원 단위 사사오입하고 실제로 잔고에서 뺀다. 요율 단일 출처는 `spec/plan.md §14`(FR-027). **해외주식 양도소득세 22%만 예외** — 표시 전용, 잔고·평단·손익·총 평가자산 무반영.
3. **환율 게이트 통과 + 손익 분해** — 미국 체결금액 = 체결가(USD) × 수량 × `FxGate.getUsdKrwRate()`, 체결 환율을 `orders.fx_rate`에 저장(국내 1). 지갑 화면은 총 평가자산·손익을 **주가 효과 + 환율 효과**로 분리. 랭킹·헤더·지갑 총 평가자산은 같은 값(FR-028 = NF-01).

컷인(US6, P3)은 `TradeResultDialog`가 뜨는 순간의 연출 레이어(z-45, `pointer-events:none`) — 조건 8개→이미지 키 상수 맵. 이미지가 하나도 없어도 매매는 정상.

### 기술 접근 — 001 baseline 위에 얹는다

003은 **새 배포 단위·새 패키지 루트·새 테이블·새 Flyway 버전을 만들지 않는다.** 001의 `com.penguinmilk.backend` 모듈러 모놀리스 안에 **`backend.order` 도메인 패키지 하나를 추가**하고, 기존 `backend.wallet`·`backend.common.config`를 확장한다.

| 003이 하는 일 | baseline과의 관계 |
| --- | --- |
| 주문 쓰기 경로(`OrderService.preview()`·`place()`) | `backend.order` 신규. `backend.wallet.Order`(`@Immutable` 읽기 매핑)에 **쓰기용 도메인 팩토리/메서드 추가** (001 소유 엔티티, 추가만) |
| 비용 정산(`TradingCost`)·MAX 산식·장 개폐(`MarketHours`)·멱등·컷인 판정 | `backend.order` 신규 |
| 요율 상수 `TradingCostRates`, 시장 정보 3줄 `MarketInfoText` | `backend.common.config` — 기존 `Constants`(§14 시드·TTL) 옆에 추가 |
| `GET /api/wallet` + 손익 분해 | `backend.wallet.WalletController` **신규**(001 T044 미착수) + `AssetValuationService` **완성**(001 T054 계획분 — 003이 인수, ★ 001 오너 확인) |
| `GET /api/companies/{id}/order-panel` | `backend.order.OrderPanelController` 신규. `QuoteService`·`FxGate`·`MarketHours` 조합 |
| 환율·현재가·시장 캘린더 조회 | `backend.fx.FxGate` / `backend.quote.QuoteService` / `backend.market.MarketCalendarRepository` **직접 호출** — 포트 계층 없음. `fx_rate` 테이블·Redis 직접 접근 안 함(ArchUnit) |
| 스키마 | **변경 0.** `V1__baseline.sql`(커밋됨)이 `orders.client_order_id/fee_krw/tax_krw/saw_*`, `position.avg_fx_rate`, `wallet` 전부 이미 보유 |
| HTTP 계약 | `specs/001-foundation/contracts/openapi.yaml`에 **이미 정의됨** (`getOrderPanel`·`previewOrder`·`placeOrder`·`listMyOrders`·`getWallet`). 003은 그 계약을 구현하고 2건 정합(§ 아래) |
| `order.placed` 이벤트 | `backend.order.OrderPlacedProducer` 포트 + `NoOpOrderPlacedProducer`(core, 기본). 실제 Kafka 프로듀서는 `penguin.events.enabled=true`일 때 (docker-compose `data` 프로파일이 이 env를 켬), **컨슈머는 004** |

## Technical Context

**Language/Version**: Backend = **Java 21 / Spring Boot 3.3.4**(001 `build.gradle.kts` 커밋됨, `dev`에서 빌드 중) · Frontend = **001이 확정** — 현재 스캐폴드 Vite 5 + React 18, 001 plan.md가 Next.js 15 / React 19 / TypeScript 5 / Tailwind 4로 고정(001 `-9` 이후 교체 예정, 미착수). 003 프론트는 001 셸 확정 후 · Pipeline Python 3.12(007, 범위 밖)

**Primary Dependencies** (전부 001 `build.gradle.kts`에 이미 있음, 003 추가는 spring-kafka 하나):
- Spring Data JPA + Flyway · spring-tx(`@Transactional` 체결 원자성) · Spring Data Redis(001 소유, 003은 `fx`/`quote` 패키지 경유로만) · Testcontainers(PostgreSQL 16·Redis 7) · ArchUnit(`ConstitutionArchTest`) · springdoc-openapi(`OpenApiDiffTest`가 `/v3/api-docs` ↔ `contracts/openapi.yaml` 대조) · Micrometer
- **003 신규**: `org.springframework.kafka:spring-kafka` — `order.placed` 프로듀서용. `NoOpOrderPlacedProducer`가 `@ConditionalOnProperty(matchIfMissing=true)`라 **core 프로파일은 Kafka 없이 기동**(헌법 추가 제약, R-10)
- 금액 계산: `java.math.BigDecimal` + `RoundingMode.HALF_UP`. 001 `Money`/`AssetValuationService`의 "합산 후 1회 반올림" 규약 준수
- 003 범위에 LLM·임베딩 의존 없음(헌법 IV)

**Storage**:
- PostgreSQL 16 — `orders`(003이 INSERT), `wallet.cash_krw`·`position` 갱신. **스키마 변경 0** — [data-model.md](./data-model.md). Flyway V1 = `V1__baseline.sql`(= `specs/001-foundation/schema.sql`, `verifySchemaSync`가 SHA 대조)
- Redis 7 — 003은 **직접 접근하지 않는다**. 현재가는 `QuoteService`(001, `price:{mkt}:{code}` 읽음), 환율은 `FxGate`(001). `market:open:*`·`wallet:{userId}` 캐시는 두지 않는다(ArchUnit `lowLevelDataAccessOnlyInAllowedPlaces` — `StringRedisTemplate`은 `fx`·`quote`·`SeedRunner`만). FR-009의 "5초 이내"는 동기 응답 + 프론트 재조회로 충족

**Messaging**: Kafka 3.x KRaft — `order.placed`(파티션 3, 보존 30d, 파티션 키 `userId`, 수동 오프셋 커밋 — `arch/infra.md §3`). 프로듀서 = `backend.order`, `@ConditionalOnProperty(penguin.events.enabled)` 게이트(`@Profile` 아님 — U1). **소비자(통계·랭킹 재계산)는 004.** core 개발에는 no-op.

**Testing**: 돈 경로 → **테스트 선행**(헌법 IX). plan 단계 선행 대상: FR-001(MAX)·FR-005(미국 체결금액·환율)·FR-006(잔고·수량)·FR-013(손익 분해)·FR-025(비용 정산)·FR-026(양도세 표시 전용)·FR-028(총 평가자산 동일 = NF-01). Testcontainers 통합 + `BigDecimal` 검산 단위. `NfConsistencyIT`는 001 `Nf01FxConsistencyIT`(T050, 미착수)와 **같은 픽스처**(`seed/R__006_users.sql`)를 쓰고 비용 반영 케이스를 더한다. UI는 [quickstart.md](./quickstart.md) 수동 시나리오. **돈 경로 MR 리뷰어 2명**(워크플로).

**Target Platform**: Docker Compose `core` 프로파일만으로 개발 — 목 현재가·환율은 `seed/` 반복 마이그레이션(`R__002_calendar_fx.sql`·`R__003_prices.sql`)이 이미 적재, `SeedRunner`가 Redis에 SET. 007 전까지 시장 캘린더·시세는 목.

**Project Type**: web application — `backend/`(`com.penguinmilk.backend.order` 신규 + `backend.wallet`·`backend.common.config` 확장) · `frontend/`(001 셸 확정 후 `features/trade`·`features/wallet`)

**Performance Goals** (`spec.md` SC): 패널 `매수` → 확인 다이얼로그 0.5초, 확정 → 결과 다이얼로그 2초(p95). 체결 후 지갑·헤더 5초 이내(FR-009). 주문 폭주가 조회 지연에 영향 없음.

**Constraints**: 기준 통화 KRW · 환율은 `FxGate` 단일 경유(FR-021, ArchUnit `fxTableAccessOnlyInFxPackage`) · 예약 체결·주문 상태 관리·개장 일괄 체결 금지(헌법 V) · 수수료율·세율은 `spec/plan.md §14` 단일 출처(FR-027) · 컷인 조건→이미지는 상수 맵 · 새 테이블·토픽·이벤트 금지 · 확인 다이얼로그 우회(빠른 주문) 금지 · MSA 분리 금지 · **Redis·EntityManager 저수준 접근을 `backend.order`에 두지 않는다**(ArchUnit) · 컨트롤러는 서비스 경유로만 데이터 접근(ArchUnit `controllersDoNotInjectRepositories`).

**Scale/Scope**: 유저 수백 + 더미 30명, 종목 48, 6주·유저당 주문 수십 건. 컷인 이미지 4종부터(D0 #6, 3주차 협의).

## Constitution Check

*GATE: Phase 0 전 통과 필수. Phase 1 설계 후 재점검.* 기준 `.specify/memory/constitution.md` v1.0.2. 003은 **돈 경로 스펙**이라 III·V·IX·워크플로가 정면 적용된다.

| # | 게이트 (예/아니오) | 판정 | 근거 |
| --- | --- | --- | --- |
| I | 모든 코드가 `spec.md` FR를 구현하고 FR에 `spec/features.md` ID를 병기하는가 | ✅ 예 | spec.md는 `FR-001 (OR-02)` 형식 유지. 003 코드 MR에 `spec.md` 변경을 섞지 않는다 |
| III | 체결·비용·평가·손익 분해 환율이 전부 `FxGate.getUsdKrwRate()`를 거치는가 | ✅ 예 | FR-021. `backend.order`는 `FxGate` 인터페이스만 의존. `fx_rate` 테이블·`fx:` Redis 키 접근 없음 — `ConstitutionArchTest.fxTableAccessOnlyInFxPackage`가 강제 |
| III | 미국 주문이 체결 환율을 `orders.fx_rate`에 저장하고 국내는 1인가 | ✅ 예 | FR-005. `orders.fx_rate NUMERIC(12,4) NOT NULL CHECK (fx_rate > 0)` — `V1__baseline.sql` 커밋됨 |
| III | 비용을 **원화 체결금액에 요율 적용**해(달러 계산 후 환산 아님) 환율 통과 지점을 늘리지 않는가 | ✅ 예 | FR-025, R-04. `TradingCost`는 `amount_krw × rate` |
| III | 매입원가(평균 체결 환율)와 평가액(현재 환율)이 다른 환율을 쓰는가 | ✅ 예 | FR-013·FR-014. `position.avg_fx_rate` vs `FxGate` 현재값. 손익 분해는 `AssetValuationService`(헌법 III 단일 통과 지점) 안에서 |
| III | 랭킹·헤더·지갑 총 평가자산이 같은 값이고 NF-01이 이를 증명하는가 | ✅ 예 | FR-028. `AssetValuationService.valuate()` 하나를 헤더·지갑·랭킹이 공유(001 R-05). 비용은 `cash_krw`에서만 빠져 정의(001 FR-026) 무변경 |
| IV | LLM 의존이 없는가 | ✅ 예 | 003 범위에 LLM·임베딩 없음 |
| V | 예약 주문·주문 상태 관리·개장 시 일괄 체결 배치가 없는가 | ✅ 예 | FR-002·FR-010. 장중 즉시 전량 체결, 마감 시 불가 |
| V | 새 테이블·Kafka 토픽·이벤트를 만들지 않는가 | ✅ 예 | 스키마 변경 0(data-model.md). `order.placed`는 `arch/infra.md §3`의 **기존** 토픽. 컷인·확인율은 상수 맵 + `orders.saw_*` 4컬럼 |
| V | 확인 정보 4항목이 `orders.saw_*` 4컬럼이 전부이고 열람 이벤트 파이프라인이 없는가 | ✅ 예 | FR-007, R-12. `spec/plan.md §9` "열람 이벤트 파이프라인은 쓰지 않는다" |
| V | 컷인 이미지가 하나도 없어도 서비스가 성립하는가 | ✅ 예 | FR-018. 슬롯(레이어·조건 판정) 먼저, 이미지는 나중 |
| V | 확인 다이얼로그를 건너뛰는 빠른 주문 모드를 두지 않는가 | ✅ 예 | `spec.md` Assumptions, SC-010 "패널 클릭으로 직접 체결된 주문 0건" |
| VI | DB·Redis 조회가 리포지토리 계층(+`fx`·`quote`)에만 있는가 | ✅ 예 | `backend.order`는 JPA 리포지토리만. `@Lock(PESSIMISTIC_WRITE)`는 Spring Data. `market:open` Redis 캐시 폐기 — `ConstitutionArchTest.lowLevelDataAccessOnlyInAllowedPlaces` 통과 |
| VI | 컨트롤러가 리포지토리를 직접 주입받지 않는가 | ✅ 예 | `OrderController`·`OrderPanelController`·`WalletController`는 서비스만 주입 — `controllersDoNotInjectRepositories` |
| VI | `Wallet.kind`·`run_id`를 003이 새로 만들지 않고 001 것을 쓰는가 | ✅ 예 | FR-015. `backend.wallet.Wallet` 그대로. `findByUserIdAndKind(userId, "live")` |
| VI | 채점 엔진과 분리되는가 (003은 주문 기록만, T+1은 004) | ✅ 예 | `orders.scored_at/score_*`는 004가 채움. 003은 INSERT 시 NULL |
| IX | 돈 경로 변경에 그 경로 테스트가 선행되는가 | ✅ 예 | FR-001·005·006·013·025·026·028 테스트 선행 (checklist Notes, R-14) |
| IX | NF-01 실패가 머지를 차단하는가 | ✅ 예 | CI 필수 잡. 001 `Nf01FxConsistencyIT`와 같은 픽스처 + 비용 케이스 |
| VIII | 도메인 `토픽`과 `Kafka 토픽`을 구분하는가 | ✅ 예 | 코드·상수는 `KAFKA_TOPIC_ORDER_PLACED`로 풀어씀 |
| 추가 | 코드에 `spec/plan.md §14`와 다른 수수료율·세율을 두지 않는가 | ✅ 예 | FR-027. `backend.common.config.TradingCostRates` 하나가 §14 값. `Constants`와 같은 패턴. T067 정적 검사 |
| 추가 | `core` 프로파일만으로 개발·기동되는가 | ✅ 예 | 목 seed(`R__*`), `NoOpOrderPlacedProducer`(matchIfMissing). spring-kafka는 classpath에만, 기동 의존 아님 — R-10 |
| 워크플로 | 돈 경로 MR은 리뷰어 2명이고 코드 MR에 `spec.md`를 섞지 않는가 | ✅ 예 | 프로세스. 001 엔티티/리포지토리 확장은 **additive 코드 변경**이라 003 코드 MR에 포함하되 001 오너 승인(§ 아래) |

**결과: 모든 게이트 통과. Complexity Tracking 비어 있음.**

## Project Structure

### Documentation (this feature)

```text
specs/003-trading/
├── plan.md              # 이 파일 (rev2)
├── research.md          # Phase 0 — R-01~R-17 (rev2: R-16 baseline 통합, R-17 에러 상태 정합)
├── data-model.md        # Phase 1 — 스키마 변경 0. 엔티티 쓰기 경로 추가 + 갱신 규칙
├── contracts/
│   ├── README.md            # 003 HTTP 표면은 specs/001-foundation/contracts/openapi.yaml 에 있다 — 구현 대상 + 정합 2건
│   └── constants.md         # 수수료율·세율(§14 포인터), 시장 정보 3줄, 컷인 조건 8개→키 맵
├── quickstart.md        # Phase 1 — US1~US6 + NF-01(비용 반영) + 검산식
└── tasks.md             # Phase 2 — /speckit-tasks (이 명령은 만들지 않음)
```

rev1의 `contracts/orders.openapi.yaml`(독립 슬라이스)은 삭제 — 001 openapi.yaml이 그 내용을 이미 담고 더 잘 조립돼 있다.

### Source Code (repository root) — 001 baseline 위 델타

```text
backend/src/main/java/com/penguinmilk/backend/
├── order/                       ← 003 신규 도메인 패키지
│   ├── OrderController          # POST /api/orders/preview · POST /api/orders · GET /api/users/me/orders
│   ├── OrderPanelController     # GET /api/companies/{companyId}/order-panel
│   ├── OrderService             # @Transactional 체결: 확정 시점 재검사 → TradingCost → wallet·position·orders → 커밋 후 이벤트
│   ├── OrderPanelService        # market·price·priceKrw·fx·cashKrw·holdingQty·maxBuyQty 조립
│   ├── TradingCost              # BigDecimal 비용 정산 (FR-025). 요율은 TradingCostRates 에서만
│   ├── MaxQuantity              # floor(가용현금 / (현재가 × (1+위탁수수료율) × 환율)) (FR-001, R-05)
│   ├── MarketHours              # market_calendar + 서버 시각 개폐 판정 (FR-003·004, R-06) — Redis 캐시 없음
│   ├── Idempotency              # clientOrderId(UUID) 발급 · findByClientOrderId 재도착 판정 (FR-008, R-02)
│   ├── CapitalGains             # 양도차익·양도소득세 (표시 전용, FR-026, R-09)
│   ├── CutInRule                # 조건 8개 → 이미지 키 상수 맵 + ①②④⑧ 판정 (FR-016·017, R-11)
│   ├── OrderPlacedProducer      # 포트 인터페이스 (order.placed)
│   ├── NoOpOrderPlacedProducer  # @ConditionalOnProperty(name="penguin.events.enabled", matchIfMissing=true 반전) — core
│   ├── KafkaOrderPlacedProducer # @ConditionalOnProperty(penguin.events.enabled=true) — 실제 프로듀서. 컨슈머는 004
│   ├── TradingErrorCode 매핑    # 기존 backend.common.error.ErrorCode 재사용 (MARKET_CLOSED·INSUFFICIENT_CASH·INSUFFICIENT_QTY·FX_UNAVAILABLE·QUOTE_UNAVAILABLE 이미 존재)
│   └── dto/                     # OrderPreview·OrderResult·OrderPanel 응답 레코드 (openapi 스키마와 1:1)
├── wallet/                       ← 001 소유, 003이 확장
│   ├── Order.java              # (001) @Immutable 읽기 매핑 → 003이 쓰기용 정적 팩토리 Order.record(...) 추가
│   ├── Wallet.java             # (001) → 003이 applyBuy(long)·applySell(long) 도메인 메서드 추가
│   ├── Position.java           # (001) → 003이 upsert 헬퍼(수량가중 평단·평균 환율) 추가
│   ├── WalletRepository        # (001) → findForUpdateByUserIdAndKind (@Lock PESSIMISTIC_WRITE) 추가
│   ├── OrderRepository         # (001) → findByClientOrderId 추가
│   ├── PositionRepository      # (001) → findByWalletIdAndCompanyId 추가
│   ├── AssetValuationService   # (001 스켈레톤) → 003이 손익 분해(priceEffectKrw·fxEffectKrw)·positions[]·cashRatioPct 완성 (★ 001 오너 확인 — 001 T054 계획분)
│   └── WalletController        # GET /api/wallet — 신규 (001 T044 미착수)
├── common/config/
│   ├── Constants.java          # (001) 시드·TTL = §14
│   ├── TradingCostRates.java   # 003 신규 — §14 요율·세율 단일 정의 지점 (FR-027)
│   └── MarketInfoText.java     # 003 신규 — 시장 기본 정보 3줄 (FR-023, R-15)
├── fx/  quote/  market/  company/   # 001 — FxGate·QuoteService·MarketCalendarRepository·CompanyRepository·DailyPriceRepository 그대로 호출
└── common/error/                     # 001 — CustomError·ErrorCode·GlobalExceptionHandler 그대로

backend/src/test/java/com/penguinmilk/backend/order/
├── TradingCostTest · MaxQuantityTest · CapitalGainsTest · MarketHoursTest · IdempotencyTest · CutInRuleTest   # 선행 단위
│   + wallet/{WalletMathTest · PositionMathTest · AssetValuationTest}   # Foundational·US4 돈 경로 선행 (C1)
├── OrderServiceIT (Testcontainers) · OrderContractTest (openapi diff)
└── NfConsistencyIT             # 001 seed 픽스처 공유 + 비용 케이스 — 머지 게이트

frontend/src/features/{trade,wallet}/   # 001 셸(Header·layout·client.ts·useRequireLogin) 확정 후. 페이지 슬롯은 002(종목 상세)·001(/wallet 라우트)
seed/                                    # R__002_calendar_fx.sql·R__003_prices.sql 이미 존재. 003은 필요 시 행만 추가
```

**Structure Decision**: web application. 003은 001 모듈러 모놀리스 안 **`backend.order` 도메인 패키지 하나 추가** + `backend.wallet`·`backend.common.config` **확장**. 새 배포 단위·새 패키지 루트 없음(헌법 V). 쓰기 경로(`OrderService` → `order.placed`)와 조회 경로를 분리하되 체결 응답은 동기 즉시 반환. 비용은 `TradingCost`(BigDecimal) 한 곳, 요율은 `TradingCostRates` 상수 하나(FR-027). 환율·현재가·손익 분해의 단일 통과 지점(`FxGate`·`AssetValuationService`)은 **재사용만** 한다(헌법 III·VI). 프론트는 `FeeBreakdown` 한 컴포넌트가 예상·확인·결과 세 자리의 비용 줄을 공유.

## Complexity Tracking

*Constitution Check 위반 없음 → 비어 있다.*

| Violation | Why Needed | Simpler Alternative Rejected Because |
| --------- | ---------- | ----------------------------------- |
| — | — | — |

## Phase 0 — Outline & Research

산출물: [research.md](./research.md). R-01 ~ R-17. 남은 `NEEDS CLARIFICATION` 0건 (spec는 2026-08-27 clarify 16/16). rev2에서 **R-16(001 baseline 통합)·R-17(에러 HTTP 상태 정합)** 추가, "001 의존" 표를 실제 상태로 갱신.

핵심 결정 요약:
- **R-02 멱등성** — `clientOrderId`(UUID)를 `POST /api/orders/preview`가 발급, `orders.client_order_id` UNIQUE. 같은 키 재도착은 체결 없이 원래 결과를 **200**으로 — **001 `openapi.yaml`이 이미 200으로 확정**(rev1의 ★ 해소)
- **R-03 체결 원자성** — 한 `@Transactional`에서 확정 시점 재검사(현재가·환율·장 개폐·잔고, 지갑 행 `@Lock(PESSIMISTIC_WRITE)`) → 비용 계산 → `wallet.cash_krw`·`position`·`orders` 갱신. 이벤트 발행은 커밋 후
- **R-04 비용 정산** — `BigDecimal`, 원화 체결금액 × 요율, 항목별 `HALF_UP` 원 단위. 최소 수수료 없음
- **R-05 MAX** — `floor(가용현금 / (현재가 × (1 + 위탁수수료율) × 환율))`, 매도는 보유 수량. 1주+수수료도 안 되면 0 → 버튼 비활성
- **R-06 장 개폐** — `MarketCalendarRepository`(001) 조회 + `open_at ≤ 서버시각 < close_at`. **Redis 캐시 없음**(ArchUnit). 서머타임은 `market_calendar`가 흡수
- **R-07 손익 분해** — `AssetValuationService.valuate()` 안에서. 환율 효과 = 현재가(USD) × 수량 × (현재 환율 − 평균 체결 환율), 주가 효과 = 총 손익 − 환율 효과. 국내 0. ±1원
- **R-09 양도소득세** — 양도차익 = 총 입금액 − (평단 × 수량 × 평균 체결 환율), 세액 = 양도차익 × 22%. ≤0이면 `해당 없음 (손실 매도)`. 잔고 무반영
- **R-11 컷인 판정** — ①②④⑧ 체결 응답에(서버), ③⑤⑥⑦은 포트폴리오 열람 시(004). 동시 충족 시 ①→⑧ 1개, 같은 조건 하루 1회. ② 판정은 `DailyPriceRepository.findRecent`
- **R-16 baseline 통합** — 001 스키마·엔티티·에러·게이트 재사용. 003이 추가하는 건 `backend.order` 패키지 + 001 파일에 additive 메서드. `AssetValuationService`/`WalletController` 완성은 003이 인수(★)
- **R-17 에러 상태** — `MARKET_CLOSED`·`INSUFFICIENT_CASH`·`INSUFFICIENT_QTY` → **409**, `FX_UNAVAILABLE`·`QUOTE_UNAVAILABLE` → **503** (커밋된 `ErrorCode` enum). 001 openapi의 `422`는 계약-병합 docs MR에서 409로 정정

## Phase 1 — Design & Contracts

산출물: [data-model.md](./data-model.md), [contracts/README.md](./contracts/README.md), [contracts/constants.md](./contracts/constants.md), [quickstart.md](./quickstart.md).

- **data-model.md** — **스키마 변경 0.** `V1__baseline.sql`이 003이 읽고 쓰는 모든 컬럼을 이미 보유. 문서는 (1) 001 엔티티에 003이 추가하는 쓰기용 도메인 메서드/리포지토리 쿼리 (2) `orders` INSERT·`position` upsert·`wallet.cash_krw` 증감 규칙 (3) 파생 값(저장 안 함).
- **contracts/README.md** — 003 HTTP 표면은 `specs/001-foundation/contracts/openapi.yaml`의 5개 operation. 003은 이를 구현하고 `OpenApiDiffTest`로 검증. **정합 2건**: ① 에러 응답 코드 `422`→`409`(R-17) ② `Costs` 스키마에 요율 라벨(`위탁수수료 0.015%`)이 없음 — 프론트가 `constants.md`에서 라벨 조립(SC-011). 둘 다 001 계약 docs MR.
- **contracts/constants.md** — 요율·세율(`spec/plan.md §14` 포인터, 값 복사 금지), 시장 기본 정보 3줄, 컷인 조건 8개 → 이미지 키 맵. 코드 상수 위치: `backend.common.config.TradingCostRates`·`MarketInfoText`.
- **quickstart.md** — US1~US6 독립 테스트(검산식) + 비용 반영 후 NF-01.

### Post-Design Constitution Re-Check

Phase 1 설계가 게이트를 새로 위반하지 않는다:
- 계약이 환율 게이트를 **재사용만** 한다 — `preview`·`place`·`order-panel`·`wallet`의 모든 `fx`가 `FxGate` 한 값(III).
- 스키마 변경 0, `order.placed`는 기존 토픽(V).
- `AssetValuationService` 확장은 **손익 분해를 `fx` 단일 통과 지점 안에 두는 것**이라 III을 강화한다. `market:open` Redis 캐시 폐기로 VI를 강화한다.
- `data-model.md`가 `spec.md`를 고치지 않는다. 001 엔티티 확장은 코드 변경.
- `Complexity Tracking` 여전히 비어 있음.

**재점검 결과: 통과.**

## 001 baseline 조율 (research.md 상세)

| 항목 | 상태 | 처리 |
| --- | --- | --- |
| `specs/001-foundation/` 산출물 (plan·tasks·data-model·schema.sql·contracts/openapi.yaml) | **존재·머지됨** (`0f0cba0`) | 003은 이 경로를 원본으로 참조 |
| `orders.client_order_id`·`fee_krw`·`tax_krw` 스키마 반영 | **완료** — `V1__baseline.sql` 커밋됨 | 003 스키마 작업 없음. 001 `spec.md` Key Entities 산문만 `fee_krw`/`tax_krw` 미언급 → 001 docs MR 한 줄(선택, 비차단) |
| `AssetValuationService` 손익 분해 + `WalletController` | 001 T044·T054 **미착수**(US1·US2) | 003이 인수해 완성. **★ 001 오너 승인** — 아니면 003 프론트/지갑 화면이 001 US2를 기다림 |
| `WalletRepository`·`OrderRepository`·`MarketCalendarRepository`에 쿼리 메서드 추가, `Wallet`/`Order`/`Position`에 도메인 메서드 추가 | 001 소유 파일 | additive 코드 변경. 003 코드 MR에 포함 + 001 오너 리뷰 |
| 001 `openapi.yaml` 주문 엔드포인트 응답 코드 `422` ↔ `ErrorCode` `409`/`503` | 001 계약 내부 불일치 | R-17. 계약 병합 docs MR에서 `422`→`409` 정정 |
| 프론트 프레임워크 (Vite → Next.js 15) + 셸(Header·layout·client.ts·useRequireLogin·LoginDialog) | 001 T002·US1·US3·US4 **미착수** | 003 프론트는 001 셸 확정 후. 백엔드 먼저 |
| 002 종목 상세의 주문 패널 슬롯·확인 정보(뉴스·차트·거래량·재무) 상호작용 신호 | 002 미착수 | 프론트 `saw` 판정은 목 신호로 스텁, 백엔드는 받은 값 저장만 |
| 수수료율·세율 (`spec/plan.md §14`) 2026-08 근사치 | 3주차 팀 확정 | `TradingCostRates`가 §14만 읽어 값 변경이 코드 무영향 |
| 컷인 이미지 4종 (D0 #6) | 3주차 협의 | `CutInRule` 맵·`CutInLayer`는 이미지 없이 먼저 |
| `order.placed` 실제 Kafka 프로듀서/컨슈머 | core엔 no-op. 컨슈머 = 004 | 003은 포트 + no-op + `penguin.events.enabled=true` 게이트 프로듀서까지 (`@Profile` 아님 — U1). 컨슈머는 004 |
