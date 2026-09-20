# Quickstart — 003-trading 검증 가이드 (rev2)

각 시나리오는 `spec.md`의 Independent Test를 실행 절차로 옮긴 것이다. **돈 경로**라 US1·US2·US4·US5의 검산과 NF-01은 자동 테스트가 선행되어야 한다(헌법 IX, `research.md` R-14). UI 절차는 이 문서로 대체 가능.

## 사전 준비

| 항목 | 값 |
| --- | --- |
| 프로파일 | `docker compose --profile core up` (postgres·redis·backend·frontend·nginx) |
| 스키마 | **작업 없음.** `V1__baseline.sql`(= `specs/001-foundation/schema.sql`, 커밋됨, Flyway V1)이 `orders.client_order_id`·`fee_krw`·`tax_krw`·`saw_*`·`fx_rate`, `position.avg_fx_rate` 전부 보유. `verifySchemaSync`가 SHA 대조 |
| 목 데이터 | `seed/R__002_calendar_fx.sql`(고정 `market_calendar` + 초기 환율) · `R__003_prices.sql`(일봉 → `SeedRunner`가 Redis `price:{mkt}:{code}` SET) · `R__006_users.sql`(`penguin1` US 포지션·주문 3건 등 — NF-01 픽스처 공유). `seed` 프로파일 |
| 계약 | `specs/001-foundation/contracts/openapi.yaml` (`getOrderPanel`·`previewOrder`·`placeOrder`·`listMyOrders`·`getWallet`). 목: `npx @stoplight/prism-cli mock specs/001-foundation/contracts/openapi.yaml`. 정합 2건은 [contracts/README.md](./contracts/README.md) |
| 상수 | [contracts/constants.md](./contracts/constants.md) — 요율은 `spec/plan.md §14`에서만, 코드는 `backend.common.config.TradingCostRates` |
| 로그인 | 001 구글 OAuth2 + 닉네임 → live 지갑 ₩10,000,000. `seed`의 `penguin1~3`(`mock-sub-1..3`)로도 가능 |
| 테스트 훅 | 시각·현재가·환율·장 개폐를 `core`에서 목 주입할 수 있어야 한다 (Redis `price:*` SET, `market_calendar` 행, `FxGate` 목) |

> **프론트 의존**: 001 셸(Vite→Next.js 15 교체 T002, `layout.tsx`·`Header`·`client.ts`·`LoginDialog`·`useRequireLogin`)과 `/wallet` 라우트가 아직 없다(001 US1·US3·US4 미착수). 003 프론트 시나리오는 001 셸 확정 후. 그 전에는 백엔드 API + 목 서버로 검증한다.

---

## 시나리오 1 — 장중에 바로 사고, 결과를 확인한다 (US1, P1)

**목표**: 국내 3주 매수 → 확인 다이얼로그 검산 → 확정 → 결과 다이얼로그.

1. 국내 장중(09:00–15:30), 가용현금 ₩10,000,000. 현재가 ₩71,200 종목, 수량 3.
2. 패널 `매수` → `POST /api/orders/preview` → `OrderPreview`:
   - `amountKrw` `3 × 71,200 = ₩213,600`
   - `feeKrw` `213,600 × 0.015% = ₩32` (HALF_UP)
   - `settleKrw` (총 출금액) `₩213,632`
   - `cashAfterKrw` `₩9,786,368`
   - `marketInfo` 국내 3줄. `fx` = null (환율 줄 없음).
   - `clientOrderId` 발급됨.
3. `TradeConfirmDialog`의 `매수` → `POST /api/orders` `{clientOrderId, companyId, side:"buy", qty:3, saw:{...}}` → `201 OrderResult`:
   - `cashAfterKrw` `₩9,786,368`, `qtyBefore:0 → qtyAfter:3`
   - `saw` 요청 그대로 → 화면 `뉴스 ✓ 차트 ✓ 거래량 ✓ 재무 ✗`
4. `확인` → 패널 가용현금·보유수량 갱신. `GET /api/wallet`의 `positions[]`에 3주.
5. `MAX` → `floor(9,786,368 / (71,200 × 1.00015)) = 137` (수수료 포함, R-05).
6. `취소` 케이스: 확인 다이얼로그 `취소` → 현금·보유수량 무변화 (SC-010).
7. 같은 `clientOrderId`로 `POST /api/orders` 재요청 → 체결 없이 `200` + 원래 `OrderResult` (R-02).

**기대**: SC-001(조작 4회, 0.5초/2초), SC-002(검산 100%), SC-007(중복 이중 체결 0), SC-010(직접 체결 0).

---

## 시나리오 2 — 미국 종목은 환율까지 체결에 들어간다 (US2, P1)

**목표**: 환율 1,300.5 고정, `$412.30 × 3주` 매수.

