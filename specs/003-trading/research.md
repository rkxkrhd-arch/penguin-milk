# Phase 0 Research: 003-trading (rev2)

**목적**: 돈 경로 구현 결정을 문서·코드 근거로 해소한다. spec은 2026-08-27 clarify 16/16 완료 — `NEEDS CLARIFICATION` 마커 없음. 아래는 **구현 결정**이다. 형식: 결정 / 근거 / 기각한 대안.

**rev2**: 001 골격이 `dev`에 머지된 뒤 재작성. R-16(001 baseline 통합)·R-17(에러 HTTP 상태 정합) 추가. "001 의존" 표를 실제 상태로 교체. R-01·R-02·R-06·R-07·R-10 갱신.

기준: `specs/001-foundation/{plan,tasks,data-model,schema.sql,contracts/openapi.yaml}` + 커밋된 `backend/` 코드 + `spec/plan.md §3·§7·§9·§14` + `arch/*` + `constitution.md III·V·VI·IX` + `specs/003-trading/spec.md`.

---

## R-01 — Backend 스택 (해소됨)

- **결정**: Java 21 / Spring Boot 3.3.4. 003 코드는 `com.penguinmilk.backend.order` 패키지 + `backend.wallet`·`backend.common.config` 확장. 금액 산술 `BigDecimal` + `RoundingMode.HALF_UP`, "합산 후 1회 반올림"(001 `AssetValuationService`·`Money` 규약).
- **근거**: 커밋 `0f0cba0` — `backend/build.gradle.kts`(Gradle Kotlin DSL), `com.penguinmilk.backend.*` 도메인 패키지 1단, `V1__baseline.sql` Flyway V1, `ConstitutionArchTest`. `runbook/ci-cd-status.md` — 이미 빌드 중.
- **기각한 대안**: rev1의 `com.penguinmilk.order` 패키지 루트 — 001 `com.penguinmilk.backend.wallet.Order`와 중복 클래스, ArchUnit `@AnalyzeClasses(packages = "com.penguinmilk.backend")` 밖이라 검사도 안 받음. `build.gradle` (Groovy) — 001은 `.kts`.

---

## R-02 — 주문 멱등성 (200 확정)

- **결정**:
  - `POST /api/orders/preview`가 `clientOrderId`(UUID v4)를 **발급**해 응답에 담는다(확인 다이얼로그 여는 시점 = 발급 시점).
  - `POST /api/orders`는 `OrderConfirm { clientOrderId, companyId, side, qty, saw{news,chart,volume,fin} }`. 저장은 `orders.client_order_id UNIQUE`.
  - 같은 `clientOrderId` 재도착: 체결하지 않고 **원래 체결 결과를 `200`으로** 반환(신규 체결은 `201`). 1회용 — 재사용하려면 새 preview.
- **근거**: `spec.md` FR-008·SC-007, Edge Case("확정 버튼 연타·네트워크 재시도"). **`specs/001-foundation/contracts/openapi.yaml`의 `placeOrder`가 이미 `'200': 중복 도착 — 이미 체결된 원래 결과`로 정의** — rev1의 "003 오너 확정 ★"는 001 계약이 확정했다.
- **기각한 대안**: `409` — 001 계약과 불일치, 클라이언트 재시도 복잡. 서버 측 시간 윈도우 중복 감지 — UNIQUE 제약이 유일한 진실.
- **구현**: `UNIQUE` 위반은 `GlobalExceptionHandler`가 `INTERNAL`로 흘린다(닉네임 외 무결성 위반은 처리 안 함). 003은 **INSERT 전에 `findByClientOrderId`로 확인**해 재도착이면 원래 `Order`를 200으로 반환하고, 경합 시 `DataIntegrityViolationException`을 잡아 재조회 후 200으로 변환(`backend.order` 안에서, `CustomError`로 감싸지 않음).

---

## R-03 — 체결 원자성과 확정 시점 재검사