1. 미국 장중(22:30–05:00 KST), `FxGate.getUsdKrwRate().rate` = 1,300.5 고정.
2. `preview`:
   - `amountKrw` `412.30 × 3 × 1,300.5 = 1,608,588.045 → ₩1,608,588` (HALF_UP)
   - `feeKrw` `1,608,588 × 0.1% = ₩1,609`
   - `settleKrw` `₩1,610,197`
   - `fx.rate = 1300.5` (`적용 환율 1,300.5원`)
3. 확정 → `OrderResult.fx.rate = 1300.5`, `orders.fx_rate = 1300.5`. `GET /api/users/me/orders`의 그 주문 확인. 국내 주문은 `fx` = null (저장은 `fx_rate = 1`).
4. 세 지점(`order-panel.fx` · `preview.fx` · `OrderResult.fx`)의 값이 **같은 게이트 값** (US2 §4).
5. `FxGate`가 `stale:true`(마지막 성공값) → 미국 매수 체결 성공 + 다이얼로그에 `⚠ 환율 정보가 지연되고 있습니다`. 매매 안 막힘.
6. 환율 성공값 전무 → `preview`/`place` `503 FX_UNAVAILABLE` (미국만), 국내 정상 (Edge Case, R-17).

**기대**: SC-002(체결 환율 저장 100%), SC-008(원천 차단 시 매매 100%·경고 100%).

---

## 시나리오 3 — 장이 닫혀 있으면 종가로 산다 (US3, P2 · 2026-09-17 개정)

1. 시각 15:29:59(KST) → 국내 `order-panel.market.open = true`, `priceBasis = "live"`. 매수하면 현재가로 체결.
2. 15:30:00 → `open = false`, `priceBasis = "close"`. **버튼은 그대로 활성**이고 패널 안내는 `다음 개장 09:00 (한국시간)` 한 줄이다(`장 마감`·금액 없음). 같은 시각 미국 종목은 `다음 개장 22:30`. 확인 다이얼로그를 열면 `체결가는 그 시장의 마지막 종가입니다`가 있다.
3. 2의 상태에서 매수 확정 → 체결가가 그 시각 `GET /api/quotes/{id}`의 값과 **같다**. `orders.after_hours = true`.
4. 23:00 평일 → 미국 `open = true`(현재가 체결), 국내 `false`(종가 체결). 둘 다 매매된다.
5. 미국 서머타임 기간 날짜 → 개장 21:30·마감 04:00로 판정 (`market_calendar.open_at`/`close_at`가 흡수, 003이 계산 안 함).
6. 미국 공휴일 날짜 → 하루 종일 종가 체결, `nextOpenAt` = 다음 거래일.
7. 화면 열어 둔 채 개장 시각 도달 → 1분 이내에 종가 안내가 사라진다 (1분 폴링).
8. 확인 다이얼로그 떠 있는 동안 장 마감 → **거부하지 않는다.** 확정 시점 판정이 `close`로 바뀌어 종가로 체결되고, 결과 다이얼로그가 그 값을 보여 준다 (Edge Case).
9. 마감 중 현재가 계약 실패 → `503 QUOTE_UNAVAILABLE`, 버튼 비활성. 종가 체결은 값이 있을 때만 성립한다.
10. 금요일 마감 후 토요일 매수 → 금요일 종가로 체결되고, T+1 채점은 월요일 종가와 비교한다 (Edge Case, 004 FR-018).

**기대**: SC-003(닫힌 시장 체결 100%가 종가, 경계 1분 내 전환) · SC-013(마감 중 체결 표시 100%, 본 값 = 체결값).

---

## 시나리오 4 — 팔고, 보유 목록과 손익을 본다 (US4, P2)

> `GET /api/wallet` = `AssetValuationService.valuate()` 완성분(★ 001 오너). 미완이면 이 시나리오는 001 US2 이후.

1. 국내 종목 7주 보유, 현재가 ₩71,200. 4주 매도 확정:
   - `amountKrw` `₩284,800`, `feeKrw` `₩43`, `taxKrw`(증권거래세) `284,800 × 0.15% = ₩427`, `settleKrw`(총 입금액) `284,800 − 43 − 427 = ₩284,330`
   - `qtyBefore:7 → qtyAfter:3`, `cashAfterKrw` += ₩284,330. `positions[]`의 그 종목 `qty:3`.
2. 남은 3주 매도 → `position` 행 삭제, `positions[]`에서 사라짐.
3. 손익 분해: 미국 종목 `avg_fx_rate` 1,300 보유, 현재 환율 1,350, 현재가 = 평단:
   - `priceEffectKrw` `0`
   - `fxEffectKrw` `현재가(USD) × qty × (1,350 − 1,300)`
   - `pnlKrw` = `fxEffectKrw`, `priceEffectKrw + fxEffectKrw = pnlKrw` (±1원)
4. 국내 종목: `fxEffectKrw` 0, 달러 병기 없음.
5. `GET /api/wallet.totalAssetKrw` = 헤더(001)·랭킹(004) 값과 동일 (NF-01).

**기대**: SC-004(주가+환율 = 총 손익, ±1원, 비용 도입 후에도 불변).