- **결정**: `OrderService.place()`는 하나의 `@Transactional`(격리 `READ COMMITTED`):
  1. **멱등 확인** — `findByClientOrderId` 있으면 즉시 그 결과 200 반환(트랜잭션 없이 읽어도 됨).
  2. `walletRepository.findForUpdateByUserIdAndKind(userId, "live")` — `@Lock(PESSIMISTIC_WRITE)`로 지갑 행 잠금.
  3. **확정 시점 재검사** — (a) 장 개폐(`MarketHours`, 서버 시각) (b) 현재가 재조회(`QuoteService`) (c) 환율 재조회(`FxGate.getUsdKrwRate()`) (d) 잔고/보유 수량.
  4. 비용 계산(`TradingCost`) — 체결금액·수수료·세금·총 출금/입금액.
  5. 갱신 — `wallet.applyBuy/applySell(총 출금/입금액)`, `position` upsert(매수: 수량가중 평단·평균 환율 / 매도: 수량 감소, 0이면 행 삭제), `orders` INSERT(`Order.record(...)` 정적 팩토리).
  6. 커밋.
  7. **커밋 후** — `OrderPlacedProducer.publish(...)` + 컷인 조건(①②④⑧) 판정 결과를 응답에 포함.
- **근거**: `spec.md` FR-006("원자적"), Edge Cases("다른 창에서 같은 현금을 쓴 주문", "확인 다이얼로그 떠 있는 동안 장 마감"), `arch/architecture.md §3-3`. 001 `Wallet` 엔티티는 세터가 없어 도메인 메서드 추가가 자연스럽다.
- **기각한 대안**: 확인 다이얼로그 수치로 체결 — 그 사이 값이 바뀔 수 있다. 확인 값은 "예상", 결과가 실제값. 이벤트를 트랜잭션 안에서 — Kafka 장애가 체결을 롤백시키면 안 됨(커밋 후 발행, core는 no-op).

---

## R-04 — 매매 비용 정산식 (FR-025)

- **결정**: 전부 `BigDecimal`, **원화 체결금액에 요율 적용**, 항목별 `setScale(0, HALF_UP)`. 최소 수수료 없음.

  | 값 | 식 |
  | --- | --- |
  | 체결금액(원화) `amount_krw` | 국내: `price_local × qty` / 미국: `price_usd × qty × fx_rate` → `HALF_UP` 원 단위 |
  | 위탁수수료 `fee_krw` (매수·매도) | `amount_krw × 위탁수수료율` → `HALF_UP` |
  | 국내 증권거래세 `tax_krw` (매도만) | `amount_krw × 0.0015` → `HALF_UP` |
  | 미국 SEC 수수료 `tax_krw` (매도만) | `amount_krw × 0.0000278` → `HALF_UP` |
  | 매수 총 출금액 `settleKrw` | `amount_krw + fee_krw` |
  | 매도 총 입금액 `settleKrw` | `amount_krw − fee_krw − tax_krw` |
  | 현금 증감 | 총 출금액(−) / 총 입금액(+) — **체결금액이 아니다** |

  - 비용이 원 단위 미만이면 `₩0`, 차감액도 0(Edge Case). 매도 총 입금액 ≤ 0이면 주문 거부(정률만이라 실제로는 발생 안 함).
  - 요율은 `backend.common.config.TradingCostRates` 하나가 `spec/plan.md §14` 값을 담는다. **코드 어디에도 §14와 다른 값 없음**(FR-027, 헌법 추가 제약, T067 정적 검사).
- **근거**: `spec/plan.md §14`·§7-1, `spec.md` FR-025·FR-027·SC-002·SC-011, `arch/data-model.md §1`, 001 `openapi.yaml` `Costs` 스키마.
- **기각한 대안**: 달러로 계산 후 환산 — 환율 통과 지점이 늘어 헌법 III 충돌.

---

## R-05 — MAX 수량 산식 (FR-001)

- **결정**: 매수 `maxBuyQty = floor(가용현금 / (현재가_local × (1 + 위탁수수료율) × 환율))`(국내 환율 1), 매도 `maxSellQty = 보유 수량`. `maxBuyQty == 0`이면 버튼 비활성 + `잔고가 부족합니다`. 서버가 계산해 `OrderPanel.maxBuyQty`로 내려준다(로그인 시만).
- **근거**: `spec.md` FR-001·SC-007, `spec/plan.md §7-1`("MAX도 위탁수수료 포함"), 001 `openapi.yaml` `OrderPanel.maxBuyQty` description에 이미 이 식 명시.
- **기각한 대안**: 수수료 뺀 식 — 체결 시 `INSUFFICIENT_CASH`. clarify가 배제.

---

## R-06 — 장 개폐 판정 (FR-003·004)

- **결정**: `MarketHours.isOpen(market, at)`:
  - `MarketCalendarRepository`(001)에서 `(market, at의 날짜)` 조회 → `is_trading_day=false`면 닫힘.
  - 거래일이면 `open_at ≤ at < close_at`(반개구간, 마감 정각부터 불가 — Edge Case "15:30:00").
  - 서머타임은 `open_at`/`close_at`가 흡수(`TIMESTAMPTZ`, 007이 적재). 003은 계산 안 함.
  - 캘린더에 해당 날짜 없으면 요일 기준(주말 휴장)으로 판정 + 운영 로그(Edge Case).
  - 다음 개장: 캘린더에서 다음 `is_trading_day=true`의 `open_at`. 프론트는 1분 폴링으로 개장 전환 반영.
  - **서버 시각 기준. Redis 캐시 두지 않는다** — `ConstitutionArchTest.lowLevelDataAccessOnlyInAllowedPlaces`가 `StringRedisTemplate`을 `fx`·`quote`·`SeedRunner`에만 허용. 48종목·낮은 트래픽이라 매 호출 DB 조회로 충분.
- **필요한 리포지토리 메서드 추가**(001 `MarketCalendarRepository`): `findByMarketAndCalDate(market, date)`, `findFirstByMarketAndCalDateGreaterThanEqualAndTradingDayTrueOrderByCalDateAsc(market, date)`.
- **근거**: `spec.md` FR-003·FR-004·US3, `arch/data-model.md §3-2`. 001 `MarketCalendarRepository` 주석: "003 장 개폐 ... 공유한다".
- **기각한 대안**: 003이 09:00–15:30 / 22:30–05:00 + 서머타임 하드코딩 — 공휴일·서머타임 경계 오류. rev1의 `market:open:{market}` Redis 캐시(60s) — ArchUnit 위반.

---

## R-07 — 손익 분해 (FR-013) — `AssetValuationService` 안에서

- **결정**: 손익 분해는 **`backend.wallet.AssetValuationService.valuate()` 안에서** 계산한다(헌법 III 단일 통과 지점, 001 R-05). 001 스켈레톤의 `Valuation` 레코드를 확장:
  - 현재 `record Valuation(long totalAssetKrw, long cashKrw, long stockKrw, FxQuote fx)` → `+ long pnlKrw, double pnlPct, long priceEffectKrw, long fxEffectKrw, double cashRatioPct, List<PositionValuation> positions`.
  - 포지션별: 평가액 = `현재가_local × qty × fxNow`(국내 `fxNow=1`), 매입원가 = `avg_price_local × qty × avg_fx_rate`, 총 손익 = 평가액 − 매입원가, **환율 효과** = `현재가_local(USD) × qty × (fxNow − avg_fx_rate)`(국내 0), **주가 효과** = 총 손익 − 환율 효과.
  - 검증: 주가 효과 + 환율 효과 = 총 손익 (±1원). 매매 비용은 `cash_krw`에서만 빠져 이 항등식에 제3항이 없다.
  - `GET /api/wallet`(신규 `WalletController`)이 포지션별·합계로 내려준다. 001 `openapi.yaml` `Wallet`·`Position` 스키마가 이미 `priceEffectKrw`·`fxEffectKrw`·`cashRatioPct` 필드 정의.
- **오너십**: 001 tasks T054(US2, 미착수)가 "손익 분해 완성"을 계획했다. 003 P1이 이를 필요로 하므로 **003이 인수**한다. `AssetValuationService`·`WalletController`는 001 소유 파일 → **★ 001 오너 승인** 필요. 승인 안 되면 003 지갑 화면(US4)이 001 US2를 기다린다.
- **근거**: `spec.md` FR-013·US4·SC-004, `spec/plan.md §3-3`, 001 `openapi.yaml` `Wallet` `x-fr: 001 FR-011, FR-026; 003 FR-012, FR-013`, 001 tasks T051/T054.
- **기각한 대안**: `backend.order`에 별도 `PnlDecomposition` 클래스 — 환율 조회가 `AssetValuationService` 밖으로 새어 001 T076(정적 스캔) 위반, NF-01 불일치 위험. 클라이언트 계산 — 랭킹·헤더·지갑 숫자 불일치.