---

## 시나리오 5 — 확정 전에 비용과 기본 정보를 본다 (US5, P2)

1. 국내 매도 확인 다이얼로그 → 위탁수수료·증권거래세 2줄 + `settleKrw`. 매수엔 세금 줄 없음.
2. 미국 매수 확인 → 위탁수수료 1줄 + `적용 환율` + 미국 `marketInfo` 3줄.
3. 미국 4주 매도, 평단 $350·평균 체결 환율 1,300, 현재가 $412.30·환율 1,300.5:
   - `amountKrw` `412.30 × 4 × 1,300.5 = ₩2,144,785` (HALF_UP)
   - `feeKrw` `₩2,145`, `taxKrw`(SEC) `2,144,785 × 0.00278% = ₩60`
   - `settleKrw` `₩2,142,580`
   - `capitalGains`: `gainKrw` `2,142,580 − (350 × 4 × 1,300) = ₩322,580`, `taxKrw` `322,580 × 22% ≈ ₩70,968`, `notes` 3줄
4. 확정 → `cashAfterKrw`는 `settleKrw ₩2,142,580`만큼만 증가. `capitalGains.taxKrw`는 어디에도 차감 안 됨.
5. `capitalGains.gainKrw ≤ 0`인 매도 → `taxKrw: null` → 화면 `해당 없음 (손실 매도)`.
6. `취소`/바깥 클릭 → 현금·보유수량·주문 기록 모두 그대로.

**기대**: SC-002·SC-011(비용 항목 누락 0), SC-012(양도소득세 잔고 반영 0건).

---

## 시나리오 6 — 컷인 연출 (US6, P3)

1. 계정의 첫 매수 체결 → `OrderResult.cutIn = { key: "welcome" }` → `TradeResultDialog`와 동시에 `CutInLayer` 슬라이드 인, 1.2초 후 자동 퇴장.
2. 컷인 표시 중 `확인` 클릭 → 정상 동작 (`pointer-events:none`). 컷인 클릭 → 즉시 제거.
3. 조건 미충족 체결 → `cutIn = null`, 다이얼로그만.
4. 이미지 키에 해당하는 파일 제거 → 다이얼로그만 정상, 오류 없음 (FR-018).
5. 조건 둘 이상 동시 충족(첫 매수 + 한 종목 80%↑) → `cutIn` 1개 (우선순위 ①→⑧).
6. 확인 다이얼로그(`TradeConfirmDialog`) → 컷인 안 뜸.

**기대**: SC-006(확인 버튼 클릭 실패 0, 이미지 전부 제거해도 체결 100%).

---

## NF-01 — 환율 일관성 (비용 반영, 머지 차단 게이트)

`spec.md` FR-028·SC-012. **비용 도입 후에도** 성립해야 한다. 001 `Nf01FxConsistencyIT`(T050)와 **같은 `seed/R__006_users.sql` 픽스처**.

`NfConsistencyIT` (Testcontainers):

1. `penguin1`(국내 + 미국 종목) 기준으로 매수(수수료·세금 실제 차감). 환율 고정.
2. 같은 기준 시각에:
   - `GET /api/wallet.totalAssetKrw`
   - `AssetValuationService.valuate(walletId).totalAssetKrw` (= `ranking:live` ZSET 스코어, 004 재계산과 같은 함수 — 001 R-05)
3. **원 단위까지 동일** assert. 정의(001 FR-026): `현금 + Σ(수량 × 현재가 × 환율)`. 비용은 이미 `cash_krw`에서 빠져 정의 무변경.
4. 환율 변경 → 다시 동일 assert.

CI 필수. 실패 시 머지 금지 (헌법 IX, 008 FR-016).

---

## 검산식 요약 (`TradingCostTest` 케이스)

| 케이스 | 입력 | 기대 |
| --- | --- | --- |
| 국내 매수 3주 | ₩71,200 × 3 | 금액 213,600 / 수수료 32 / 출금 213,632 |
| 미국 매수 3주 | $412.30 × 3 @ 1,300.5 | 금액 1,608,588 / 수수료 1,609 / 출금 1,610,197 |
| 국내 매도 4주 | ₩71,200 × 4 | 금액 284,800 / 수수료 43 / 거래세 427 / 입금 284,330 |
| 미국 매도 4주 | $412.30 × 4 @ 1,300.5 | 금액 2,144,785 / 수수료 2,145 / SEC 60 / 입금 2,142,580 |
| 양도차익 (위 매도) | 평단 $350 @ 1,300 | 차익 322,580 / 세액 ≈ 70,968 (표시 전용) |

모든 항목 `BigDecimal` + `HALF_UP` 원 단위. 최소 수수료 없음.

**완료 판정**: US1~US6 + NF-01 + 검산 케이스가 전부 통과하고 `./gradlew check`(`OpenApiDiffTest`·`ConstitutionArchTest` 포함)가 녹색이면, 004(랭킹·채점)가 003의 주문 기록 위에서 착수 가능.