---

## R-08 — 평단·평균 체결 환율 갱신 (FR-014)

- **결정**:
  - 매수: `position` upsert. 새 평단 = `(기존 qty × 기존 avg_price_local + 체결 qty × 체결가) / (기존 qty + 체결 qty)`. 평균 체결 환율도 같은 수량 가중. **매수 위탁수수료는 평단에 반영 안 함**.
  - 매도: `qty`만 감소. 평단·평균 환율 불변. 전량 매도 시 `position` 행 삭제(`qty > 0` CHECK).
  - 매도 후 재매수: 새 매수 기준으로 다시 누적.
  - `avg_price_local NUMERIC(18,4)` · `avg_fx_rate NUMERIC(12,4)` — 소수 유지, 표시만 반올림.
- **구현**: `Position`에 upsert 헬퍼 메서드 추가(001 소유 엔티티, additive). `PositionRepository.findByWalletIdAndCompanyId` 추가.
- **근거**: `spec.md` FR-014, Edge Cases, `arch/data-model.md §3-1`, 001 `Position` 엔티티 주석("평단·평균 환율은 비용 미포함 소수 유지").
- **기각한 대안**: 비용 포함 평단 — FR-013 항등식에 제3항.

---

## R-09 — 해외주식 양도소득세 (표시 전용, FR-026)

- **결정**: `backend.order.CapitalGains` — 미국 매도 `preview` 응답에만:
  - 양도차익 = `총 입금액 − (평단 × 수량 × 평균 체결 환율)` (원화)
  - 세액 = `양도차익 × 0.22` (`HALF_UP`, "약" 접두)
  - 양도차익 ≤ 0이면 `taxKrw: null` → `해당 없음 (손실 매도)` (001 `openapi.yaml` `OrderPreview.capitalGains.taxKrw` description)
  - **잔고·평단·평균 체결 환율·손익·총 평가자산 어디에도 반영 안 함.** 결과 다이얼로그·성적표에서 반복 안 함.
  - 문구 3줄: `MarketInfoText` 아님 — `CapitalGains` 상수. `미국이 아니라 한국이 부과합니다 · 연 250만원까지 공제되고 이듬해 5월에 신고합니다 · 잔고에서 바로 빠지지 않습니다`.
- **근거**: `spec.md` FR-024·FR-026·US5·SC-012, clarify 2026-08-27, `spec/plan.md §7-1`, 001 `openapi.yaml` `OrderPreview.capitalGains`.
- **기각한 대안**: 즉시 차감 — 손실 매도에서 세금 마이너스, 연간 합산·250만원 공제 미반영.

---

## R-10 — 주문 이벤트 발행 (CQRS, FR-009)

- **결정**:
  - `backend.order.OrderPlacedProducer` 포트. 체결 트랜잭션 **커밋 후** `publish(OrderPlacedEvent)`.
  - **게이트는 `penguin.events.enabled` 프로퍼티 단일** (`@Profile`은 쓰지 않는다 — F1·U1 반영):
    - `NoOpOrderPlacedProducer` — `@ConditionalOnProperty(name = "penguin.events.enabled", havingValue = "false", matchIfMissing = true)`. 프로퍼티가 없거나 `false`면 활성. **core 프로파일은 Kafka 없이 기동**(기본 no-op).
    - `KafkaOrderPlacedProducer` — `@ConditionalOnProperty(name = "penguin.events.enabled", havingValue = "true", matchIfMissing = false)`. `data` compose 프로파일이 이 env를 `true`로 설정. Kafka 파티션 3·보존 30d·파티션 키 `userId`·수동 오프셋 커밋(`arch/infra.md §3`). 토픽 상수 `KAFKA_TOPIC_ORDER_PLACED = "order.placed"`(헌법 VIII).
  - **소비자(통계 집계·DB 동기화·랭킹 재계산 트리거)는 004.** 003 범위 아님.
  - 발행 실패가 체결을 롤백하지 않는다 — 경량 로깅(아웃박스는 004가 필요 시).
  - 체결 응답은 **동기** 즉시 반환. 지갑·헤더는 5초 이내(프론트가 체결 후 `GET /api/wallet` 재조회 — Redis 캐시 없음).
- **근거**: `spec.md` FR-009·OR-10·SC-009, `arch/architecture.md §3-3·§5`, `arch/infra.md §3`, 001 plan "backend는 postgres·redis만 의존".
- **기각한 대안**: 동기 통계 반영 — 주문 폭주가 조회를 막음. rev1의 재발행 아웃박스 큐 — 003 단독 수용 기준엔 과함, 004가 소비자와 함께 결정.

---

## R-11 — 컷인 조건 판정 (FR-016·017)

- **결정**:
  - `backend.order.CutInRule` — 조건 8개 → 이미지 키 **상수 맵**(DB·Kafka 토픽·이벤트 없음).
  - **판정 시점**: ①첫 매수(`OrderRepository.countByUserId == 0`) ②직전 5거래일 −5%↓ 종목 매수(`DailyPriceRepository.findRecent(companyId, PageRequest.of(0, 6))`) ④+10%↑ 익절 매도 ⑧한 종목 비중 80%↑(체결 후 `AssetValuationService` 값) → **체결 응답 `OrderResult.cutIn`에** 판정 결과(`{key}` 또는 null). ③⑤⑥⑦ → 포트폴리오·지갑 열람 시(004 RK-10).
  - ③은 매도 후 7일 안에 그 종목이 매도가 대비 +10%↑일 때 1회.
  - 동시 충족 시 우선순위 ①→⑧ 순서로 **1개만**. 같은 조건 하루 1회.
  - 판정 데이터 조회 실패 → 컷인 생략, 체결 정상(Edge Case).
  - `CutInLayer`(z-45, `pointer-events:none`, 1.2초 자동 퇴장, 클릭 즉시 제거)는 `TradeResultDialog`에만.
  - ⑦ "시장 급등" = 해당 시장 6업종 평균 등락률 +3%↑.
- **근거**: `spec.md` FR-016~019·US6, Assumptions, `spec/features.md §7`, `spec/screens.md S7 ②`, 001 `openapi.yaml` `OrderResult.cutIn`.
- **기각한 대안**: 컷인 전용 테이블·이벤트 — 헌법 V.

---

## R-12 — 확인 정보 4항목 (FR-007)

- **결정**: `POST /api/orders` 요청 바디 `saw: { news, chart, volume, fin }`(001 `openapi.yaml` `Saw` 스키마). 저장은 `orders.saw_news/saw_chart/saw_volume/saw_fin`(`V1__baseline.sql`, `BOOLEAN NOT NULL`). **별도 열람 이벤트·기록·Kafka 토픽·컨슈머 없음**.
  - 판정은 프론트: 이번 종목 상세 방문 중 — 뉴스/차트/거래량/재무 상호작용(`spec.md` Assumptions). **002가 이 신호를 제공**할 때까지 목 신호로 스텁.
  - 확정 시점 값. 확인율 = `AVG(saw_* 합)/4`는 004가 집계.
- **근거**: `spec.md` FR-007·SC-005, `spec/plan.md §9`, 001 `openapi.yaml` `Saw`.
- **기각한 대안**: `viewed` Kafka 토픽 + 전용 컨슈머 — `spec/plan.md §9`가 명시적으로 배제.

---

## R-13 — 확인/결과 다이얼로그 데이터 흐름

- **결정** (001 `openapi.yaml`이 스키마 확정):
  - `POST /api/orders/preview` `OrderRequestBase {companyId, side, qty}` → `OrderPreview`(allOf `Costs`) : `clientOrderId` + `amountKrw` `feeKrw` `taxKrw` `settleKrw` `cashAfterKrw` `fx`(미국만) `marketInfo[3]`(매수만, 매도는 빈 배열) `capitalGains`(미국 매도만, 표시 전용). **체결하지 않는다.**
  - `POST /api/orders` `OrderConfirm` → `201 OrderResult`(allOf `Costs`) : `orderId` `executedAt` 실제 체결가·`fx`·비용·`cashAfterKrw` `qtyBefore→qtyAfter` `saw` `cutIn`. 재도착은 `200`.
  - 확인 다이얼로그 수치 = "예상". 결과 다이얼로그 = 실제 체결값.
- **에러**: R-17 참조.
- **근거**: 001 `contracts/openapi.yaml` `previewOrder`·`placeOrder`, `spec.md` FR-022~024·Edge Cases, `spec/screens.md S7`.
- **기각한 대안**: preview 없이 확정 요청에서 전부 계산 — 확인 다이얼로그가 서버 왕복 없이 못 뜸. preview가 멱등 키를 겸함.

---

## R-14 — 테스트 선행 대상 (헌법 IX)

- **결정**: plan 단계에서 **테스트 먼저**:
  - `MaxQuantityTest`(FR-001) — 수수료 포함, 1주 미만 시 0.
  - `TradingCostTest`(FR-025) — `spec.md` US1·US2·US4·US5 검산 숫자 그대로(₩213,632 / ₩1,610,197 / ₩284,330 / ₩2,142,580), `HALF_UP` 경계.
  - `OrderServiceIT`(FR-005·006, Testcontainers) — 미국 체결금액·체결 환율 저장, 잔고·수량 초과 거부, 원자성(부분 실패 롤백), `@Lock` 경합.
  - `CapitalGainsTest`(FR-026) — 표시 전용, 손실 매도 `null`, 잔고 무반영.
  - `AssetValuationTest` 확장(FR-013) — 주가 효과 + 환율 효과 = 총 손익, 국내 환율 효과 0. **001 T051과 같은 파일** — 003이 비용·매도 케이스 추가(★ 오너 조율).
  - `IdempotencyTest`(FR-008) — 같은 `clientOrderId` 재도착 시 이중 체결 없음, `200`.
  - `NfConsistencyIT`(FR-028) — 비용 차감 후에도 지갑·랭킹 총 평가자산 원 단위 일치. **001 `Nf01FxConsistencyIT`(T050)와 같은 `seed/R__006_users.sql` 픽스처**.
- **근거**: `checklists/requirements.md` Notes, 헌법 IX, 001 tasks T050·T051.

---

## R-15 — 시장 기본 정보 3줄 (상수)

- **결정**: `backend.common.config.MarketInfoText` (저장 데이터 아님 — FR-027):
  - 국내: `09:00–15:30(한국시간)에만 거래됩니다` / `원화로 바로 결제됩니다` / `팔 때 증권거래세 0.15%가 붙습니다`
  - 미국: `한국시간 밤 22:30–05:00에 거래됩니다(서머타임 21:30–04:00)` / `15분 지연 시세로 체결되고 환율이 적용됩니다` / `팔아서 남은 이익에는 한국이 세금을 부과합니다`
  - **매수 확인 다이얼로그에만**. 매도·결과 다이얼로그엔 없음(`preview` 응답에서 매도는 `marketInfo: []`).
- **근거**: `spec.md` FR-023·Assumptions, `spec/plan.md §7-1`, 001 `openapi.yaml` `OrderPreview.marketInfo`.
- **기각한 대안**: DB `market_info` 테이블 — 헌법 V·FR-027.

---

## R-16 — 001 baseline 통합 (rev2 신규)

- **결정**: 003은 001의 `com.penguinmilk.backend` 모놀리스에 **`backend.order` 패키지 하나를 더하고** 기존 파일을 additive하게 확장한다.

  | baseline 자산 (커밋 `0f0cba0`) | 003의 사용 |
  | --- | --- |
  | `V1__baseline.sql` | `orders`(`client_order_id`·`fee_krw`·`tax_krw`·`saw_*`·`fx_rate`·`amount_krw` 전부 보유), `position.avg_fx_rate`, `wallet` — **스키마 변경 0** |
  | `backend.wallet.Order` (`@Immutable` 읽기 매핑) | 정적 팩토리 `Order.record(userId, walletId, companyId, side, qty, priceLocal, fxRate, amountKrw, feeKrw, taxKrw, saw…, clientOrderId)` 추가. `@Immutable`은 INSERT를 막지 않는다 |
  | `backend.wallet.Wallet` (세터 없음) | `applyBuy(long settleKrw)` / `applySell(long settleKrw)` 도메인 메서드 추가 (`cash_krw` 증감, `CHECK (cash_krw >= 0)` 사전 검증) |
  | `backend.wallet.Position` | upsert 헬퍼(수량가중 평단·평균 환율), 매도 감소·삭제 |
  | `WalletRepository` / `OrderRepository` / `PositionRepository` / `MarketCalendarRepository` | 쿼리 메서드 추가 (`findForUpdateByUserIdAndKind` `@Lock`, `findByClientOrderId`, `findByWalletIdAndCompanyId`, `findByMarketAndCalDate`, 다음 거래일) |
  | `backend.wallet.AssetValuationService` (스켈레톤) | 손익 분해·`positions[]`·`cashRatioPct` 완성 (★ 001 오너 — 001 T054 계획분) |
  | `backend.wallet.WalletController` | **없음** → 003 신규 (001 T044 미착수) |
  | `backend.fx.FxGate` (`getUsdKrwRate(Instant) → FxQuote{rate, asOf, stale}`) | 직접 호출. 구현이 `DbOnlyFxGate`(현재)든 `RedisFxGate`(001 US2)든 무관 |
  | `backend.quote.QuoteService` (`getQuote(companyId) → Quote{price, currency, asOf, delayedMinutes, changePct, prevClose}`, `QUOTE_UNAVAILABLE` 던짐) | 직접 호출 |
  | `backend.market.MarketCalendarRepository` | `MarketHours`가 사용 |
  | `backend.company.{CompanyRepository, DailyPriceRepository}` | `DailyPriceRepository.findRecent`로 컷인 ② 판정 |
  | `backend.common.error.{ErrorCode, CustomError, GlobalExceptionHandler}` | `ErrorCode`에 `MARKET_CLOSED`·`INSUFFICIENT_CASH`·`INSUFFICIENT_QTY`·`FX_UNAVAILABLE`·`QUOTE_UNAVAILABLE` **이미 존재**. 003은 `throw new CustomError(ErrorCode.X)`. `order.placed` 프로듀서 게이트 = `penguin.events.enabled` 프로퍼티 (`@Profile` 아님) |
  | `backend.common.config.Constants` (§14 시드·TTL) | 옆에 `TradingCostRates`·`MarketInfoText` 추가 (같은 패턴) |
  | `ConstitutionArchTest` | 003 코드가 통과해야 함 — `fx_rate`·`RedisTemplate` 직접 접근 금지, 컨트롤러가 리포지토리 주입 금지 |
  | `seed/R__002_calendar_fx.sql` · `R__003_prices.sql` · `R__006_users.sql` | 목 캘린더·현재가·유저 픽스처 이미 존재. 003 픽스처는 여기에 행 추가 |
  | 001 `contracts/openapi.yaml` | `getOrderPanel`·`previewOrder`·`placeOrder`·`listMyOrders`·`getWallet` + `OrderPanel`·`OrderPreview`·`OrderResult`·`MyOrder`·`Wallet`·`Position`·`Costs`·`Saw` 스키마 **이미 정의**. 003은 구현 + `OpenApiDiffTest` 통과 |

- **미착수라 003이 딛지 못하는 것**: 프론트 프레임워크(Vite→Next.js 15, 001 T002)·셸(`layout.tsx`·`Header`·`client.ts`·`LoginDialog`·`useRequireLogin`, 001 US1·US3·US4)·`RedisFxGate`·`FxController`·`NicknameService`. → **003은 백엔드 먼저**. 프론트 컴포넌트는 001 셸 확정 후 `frontend/src/features/{trade,wallet}/`.
- **근거**: 커밋된 `backend/` 트리 직접 확인, `specs/001-foundation/{plan,tasks}.md`.
- **기각한 대안**: rev1 방식(임시 스키마·포트 계층·임시 `common`·자체 Next.js 스캐폴드) — `V1` Flyway 충돌, 중복 클래스, ArchUnit 검사 사각, Vite 레포에 Next 스캐폴드.

---

## R-17 — 에러 HTTP 상태 정합 (rev2 신규)

- **결정**: 003은 커밋된 `backend.common.error.ErrorCode` enum의 상태 매핑을 따른다:

  | code | HTTP | retryable | 003 사용처 |
  | --- | --- | --- | --- |
  | `MARKET_CLOSED` | **409** | false | ~~preview/place 확정 시점 마감~~ → **2026-09-17 개정으로 003에서는 더 이상 던지지 않는다.** 마감 중에는 종가로 체결한다(spec FR-031). enum과 계약에는 남는다 — 009 리플레이가 "거래일 없는 주차"에 쓰고 있다 |
  | `INSUFFICIENT_CASH` | **409** | false | 총 출금액 > 가용현금 (FR-006) |
  | `INSUFFICIENT_QTY` | **409** | false | 매도 수량 > 보유 (FR-006) |
  | `FX_UNAVAILABLE` | **503** | true | 환율 성공값 전무 → 미국만 차단, 국내 정상 (Edge Case) |
  | `QUOTE_UNAVAILABLE` | **503** | true | 현재가 조회 실패 → 주문 버튼 비활성 (Edge Case) |
  | `UNAUTHENTICATED` | 401 | false | 비로그인 (FR-020) |
  | `NICKNAME_REQUIRED` | 403 | false | 닉네임 미확정 |
  | `VALIDATION` | 400 | false | 소수점 수량 등 |

- **정합 필요**: `specs/001-foundation/contracts/openapi.yaml`의 `previewOrder`·`placeOrder`가 `'422'`로 `MARKET_CLOSED`·`INSUFFICIENT_CASH`·`INSUFFICIENT_QTY`를 묶어 놨다 — `ErrorCode`(409)와 불일치. `OpenApiDiffTest`가 `/v3/api-docs`(컨트롤러 생성) ↔ `openapi.yaml`을 대조하므로 **둘이 어긋나면 빌드 실패**. → **계약을 코드에 맞춰 `422`→`409`로 정정**(001 계약 docs MR, 003 코드 MR과 분리).
- **`Costs` 라벨 갭**: 001 `Costs` 스키마는 `feeKrw`·`taxKrw`만(플랫). SC-011은 확인 다이얼로그에 `위탁수수료 0.015%`처럼 **요율 라벨**을 요구. → 프론트 `FeeBreakdown`이 `constants.md`/`TradingCostRates`에서 라벨을 조립(서버는 금액만 내려도 됨). 계약 변경 불필요, 또는 001 계약에 `FeeLine[]` 추가(선택).
- **근거**: 커밋된 `ErrorCode.java`, 001 `openapi.yaml` line ~358·391, `backend/src/test/.../contract/OpenApiDiffTest.java`.
- **기각한 대안**: 003이 `422`를 던지도록 `ErrorCode`에 상태 오버라이드 추가 — 001 소유 enum 의미 변경, `GlobalExceptionHandlerTest` 깨짐. 계약을 코드에 맞추는 게 최소 변경.

---

## 001 baseline 조율 — 실제 상태 (rev1 "001 미착수" 표 대체)

| 항목 | 상태 | 처리 |
| --- | --- | --- |
| 001 산출물(plan·tasks·data-model·schema.sql·openapi.yaml) | **존재·머지됨** `0f0cba0` | 로컬 경로 참조 |
| `orders` 3컬럼 스키마 반영 | **완료** (`V1__baseline.sql`) | 003 스키마 작업 없음. 001 `spec.md` Key Entities 산문만 `fee_krw`/`tax_krw` 미언급 → 001 docs MR 한 줄(비차단) |
| `AssetValuationService` 손익 분해 + `WalletController` | 001 T044·T054 **미착수** | 003 인수·완성. **★ 001 오너 승인** — 아니면 003 US4(지갑)가 001 US2 대기 |
| 001 엔티티/리포지토리에 도메인 메서드·쿼리 추가 | additive | 003 코드 MR + 001 오너 리뷰 |
| 001 openapi 주문 엔드포인트 `422` ↔ `ErrorCode` `409`/`503` | 계약 내부 불일치 | R-17. 계약 병합 docs MR |
| 프론트 프레임워크·셸 | 001 T002·US1·US3·US4 **미착수** | 003 백엔드 먼저. 프론트는 셸 확정 후 |
| 002 종목 상세 패널 슬롯·`saw` 상호작용 신호 | 002 미착수 | 프론트 목 신호 스텁, 백엔드는 저장만 |
| §14 요율 3주차 확정 | 근사치 | `TradingCostRates`가 §14만 읽어 무영향 |
| 컷인 이미지 4종 | 3주차 협의 | 레이어·판정 먼저 |
| `order.placed` 실제 프로듀서/컨슈머 | core no-op / 컨슈머 004 | 003은 포트 + no-op + `penguin.events.enabled=true` 게이트 프로듀서. 컨슈머 004 |
| 시장 캘린더·현재가 (007) | 목 `R__*` | 007 전까지 고정 |
