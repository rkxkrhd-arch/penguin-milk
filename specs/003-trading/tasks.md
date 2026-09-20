---
description: "Task list for 003-trading implementation (rev2 — 001 baseline 위, analyze 2026-08-31 반영)"
---

# Tasks: 펭귄밀크 실시간 모의투자 (003-trading)

**Input**: Design documents from `specs/003-trading/` (rev2)
**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/README.md](./contracts/README.md), [contracts/constants.md](./contracts/constants.md), [quickstart.md](./quickstart.md)

**Tests**: 포함한다. 돈 경로 스펙이라 헌법 IX·`checklists/requirements.md` Notes가 **테스트 선행**을 요구한다 — FR-001·005·006·013·014·025·026·028 (`research.md` R-14).

**Organization**: 사용자 스토리(US1~US6)별 그룹. 각 스토리는 독립 구현·독립 테스트 가능.

**analyze 반영 (2026-08-31)**: F1(T016 조건 로직) · F6(T039 `valuate()` 직접) · C1(T007·T008 Foundational 돈 경로 테스트 선행) · F2(T029·T055·T070 `OpenApiDiffTest` 정합) · U1(Kafka 게이트 = `penguin.events.enabled` 프로퍼티 단일) · C2(T033·T029 비로그인 게이팅). A1(`AssetValuationService` 인수)은 **미해결 — 001 오너 결정 대기** (T054·T055).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 병렬 가능 (다른 파일, 미완 태스크 의존 없음)
- **[Story]**: US1~US6 (Setup·Foundational·Polish은 라벨 없음)
- 모든 태스크에 정확한 파일 경로. **★** = 001 소유 파일 additive 변경 → 001 오너 리뷰

## Path Conventions (plan.md rev2 — 001 baseline)

- Backend: `backend/src/main/java/com/penguinmilk/backend/{order,wallet,common/config,fx,quote,market,company}/`, 테스트 `backend/src/test/java/com/penguinmilk/backend/order/` (일부 `.../wallet/`)
- Frontend: `frontend/src/features/{trade,wallet}/` — **001 셸 확정 후** (Vite→Next.js 15 교체 T002, `layout.tsx`·`Header`·`client.ts`·`LoginDialog`·`useRequireLogin`가 001 US1·US3·US4). 그 전까지는 목 서버로 컴포넌트만
- 스키마 변경 없음 · 새 seed 파일 없음 (`V1__baseline.sql`·`seed/R__*` 재사용)

## 외부 의존 (태스크 아님, 조율 사항 — `research.md` R-16)

| 의존 | 상태 | 처리 |
| --- | --- | --- |
| 001 스키마·엔티티·`FxGate`·`QuoteService`·`MarketCalendarRepository`·`ErrorCode`·seed | **머지됨** (`0f0cba0`) | 재사용. `V1__baseline.sql`이 `orders`·`position`·`wallet` 전부 보유 |
| 001 `AssetValuationService` 손익 분해 완성 + `WalletController` (001 T044·T054) | **001이 완료** (2026-09-01 `dev`) | **★ A1 종료 — 인수 불필요.** T054는 001 산출물로 충족, T050·T055는 003이 검산 테스트만 더했다 |
| 001 프론트 프레임워크(Next.js 15)·셸 (001 T002·US1·US3·US4) | **부분 도착** | `Header`·`useAuth`·`useWallet`·`invalidateAfterTrade`·`lib/format`·`StaleFxBadge` 있음. `useRequireLogin`·`LoginDialog`는 아직 — `AUTH_REQUIRED_EVENT` 직접 dispatch로 우회 중 |
| 001 `openapi.yaml` 주문 엔드포인트 `422` ↔ `ErrorCode` `409`/`503` | 계약 내부 불일치 | T074 — 001 계약 docs MR (`422`→`409`), 코드 MR과 분리 |
| 002 종목 상세 패널 슬롯·`saw`(뉴스·차트·거래량·재무) 상호작용 신호 | 미착수 | 프론트 `saw` 판정은 목 신호. 백엔드는 받은 값 저장만 |
| 007 시장 캘린더·실시세 | 미착수 | `seed/R__002_calendar_fx.sql`·`R__003_prices.sql` 고정 데이터 |
| `spec/plan.md §14` 요율 3주차 확정 | 근사치 | `TradingCostRates`가 §14만 읽어 값 변경이 코드 무영향 |
| 컷인 이미지 4종 (D0 #6) | 3주차 협의 | T064·레이어·판정 먼저, 이미지 나중 |
| `order.placed` 실제 컨슈머 (통계·랭킹) | — | **004 소관.** 003은 프로듀서(포트 + no-op + 프로퍼티 게이트)까지 |

---

## 진행 상태 (2026-09-02, /speckit-implement)

**백엔드 US1~US6 · 프론트 거래 플로우 · Polish 1·2차 — 완료. ★ A1 해제됨(아래).
주문 패널도 종목 상세에 붙었다(T079).
데스크톱·모바일 모두 주문 진입점이 섰다(T079·T081).
**남은 003 코드 작업은 없다** — T056(성적표)만 T074 계약 정합 뒤로 남고, 나머지는 승인·자격증명·설정·문서다:
T056(T074 대기) · T072(Jenkins는 이미 게이트, GitLab 머지 설정 확인만) · T073(로그인 이후 런타임 — OAuth 자격증명) · T074(001 오너 승인) · T075(docs).**

### ★ A1 종료 (2026-09-01 `dev`, 001 global-shell 머지)

003이 인수하려던 것을 **001이 직접 내놨다.** 승인 대기는 더 이상 없다:

| 대기 항목 | 지금 |
| --- | --- |
| `AssetValuationService` 손익 분해 (T054) | **001 완료** — `pnlKrw`·`pnlPct`·`priceEffectKrw`·`fxEffectKrw`·`cashRatioPct`·`positions[]`(`weightPct` 포함). 총 손익을 먼저 반올림하고 환율 효과가 잔차를 흡수하는 규칙까지 |
| `WalletController GET /api/wallet` (T055) | **001 완료** — `WalletService`가 live 지갑을 찾아 `valuate()`에 넘긴다 |
| `AssetValuationTest` (T050) | **001이 대부분 작성** — 국내 환율 1·분해 항등식·잔차 반례·`cashRatioPct`. 003이 `weightPct`와 국내 `fxEffectKrw = 0`을 더했다 |
| 프론트 셸 | `Header`·`useAuth`·`useWallet`·`invalidateAfterTrade`·`lib/format`·`StaleFxBadge` 도착. `useRequireLogin`·`LoginDialog`는 여전히 없음(`AUTH_REQUIRED_EVENT` 우회 유지) |

### 2026-09-02 13회차 — 처리량·이벤트 계약 (T071)

- **시간 단언을 쓰지 않았다.** "N초 안에"는 CI 머신 사정에 따라 흔들리고 정작 회귀(발행이 응답 안으로 들어오거나 체결이 비동기로 바뀌는 것)는 못 잡는다. 대신 구조를 고정했다.
- `OrderThroughputIT` 4건 — ① 체결 결과가 **같은 응답**에 담긴다(202+폴링이 아님, FR-009) ② 이벤트가 **이미 쓰인 주문**의 id·금액·체결시각을 들고 있다(= 발행이 INSERT 뒤다, T032) ③ **재도착(멱등 200)은 재발행하지 않는다** — 004 컨슈머가 같은 체결을 두 번 세면 랭킹이 틀어진다 ④ 20건 연속 체결 뒤 지갑·포지션·패널이 마지막 응답과 일치(SC-009).
  - 발행 관찰은 `@TestConfiguration` + `@Primary`로 **기록용 프로듀서**를 끼워 한다(core 기본은 no-op이라 아무것도 안 남는다).
- `OrderPlacedProducerTest` 3건(신규, 컨테이너 불필요) — Kafka `send` 실패를 **삼킨다**(체결은 이미 커밋됐으므로 예외를 올리면 성사된 거래에 실패 응답을 준다) · 파티션 키가 `userId`다(유저별 순서가 뒤집히면 잔고 재계산이 틀어진다) · no-op은 조용히 통과.
- 🐛 **테스트 인프라의 지뢰 하나를 밟고 고쳤다** — 첫 실행에서 `WithdrawCascadeIT` 7건이 `FlywaySqlException → PSQLException`으로 죽었다. 제 테스트가 아니라 **커넥션 고갈**이었다: 컨테이너 postgres는 하나(`max_connections` 100)인데 Spring 컨텍스트는 여럿이고(`@SpyBean`·`@TestConfiguration`·프로퍼티가 하나만 달라도 갈린다) 컨텍스트마다 Hikari가 **10커넥션**을 잡는다. 로그의 `HikariPool-10`이 이미 한계선이었고 이번 회차가 11번째 컨텍스트를 만들며 넘겼다.
  - `PostgresRedisContainers`(003이 T032에서 만든 공용 베이스)에 풀 상한 4·최소 유휴 1을 걸었다. 테스트는 컨텍스트 안에서 순차로 도니 10이 필요 없다. 재실행에서 `HikariPool-11`이 정상으로 찍혔다 — 11 × 4 = 44.
  - ⚠️ **모든 팀의 테스트가 지나는 파일**이다. 동시 경합을 스레드로 태우는 테스트가 생기면 이 수를 올려야 한다.
- ✅ **`./gradlew check` 통과** (2026-09-02, 사용자 실행) — `BUILD SUCCESSFUL in 52s`. 프론트 변경 없음.

### 2026-09-02 12회차 — 모바일 주문 진입 (T081·T082)

- **T081** — `MobileOrderBar` 신규. `lg:` 미만에서 하단 72px 고정 바(현재가 + 매도/매수) → 탭하면 `OrderPanel`이 바텀시트로 올라온다. 스펙이 세로 스택 맨 아래 배치를 기각한 이유가 그대로다(모바일에서 주문이 첫 화면 두 화면 아래 y≈1700에 놓인다).
  - `DialogShell`이 모바일에서 **풀 바텀시트**가 된다(`items-end`·`rounded-t-3xl`·핸들·`max-h-[90dvh]`, §8 S7). `sm:` 이상은 기존 가운데 카드 그대로. 확인·결과 다이얼로그가 자동으로 같이 바뀐다 — 비용 9줄 + 양도소득세 3줄이 390px 축소 카드에 안 들어간다는 게 스펙의 근거다.
  - `OrderPanel`에 `initialSide` — 바의 `매도`가 매수 상태로 열리면 **돈이 반대로 움직이는 자리**라 그냥 불편한 정도가 아니다. 토글에 `aria-pressed`도 붙였다(§6 — 배경색만으로 선택을 알리지 않는다).
  - 테스트 5건(`MobileOrderBar.test.tsx`) — 현재가 원화 주/달러 보조, 탭 전 시트 없음, 매도/매수가 각각 그 상태로 열림, ESC로 닫히고 그동안 주문 요청 0건. 목의 `api.post`는 **일부러 던지게** 뒀다(실수로 나가면 조용히 통과하지 않게).
- **T082 — §4 위반 정리.** `OrderPanel`이 `api.get`을 직접 부르고 있었다(dev의 병렬 작업도 같은 형태였다). T081로 소비자가 둘이 되면서 `useOrderPanel`(`lib/trade.ts`)로 모았다. 002의 `lib/stocks.ts`·001의 `lib/fx.ts`와 같은 자리다.
- ✅ **프론트 3종 통과** (2026-09-02, 사용자 실행) — `next build`·`eslint` 통과, **vitest 73건(10파일)**. `/stocks/[companyId]` 7.74 → 8.19 kB(모바일 바 몫). 백엔드 변경 없음.

### 2026-09-02 11회차 — 주문 패널 마운트 + 달러 병기 (T079·T080)

- **T079 — 8회차부터 미마운트였던 주문 패널이 화면에 붙었다.** 002가 `StockDetailShell`의 `lg:` 우측 열(`aside` 320px)을 비워 두고 "003이 붙인다"고 명시해 둔 자리다. 패널은 `GET /api/companies/{id}/order-panel`을 스스로 부르므로 002가 넘길 props가 없다.
  - `StockDetailShell.test.tsx` 2건 신규 — **패널이 실제로 조회했는지**(`routes.called`)로 마운트를 고정한다. 렌더 글자만 보면 `<OrderPanel/>`이 빠져도 통과할 수 있다(AGENTS.md §9).
  - ⚠️ **모바일은 아직 진입점이 없다** — `aside`가 `hidden lg:block`이다. 하단 CTA 바 → 바텀시트는 T081로 등록. 002가 `pb-[72px]`로 자리는 이미 비워 뒀다.
- **T080 `DualCurrency`** — `AGENTS.md §5`가 003 몫으로 예고한 병기 컴포넌트. `OrderPanel` 예상 금액(원화 `text-2xl` + 달러 `text-sm`)이 쓴다. 숫자에 `num` 유틸이 빠져 있던 것도 여기서 함께 고쳐졌다(§2).
  - **지갑 보유 목록에는 일부러 안 썼다** — 그 행의 달러는 평가액이 아니라 현재가다. 같은 금액의 두 표기가 아닌 것을 병기 컴포넌트로 묶으면 `₩1,608,588 = $412.30`으로 읽힌다. `현재가` 라벨을 붙이는 쪽을 골랐다.
- ⚠️ **002와 정면으로 부딪힌 단언 하나**(rebase 중 발견) — 002가 `StockDetailShell.test.tsx`(같은 회차에 신규 작성)에 `expect(routes.called.some(p => p.includes("order-panel"))).toBe(false)`를 넣어 뒀다(FR-025 "002는 주문 패널을 호출하지 않는다"). **T079 마운트로 이 단언이 거짓이 됐다** — 호출은 생겼지만 부르는 주체는 002 코드가 아니라 패널 자신이다. 002의 나머지 단언(환율 단일 통과·시세 직접 조회 금지)은 그대로 두고 그 한 줄만 바꾸면서 이유를 주석으로 남겼다. **002 오너 리뷰 대상.**
  - 테스트 픽스처에서 패널 현재가를 헤더($205.8345)와 **일부러 다르게**($200) 뒀다. 같게 두면 헤더의 `₩284,916`·`$205.83`이 패널 예상 금액과 글자까지 같아져 002의 `getByText`가 "요소가 둘"로 터진다.
- ✅ **프론트 3종 통과** (2026-09-02, 사용자 실행) — `next build`·`eslint` 통과, **vitest 32건(5파일)**. 백엔드 변경 없음. ⏳ 002 작업 rebase 후 재검증 필요.
  - 📌 **`/stocks/[companyId]` 814 B → 6.03 kB**(First Load 120 kB). 마운트 전 133 B → 002 셸 814 B → 주문 패널까지 6.03 kB. 번들 크기가 마운트 여부를 그대로 드러낸다.

### 2026-09-02 10회차 — A1 해제분 회수 + 지갑 화면 (T050·T055·T057 · T038·T051 잔여 · T076~T078)

- **백엔드는 테스트만** — 001이 낸 구현을 003의 요구사항으로 못박는 회차다.
  - `AssetValuationTest` +1 (★ 001 소유) — 포지션 `weightPct`가 **총자산 대비**(주식 평가액 대비가 아니라)이고 비중 합 + 현금 비중 = 100%, 국내 포지션 `fxEffectKrw = 0`. 분모가 총자산인 것은 US6 ⑧ 컷인이 같은 정의를 쓰기 때문이다(T065).
  - `NfConsistencyIT` +1 (F6) — `GET /api/wallet`의 `totalAssetKrw`·`cashKrw`·`stockKrw`·`pnlKrw`가 `valuate()`와 같고, 응답 안에서 `priceEffect + fxEffect = pnl`. **엔드포인트와 함수가 갈라지면 헤더·지갑·랭킹이 다른 자산을 보인다.**
  - `OrderServiceIT` +2 — **T038 잔여**: 고시가 지연(`fx.stale=true`)이어도 미국 매수가 **체결된다**(막는 것은 `FX_UNAVAILABLE`뿐). 지연 상황은 8/28 고시만 남기고 US 장중(KST 9/1 01:00)으로 맞춰 만든다 — 나이가 아니라 "직전 영업일 고시인가"가 기준(R-04). **T051 잔여**: 전량 매도 후 재매수 시 평단이 새 가격으로 재누적(같은 PK delete→insert 경로).
- **프론트**:
  - `features/wallet/WalletCard.tsx` **신규** (T057) — 총 평가자산·손익(금액·%)·**환율 효과 별도 행**·현금/주식 비율 바·보유 목록(미국만 달러 병기). 숫자는 전부 `GET /api/wallet` 하나에서 온다(헌법 III — 프론트는 더하지도 나누지도 않는다). `app/wallet/page.tsx`에 **마운트 한 줄**(★ 001 소유 라우트).
  - **T076 체결 후 무효화 배선** — 001이 003용으로 만들어 둔 `invalidateAfterTrade`(`lib/queryKeys.ts`)를 **아무도 부르지 않고 있었다.** 체결해도 헤더 총 평가자산·랭킹·성적표가 옛 값으로 남는 상태였다. `useOrderFlow.confirm()` 성공 직후 호출하도록 배선하고, `OrderPanel`의 수동 fetch+`setInterval`을 `useQuery(qk.companyOrderPanel)`로 바꿔 같은 무효화에 딸려 오게 했다(폴링 60초는 개장 전환용으로 유지).
  - **T077 표기 단일화** — `features/trade/format.ts`의 원화·시각 포맷을 001 `lib/format`에 위임하고(같은 숫자가 헤더와 다이얼로그에서 다르게 보이면 안 된다), 환율은 `formatRate`(`₩1,384.20`)로, 손으로 쓴 `⚠ 환율 정보가 지연되고 있습니다`는 001 `StaleFxBadge`로 교체.
  - **T078 `WalletCard` 컴포넌트 테스트 4건** — CI가 이제 `pnpm test`/`pnpm lint`를 돈다(`Jenkinsfile` test 스테이지). 003 프론트에 테스트가 하나도 없던 상태를 여기서 끊는다.
- 🐛 **린트 게이트가 이번에 처음 켜졌다** — 001 셸이 `eslint.config.mjs`(eslint-config-next 16)를 들여오면서 `next build`가 실제로 린트를 돈다. 8회차 빌드가 통과했던 건 그때 ESLint 설정이 없어 린트가 통째로 스킵됐기 때문이고, 그 사이 003 프론트 3곳이 **React Compiler 규칙에 걸려 있었다**:
  - `CutInLayer`·`DialogShell` — `react-hooks/set-state-in-effect`. 전자는 상태를 `gone`(boolean)에서 **`dismissedKey`(어느 컷인을 끝냈는지)**로 바꿔 리셋 자체를 없앴고, 후자는 포털 대상 조회를 `useSyncExternalStore`로 옮겼다(001 `Header`가 `window.location.search`에 쓰는 것과 같은 패턴).
  - `useOrderFlow` — `react-hooks/preserve-manual-memoization`. `useCallback` 의존성을 `user?.id`로 좁게 쓰면 컴파일러 추론(`user`)과 어긋나 최적화가 꺼진다.
- ✅ **`./gradlew check` 통과** (2026-09-02, 사용자 실행) — `BUILD SUCCESSFUL in 1m 32s`. 신규 4건(`weightPct`·`GET /api/wallet` 대조·`fx.stale` 체결·재매수 재누적) + 기존 전부 초록. **재매수 테스트가 통과했다는 건 전량 매도(delete) 후 같은 PK INSERT가 실제로 성립한다는 뜻**이다(5회차 보류 사유 해소).
- ⚠️ **같은 문제를 dev가 먼저 고쳤다** — 브랜치를 푸시한 뒤 `origin/dev`(`5df10fd`)를 머지하니 `CutInLayer`·`DialogShell`·`OrderPanel` 3파일이 충돌했다. 누군가 병렬로 같은 린트 문제를 풀고 **`frontend/AGENTS.md`(프론트 구현 규칙)**까지 새로 넣어 둔 상태였다. 해결 방침:
  - `DialogShell`·`OrderPanel` — **dev 채택.** 특히 `invalidateAfterTrade`를 dev는 `OrderPanel`이 `onExecuted`로 넘긴다. 003이 `useOrderFlow` 안에서도 부르고 있었으므로 **그쪽을 걷어냈다** — 안 그러면 체결마다 두 번 무효화된다(소유자는 하나, AGENTS.md §4).
  - `CutInLayer` — 상태 하나(`dismissedKey`)로 합친 이번 판을 남겼다. dev의 `gone`+`seenKey` 두 상태와 **동작은 같고** 리셋 코드가 사라진다. 코드에 근거를 주석으로 남겼으니 리뷰에서 되돌려도 된다.
  - `WalletCard`는 §3 스켈레톤(`bg-line-faint/30`), 테스트는 §9("렌더 결과가 아니라 일어난 일을 단언")에 맞춰 `routes.called`로 **비로그인 시 `/api/wallet`을 부르지 않는다**를 단언하도록 고쳤다.
- 📌 **AGENTS.md §5 미준수 2건 — 오너 판단 요청**(고치기 전에 알린다는 그 문서 규칙대로 보고만 한다):
  - 퍼센트 포맷 `pct()`가 003 `features/trade/format.ts`에 있다. §5는 "화면 숫자는 전부 `@/lib/format`을 지난다"인데 그 표에 퍼센트가 없다 → `formatPct`를 001 `lib/format`으로 올릴지 결정 필요.
  - §5가 "달러 병기는 003이 만들 `DualCurrency`가 맡는다"고 예고하는데 아직 없다. `WalletCard` 보유 목록과 `OrderPanel` 예상 금액이 각자 병기 중 → T080.
- ✅ **머지 후 재검증 통과** (2026-09-02) — `./gradlew check` `BUILD SUCCESSFUL in 50s`(dev의 `SecurityConfig`·`application.yml`·`AuthController`·`WithdrawalService` 변경과 003 테스트가 부딪히지 않는다), 프론트 `next build`·`eslint` 통과 + **vitest 30건**(dev가 들여온 `client.test`·`AreaState.test` 포함 4파일).
- ✅ **프론트 3종 통과** (2026-09-02, 사용자 실행, 머지 전 시점) — `next build` `✓ Compiled successfully` + 린트 통과, `vitest run` **17건 전부 통과**(`Header` 13 + `WalletCard` 4), `eslint .` 무출력.
  - 📌 **`/wallet`이 3.64 kB / First Load 115 kB로 잡혔다** — 8회차에 `/stocks/[companyId]`가 135 B였던 것과 대비된다. 번들에 들어갔다는 건 **실제로 마운트됐다**는 뜻이고, 003 프론트에서 처음으로 화면이 붙은 라우트다. `/stocks/[companyId]`는 여전히 133 B — T079(002 조율) 전까지 주문 패널은 아무도 import하지 않는다.

### 2026-09-01 9회차 — Phase 9 Polish 1차 (T068·T069·T070)

- 🐛 **실제 버그 1건 발견·수정** — Jackson 기본값 `ACCEPT_FLOAT_AS_INT`가 켜져 있어 `qty: 1.5`가 거부되지 않고 **`1`로 잘려 체결**되고 있었다. spec Edge Case("소수점 수량 거부 `400 VALIDATION`")와 `PreviewRequest` javadoc이 이미 거부를 전제하고 있었으나 실제로는 통과. ★ 001 소유 `application.yml`에 `spring.jackson.deserialization.accept-float-as-int: false` 1건 추가로 해결 — **001 오너 리뷰 대상**.
- **신규 테스트**:
  - `OrderEdgeCaseIT` 5건 — 현재가 결측 `503`(+`retryable`), 소수점 수량 `400`(+현금 불변), `qty` 0·음수 `400`, 현재가 0 매도 `400`, 원 단위 미만 수수료 `₩0`·차감 0.
  - `TradingCostRatesGuardTest` 2건 — `src/main` 전체(`.java`·`.yml`·`.sql`…)에서 §14 요율 리터럴이 `TradingCostRates` 밖에 없는지 + 가드 목록이 상수 파일과 동기인지. 현재 리터럴은 상수 파일에만 존재.
- **T070은 확인만** — ArchUnit·OpenApiDiff 모두 초록. 다만 주문 엔드포인트가 `OWNED`에 없어 200 스키마 딥 대조는 여전히 미적용, `CompanyRef`/`CompanyRef_1` 분리도 그대로 → **T074 계약 정합과 묶어 처리**.
- ✅ **`./gradlew check` 통과** (2026-09-01, 사용자 실행) — `BUILD SUCCESSFUL in 54s`. 소수점 수량 `400` 테스트가 통과한다는 건 `accept-float-as-int: false`가 실제로 먹었다는 뜻이고, 기존 테스트(US1~US6)도 전부 무영향.

### 2026-09-01 8회차 — 003 프론트 1차: 주문 플로우 (T006·T033–T036·T044·T048·T062·T066·T067)

- **001 셸은 부분만 들어왔다** — `api/client.ts`(`apiFetch`·`ApiError`·`AUTH_REQUIRED_EVENT`·CSRF), `api/schema.d.ts`(계약 생성 타입), 라우트 6개, `layout.tsx`(슬롯 + z-index 스케일), `globals.css`(Tailwind v4 `@theme` 토큰). **`useRequireLogin`·`LoginDialog`·`Header`·`features/`는 아직 없다.**
- **신규 8파일** (`frontend/src/features/trade/`):
  - `format.ts` — `won`·`usd`·`price`·`pct`·`hhmmKst`(미국 종목도 한국시간 표기)
  - `FeeBreakdown.tsx` (T006) · `DialogShell.tsx`(`#dialog-root` 포털·바깥클릭/ESC)
  - `useOrderFlow.ts` (T036) · `OrderPanel.tsx` (T033·T048)
  - `TradeConfirmDialog.tsx` (T034·T044·T062) · `TradeResultDialog.tsx` (T035·T044) · `CutInLayer.tsx` (T066·T067)
- **001 공백을 메운 방식**: `useRequireLogin`이 없어 `client.ts`가 정의한 `AUTH_REQUIRED_EVENT`를 직접 dispatch한다(001 `LoginDialog`가 구독하기로 된 그 이벤트). 001이 훅을 내놓으면 `OrderPanel.submit()` 한 줄만 갈아끼우면 된다.
- **미마운트** — `OrderPanel`을 `app/stocks/[companyId]/page.tsx`에 붙이지 않았다. 그 페이지는 **002 소유**라 조율 필요. 붙이는 건 `<OrderPanel companyId={Number(companyId)} />` 한 줄.
- **`saw`는 목** — 002가 상세 화면 상호작용 신호를 넘겨줄 때까지 `OrderPanel`의 `saw` prop 기본값이 전부 `false`(R-12).
- ✅ **`pnpm build` 통과** (2026-09-01, 사용자 실행 — `npx pnpm@11.10.0`, PATH에 pnpm 없음) — `next build` `✓ Compiled successfully` + `Linting and checking validity of types` 통과. tsconfig `include`가 `**/*.tsx`라 마운트 안 된 파일도 전부 타입 검사된다.
- ⚠️ **런타임 미검증** — 빌드 라우트 표에서 `/stocks/[companyId]`가 135 B다. 아무도 import하지 않아 번들에 없다는 뜻. **타입만 맞춰진 상태**이고 실제 렌더·클릭·API 왕복은 마운트 후 `pnpm dev`로 확인해야 한다.

#### 📌 002 담당자 인수인계 — `OrderPanel` 마운트

003은 `app/stocks/[companyId]/page.tsx`(**002 소유**)를 건드리지 않았다(2026-09-01 오너 합의). 종목 상세를 채울 때 아래 한 줄을 원하는 자리에 넣으면 주문 패널이 붙는다:

```tsx
import { OrderPanel } from "@/features/trade/OrderPanel";

<OrderPanel companyId={Number(companyId)} />
```

- `OrderPanel`은 `"use client"`다. 서버 컴포넌트인 페이지 안에 그대로 넣어도 된다.
- 패널이 필요한 데이터(`market`·`quote`·`fx`·`cashKrw`·`holdingQty`·`maxBuyQty`)는 **자기가 `GET /api/companies/{id}/order-panel`로 가져온다** — 002가 props로 넘길 것이 없다.
- 확인·결과 다이얼로그와 컷인 층은 패널이 알아서 띄운다(`#dialog-root` 포털).
- **`saw` prop**(선택) — 이번 방문에서 사용자가 실제로 본 정보 4항목 `{news, chart, volume, fin}`. 002가 상세 화면 상호작용을 추적하면 넘겨 달라. 안 넘기면 전부 `false`로 저장된다(FR-007, R-12).
- 로그인 유도는 `AUTH_REQUIRED_EVENT`로 위임한다 — 001 `LoginDialog`가 구독하면 그대로 동작한다.

### 2026-09-01 7회차 — Phase 8 US6 컷인 백엔드 (T063–T065)

- **구현**:
  - `CutInRule.decide(Context)` — 순수 함수. `Context(sell, firstBuy, fiveDayChangePct, realizedGainPct, holdingWeightPct)` → 우선순위(①→⑧) 최상 1개 또는 `null`. 임계값 `-5` / `+10` / `80`은 이 클래스 상수(constants.md §4). `null` 필드 = 데이터 없음 → 불충족.
  - `OrderService.decideCutIn(...)` — ① `orderRepository.countByUserId == 1`(체결 직후) ② `DailyPriceRepository.findRecent(companyId, 6)`의 처음↔끝 등락률 ④ 체결가 vs `Placed.avgPriceLocalBefore` ⑧ `평가액 / valuate().totalAssetKrw × 100`. 전체를 `try/catch(RuntimeException)`으로 감싸 **판정 실패가 체결을 건드리지 않게**(FR-018).
  - `OrderPlacement.Placed` +`avgPriceLocalBefore` — `addBuy`가 평단을 바꾸기 전·전량 매도로 행이 지워지기 전에 붙잡는다.
- **테스트**: `CutInRuleTest` 12건(4조건 × 경계·적용대상, 우선순위 3케이스, 결측·평범한 거래 `null`, `AT_PLACEMENT` 구성), `OrderServiceIT` +2(④ 익절 매도 시 `take_profit`, 평범한 매도는 `null`) 및 기존 `preview_then_confirm_executes_atomically`가 이제 ① `welcome`을 assert(penguin2의 계정 첫 주문).
- ⚠️ **"같은 조건 하루 1회" 미구현** — 표시 이력 저장 위치가 미정(헌법 V로 전용 테이블 기각, 헌법 VI로 `backend.order`의 Redis 직접 접근 금지). **오너 결정 필요.** 그전까지 조건 충족 시 매번 발동 — 연출 과다일 뿐 체결·잔고 무영향.
- ⑧은 ★ A1(T054 `weightPct`) 없이 `valuate().totalAssetKrw`로 직접 계산해 **A1 비차단**.
- ✅ **`./gradlew check` 통과** (2026-09-01, 사용자 실행) — `BUILD SUCCESSFUL in 51s`. `CutInRuleTest` 12건 + `OrderServiceIT` 컷인 2건 + ① `welcome` assert 변경분 포함 전부 초록.

### 2026-09-01 6회차 — Phase 7 US5 백엔드 (T058–T061)

- **US5 비용 줄은 US4가 이미 선반영** — `OrderService.feeLines(side, us, fee, tax)`가 매수 1줄 / 매도 2줄(국내 `transferTax` · 미국 `secFee`), `marketInfo`는 매수 3줄 / 매도 빈 배열. 이번 회차는 **양도소득세 블록만** 신규.
- **구현 (신규)**:
  - `order/CapitalGains.java` — `gainKrw = settleKrw − HALF_UP(avgPriceLocal × qty × avgFxRate)`, `taxKrw = gainKrw × 22%` HALF_UP, `gainKrw ≤ 0`이면 `null`. `notes`는 `MarketInfoText.US_SELL_CAPITAL_GAINS`.
  - `OrderService.preview()` — 미국 매도면 `capitalGains` 채움. `requireHoldingAtLeast`가 `int` 대신 **`Position`을 반환**하도록 바꿔 평단·평균 체결 환율을 재사용(중복 조회 없음).
- **테스트**: `CapitalGainsTest` 5건(quickstart 시나리오 5 검산 322,580 / 70,968, 손실·본전 `null`, 매입원가 HALF_UP, notes 단일 출처), `FeeCompletenessTest` 4건(KR/US × 매수/매도 fee 키 조합 + 미국 매도 `capitalGains` 54,931 / 12,085 + **양도소득세가 `cashAfterKrw`에 미반영** assert).
- ✅ **`./gradlew check` 통과** (2026-09-01, 사용자 실행) — `BUILD SUCCESSFUL in 1m 11s`. 신규 9건 + 기존 US1~US4 전부 초록.
- **A1 그대로 보류** — T054·T055·T050. T056(성적표)은 계약 정합 선행.
- 🔓 **`RedisFxGate` 유입** — 이번 `git pull`로 001-18이 `dev`에 들어왔다(`DbOnlyFxGate` 제거, `RedisFxGate` + `FxStaleRule` 신규, `RedisFxGateFallbackTest`). **US2 T038에서 보류했던 `fx.stale` 검증이 이제 가능**하다. 더불어 `OrderServiceIT.us_order_returns_503_when_no_fx_rate_ever_domestic_unaffected`가 `DELETE FROM fx_rate`로 503을 내는 경로는 이제 Redis 폴백을 거친다 — 현재 초록이지만 Polish(T068)에서 의도대로 통과하는지 재확인할 것.

### 2026-09-01 5회차 — Phase 6 US4 매도 경로 (T049·T051·T052·T053) — ★ A1 부분 보류

- ✅ **`./gradlew check` 통과** (2026-09-01, 사용자 실행, US3 병합 전) — `BUILD SUCCESSFUL in 37s`. `TradingCostTest` 매도 3건 + `OrderServiceIT` 매도 4건(전량 매도 `delete` 플러시 포함) + 기존 US1·US2 전부 초록. **US3(`c0af465`) 병합 후 재확인 필요.**
- **A1 비차단분만.** `AssetValuationService` 손익 분해(T054)·`WalletController`(T055)·`AssetValuationTest`(T050)은 **001 오너 승인 대기** — 보류. `GET /api/users/me/orders`(T056)도 보류 — `MyOrderResponse` DTO가 계약 `MyOrder`와 불일치(DTO에 `fxRate`·`amountKrw`·`feeKrw`·`taxKrw` 초과, 계약은 `saw`+`t1`만) + 004 소유 경로. 계약 정합 후.
- **매도 산술은 US1 T024가 선반영** — `TradingCost.of("sell", …)`가 이미 `settleKrw = amount − fee − tax`, `taxKrw`(KR 증권거래세 / US SEC). 이번 회차: `settleKrw ≤ 0` 가드 추가 + 검산 테스트.
- **구현 (신규)**:
  - `OrderService`: `preview()`/`place()`에서 `requireBuy` 제거, `side` 분기. 매도 = `requireHoldingAtLeast`(보유 부족 시 409 `INSUFFICIENT_QTY`, preview·확정 양쪽) → `cashAfterKrw` 가산. `feeLines(side, us, fee, tax)` — 매도는 2줄.
  - `OrderPlacement.execute()`: 매도 분기 — `wallet.applySell` · `qtyAfter==0`이면 `positionRepository.delete`(전량, `reduce()`로 qty=0 만들면 `CHECK (qty>0)` 위반) / 아니면 `position.reduce` · `Order.record(..., "sell", ...)` · `tax_krw` 저장.
  - `TradingCost.of`: 매도 `settleKrw ≤ 0` → `CustomError(VALIDATION)`.
- **테스트**: `TradingCostTest` +3(KR/US 매도 검산, settleKrw≤0), `OrderServiceIT` +4(부분 매도 qty·현금·평단 불변, 전량 매도 행 삭제, 초과·미보유 409).

### 2026-09-01 4회차 — Phase 5 US3 (T045–T047)

- ✅ **`./gradlew check` 통과** (2026-09-01, 사용자 실행) — `MarketHoursTest` 8건 + `OrderServiceIT` +2 포함 `BUILD SUCCESSFUL in 37s`. 요일 런타임 assert(`LocalDate.getDayOfWeek()`)도 통과.
- **US3 구현(T046·T047)도 US1이 선반영** — `MarketHours.nextOpenAt`/`closesAt`(T027 초과이행), `OrderPanelService.marketState()`의 `{open, nextOpenAt, closesAt}`, `OrderService.preview()`·`OrderPlacement.execute()`의 `MARKET_CLOSED`(409) 재검사. 이번 회차는 검산 테스트만.
- **신규/확장 테스트**:
  - `MarketHoursTest` **신규** — 반개구간(마감 15:30:00 정각 불가), 공휴일 종일 휴장(KR 추석 2026-09-24·US Labor Day 2026-09-07), 서머타임 흡수(2026-07-01 EDT open 13:30Z ↔ 2026-12-01 EST 14:30Z), 다음 개장(금 2026-09-04 마감 후 → 월 2026-09-07), 오늘 개장 전이면 오늘, `closesAt` 15:30, 캘린더 결측(2027-03-10 Wed 개장 / 2027-03-13 Sat 휴장) 요일 폴백.
  - `OrderServiceIT` +2 — 닫힘 패널이 `market.nextOpenAt` 전달·`closesAt` null, preview가 닫힘 시 `409 MARKET_CLOSED`.
- **주의**: `MarketHoursTest`가 `LocalDate.of(2027,3,10).getDayOfWeek()` 등으로 요일을 런타임 검증하므로 seed 캘린더가 2026만 커버한다는 전제가 깨지면(007이 2027 채움) 결측 폴백 테스트 2건을 다른 연도로 옮겨야 함.

### 2026-09-01 3회차 — Phase 4 US2 (T037–T043)

- ✅ **`cd backend && ./gradlew check` 통과** (2026-09-01, 사용자 실행) — compileJava·compileTestJava·test(Testcontainers `OrderServiceIT`·`NfConsistencyIT`·`TradingCostTest` 포함)·verifySchemaSync 전부 초록. `BUILD SUCCESSFUL in 43s`.
- **US2 구현(T040~T043)은 US1이 이미 선반영** — `TradingCost.of()` `USD` 분기, `OrderService`/`OrderPlacement`/`OrderPanelService`의 환율 게이트(미국 = `FxGate.getUsdKrwRate()` 1회·`orders.fx_rate` 저장·국내 `1`), `FxUnavailableException` → 503 전파. 이번 회차는 **검산 테스트만** 추가해 동작을 고정.
- **신규/확장 테스트**:
  - `TradingCostTest` +3 — 미국 매수 검산($412.30 × 3 @ 1,300.5 → 1,608,588 / 1,609 / 1,610,197), 요율은 원화 체결금액에 적용, 환산 후 `HALF_UP` 경계.
  - `OrderServiceIT` +3 — 미국 매수 시 `orders.fx_rate` = 체결 환율(seed 1,384.2)·`amountKrw` 검산·패널 `fx`·`maxBuyQty`, 국내 `fx_rate` = 1, `DELETE FROM fx_rate` 후 미국 `503 FX_UNAVAILABLE`·국내 정상. `US_TRADING_NOON`(2026-08-31 12:00 ET) 클록 상수 추가, `penguin1`(mock-sub-1) 헬퍼.
  - `NfConsistencyIT` **신규** (머지 게이트) — `penguin1`(NVDA 3·삼성 20) seed 픽스처로 `AssetValuationService.valuate().totalAssetKrw` 항등식: 현금 + Σ(수량 × 현재가 × 환율), 매수 후 총자산은 위탁수수료만큼만 감소, 환율 1,384.2 → 1,400 시 미국 포지션만 `200 × 3 × Δ` 이동.
- **검증됨** — `NfConsistencyIT` 3건(seed 항등식 6,754,520 / 매수 후 −feeKrw / 환율 1,384.2→1,400 시 미국 포지션 +9,480), `OrderServiceIT` US 환율 3건(체결 `fx_rate`·`amountKrw` 553,680·패널 fx·`DELETE FROM fx_rate` → 503), `TradingCostTest` US 매수 3건. 테스트 코드의 `EntityManager`·`StringRedisTemplate` 직접 사용은 `ConstitutionArchTest`가 `DoNotIncludeTests`라 무영향.
- **보류**: `fx.stale` 플래그 검증 — `DbOnlyFxGate`가 항상 `stale=false`. `RedisFxGate`(001-18) 이후 T038에 추가. 코드에 stale 차단 로직이 없어 "stale이어도 체결"은 자명.
- **A1 미해결 그대로** — `AssetValuationService` 손익 분해(`priceEffect`·`fxEffect`)는 US4(T054). `valuate().totalAssetKrw`만 쓰는 T039는 A1 비차단.

### 2026-08-31 2회차 — Phase 3 US1 백엔드 (T019–T032)

- ✅ **`cd backend && ./gradlew check` 통과** (2026-08-31, 사용자 실행) — compileJava·compileTestJava·test(ArchUnit `ConstitutionArchTest`·`OpenApiDiffTest`·Testcontainers `OrderServiceIT`·`OrderContractTest` 포함)·verifySchemaSync 전부 초록. `BUILD SUCCESSFUL`.
  - 검증된 것: 새 빈 배선(`MarketHours`·`Idempotency`·`OrderPanelService`·`OrderPlacement`·`OrderService`·컨트롤러 2개·`ClockConfig`), `@Transactional`+Testcontainers+`@ActiveProfiles("seed")`+`MutableClock`(`@Primary`) 조합, 고정 시각 2026-08-31 11:00 KST가 `seed/R__002` 캘린더에서 국내 장중, `Order`(`@Immutable`) `saveAndFlush` INSERT + `Position` composite-key `save()` 경로, `OpenApiDiffTest`(새 경로 3개가 `openapi.yaml`에 존재).
- **fetch로 들어온 것**: 002 백엔드(`company/ChartController`·`CompanyDetailController`·`company/calc/*`). **A1 미해결 그대로** — `AssetValuationService` 아직 골격, `WalletController` 없음. 프론트도 아직 Vite(001 셸 미착수).
- **매수 경로만 구현.** `OrderService.preview()`·`place()`·`OrderPlacement.execute()`가 `side="sell"`이면 `CustomError(VALIDATION)` 가드. 매도는 US4(T052·T053)·US5 — 그 경로 테스트(T049~T051) 선행 후. `TradingCost`·`MaxQuantity`는 매도·미국 케이스도 구현(순수 산술)하되 검산 테스트는 US2/US4가 추가.
- **T027 초과 이행**: `nextOpenAt`·`closesAt`(원래 T046)도 구현. T046은 검산 + 확정 시점 `MARKET_CLOSED` 재검사 훅으로 축소.
- **신규 인프라**: `common/config/ClockConfig`(`Clock` 빈, `@ConditionalOnMissingBean`) + 테스트 `support/MutableClock`·`support/FixedTradingClockConfig`. `MarketHours`가 이걸로 "지금"을 읽는다(quickstart §0 목 주입 요구).
- **T070 대기 항목**: springdoc이 `order.dto.CompanyRef`와 001 `CompanyService.CompanyRef`를 `CompanyRef`/`CompanyRef_1`로 나눈다. 주문 엔드포인트가 `OpenApiDiffTest.OWNED`에 없어 지금은 실패 안 하지만 T070에서 정리(002 `CompanyDetailService`처럼 `CompanyService.CompanyRef` 재사용 검토 — `from`을 `public`으로).
- **T074 대기**: openapi.yaml 주문 엔드포인트 응답 `422` ↔ 코드 `409`(`MARKET_CLOSED`·`INSUFFICIENT_CASH`). 컨트롤러에 `@ApiResponse` 에러 애노테이션을 안 붙여 `/v3/api-docs`엔 안 나오므로 지금은 무해. 계약 docs MR에서 `422`→`409`.

### 1회차 (Phase 1·2)

- ⚠️ **빌드·테스트 검증 안 됨** — 이 세션은 셸 비활성이라 `./gradlew build`·`./gradlew check`(ArchUnit·OpenApiDiff·verifySchemaSync)·Testcontainers 를 돌리지 못했다. **구현 재개 전 `cd backend && ./gradlew check` 로 먼저 확인.**
- **★ 001 소유 파일 5개 additive 변경** (001 오너 리뷰 필요):
  - `wallet/Order.java` — `@GeneratedValue(IDENTITY)` on `id`, 정적 팩토리 `Order.record(...)`, `getSide()`·`isSaw*()` 게터
  - `wallet/Wallet.java` — `applyBuy(long)`·`applySell(long)` (import `common.error.{CustomError,ErrorCode}`)
  - `wallet/Position.java` — `open(...)`·`addBuy(...)`·`reduce(...)` (import `RoundingMode`)
  - `wallet/{WalletRepository,OrderRepository,PositionRepository}.java`, `market/MarketCalendarRepository.java` — 쿼리 메서드 추가
  - `build.gradle.kts` — `spring-kafka` 의존성 1줄
- **미검증 지점**: `KafkaOrderPlacedProducer`의 `KafkaTemplate<String, Object>` 주입(제네릭 매칭) — core 프로파일은 게이트 off라 무영향, 004가 serde와 함께 확정. `Order` `@Immutable` + INSERT — Hibernate 허용(UPDATE만 차단).
- **DTO는 PROVISIONAL** — `order/dto/*`는 001 `openapi.yaml` 필드를 옮긴 것이나 `OpenApiDiffTest` 미검증. T029 컨트롤러 배선 시 최종 대조, T070에서 diff 0 확인.
- **A1 미해결** — `AssetValuationService`/`WalletController` 인수(T054·T055)는 001 오너 결정 대기.

생성/수정 파일:
```
backend/src/main/java/com/penguinmilk/backend/order/package-info.java
backend/src/main/java/com/penguinmilk/backend/order/CutInRule.java
backend/src/main/java/com/penguinmilk/backend/order/{OrderPlacedProducer,OrderPlacedEvent,NoOpOrderPlacedProducer,KafkaOrderPlacedProducer}.java
backend/src/main/java/com/penguinmilk/backend/order/dto/{package-info,CompanyRef,Saw,FeeLine,CapitalGainsView,MarketState,OrderPanelResponse,OrderPreviewResponse,OrderResultResponse,MyOrderResponse}.java
backend/src/main/java/com/penguinmilk/backend/common/config/{TradingCostRates,MarketInfoText}.java
backend/src/main/java/com/penguinmilk/backend/wallet/{Order,Wallet,Position,WalletRepository,OrderRepository,PositionRepository}.java   (★ additive)
backend/src/main/java/com/penguinmilk/backend/market/MarketCalendarRepository.java   (★ additive)
backend/build.gradle.kts   (★ +spring-kafka)
backend/src/test/java/com/penguinmilk/backend/wallet/{WalletMathTest,PositionMathTest}.java
```

Phase 3 US1 백엔드 (2회차):
```
backend/src/main/java/com/penguinmilk/backend/common/config/ClockConfig.java
backend/src/main/java/com/penguinmilk/backend/order/{TradingCost,MaxQuantity,Idempotency,MarketHours}.java
backend/src/main/java/com/penguinmilk/backend/order/{OrderPanelService,OrderPanelController,OrderPlacement,OrderService,OrderController}.java
backend/src/main/java/com/penguinmilk/backend/order/dto/{PreviewRequest,ConfirmRequest}.java
backend/src/test/java/com/penguinmilk/backend/support/{MutableClock,FixedTradingClockConfig}.java
backend/src/test/java/com/penguinmilk/backend/order/{TradingCostTest,MaxQuantityTest,IdempotencyTest,OrderServiceIT,OrderContractTest}.java
```

Phase 4 US2 (3회차) — 테스트만:
```
backend/src/test/java/com/penguinmilk/backend/order/TradingCostTest.java   (+미국 매수 3건)
backend/src/test/java/com/penguinmilk/backend/order/OrderServiceIT.java    (+미국 환율 3건, US_TRADING_NOON·penguin1 헬퍼)
backend/src/test/java/com/penguinmilk/backend/order/NfConsistencyIT.java   (신규 — 머지 게이트)
```

Phase 5 US3 (4회차) — 테스트만:
```
backend/src/test/java/com/penguinmilk/backend/order/MarketHoursTest.java   (신규 — 개폐 판정 8건)
backend/src/test/java/com/penguinmilk/backend/order/OrderServiceIT.java    (+장 마감 패널·preview 409 2건, JsonNode import)
```

Phase 6 US4 매도 경로 (5회차):
```
backend/src/main/java/com/penguinmilk/backend/order/OrderService.java     (side 분기·requireHoldingAtLeast·feeLines)
backend/src/main/java/com/penguinmilk/backend/order/OrderPlacement.java   (매도 분기·전량 매도 delete)
backend/src/main/java/com/penguinmilk/backend/order/TradingCost.java      (settleKrw≤0 가드)
backend/src/test/java/com/penguinmilk/backend/order/TradingCostTest.java  (+매도 3건)
backend/src/test/java/com/penguinmilk/backend/order/OrderServiceIT.java   (+매도 4건, penguin1WalletId)
```

10회차 — A1 해제분 회수 + 지갑 화면:
```
backend/src/test/java/com/penguinmilk/backend/wallet/AssetValuationTest.java   (★ +weightPct·국내 fxEffect 0)
backend/src/test/java/com/penguinmilk/backend/order/NfConsistencyIT.java       (+GET /api/wallet == valuate())
backend/src/test/java/com/penguinmilk/backend/order/OrderServiceIT.java        (+fx.stale 체결, +재매수 재누적, placeSamsung 헬퍼)
frontend/src/features/wallet/WalletCard.tsx                                    (신규)
frontend/src/features/wallet/__tests__/WalletCard.test.tsx                     (신규 4건)
frontend/src/app/wallet/page.tsx                                               (★ 마운트 한 줄)
frontend/src/features/trade/{format.ts,TradeConfirmDialog.tsx,TradeResultDialog.tsx}  (lib/format·StaleFxBadge 위임)
frontend/src/features/trade/{useOrderFlow.ts,OrderPanel.tsx}                   (invalidateAfterTrade 배선·useQuery 전환)
```

Phase 7 US5 백엔드 (6회차):
```
backend/src/main/java/com/penguinmilk/backend/order/CapitalGains.java          (신규 — 양도차익·세액)
backend/src/main/java/com/penguinmilk/backend/order/OrderService.java          (capitalGains 배선, requireHoldingAtLeast → Position)
backend/src/test/java/com/penguinmilk/backend/order/CapitalGainsTest.java      (신규 5건)
backend/src/test/java/com/penguinmilk/backend/order/FeeCompletenessTest.java   (신규 4건)
```

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: `backend.order` 도메인 패키지 골격 + `spec/plan.md §14` 상수

- [X] T001 `backend.order` 패키지 생성 + `package-info.java` in `backend/src/main/java/com/penguinmilk/backend/order/package-info.java` (`ConstitutionArchTest`의 `com.penguinmilk.backend` 스코프 안에 들어오게 — plan.md Structure Decision)
- [X] T002 [P] `TradingCostRates` 상수 클래스 in `backend/src/main/java/com/penguinmilk/backend/common/config/TradingCostRates.java` — `KR_COMMISSION`·`KR_TRANSFER_TAX`·`US_COMMISSION`·`US_SEC_FEE`·`US_CAPITAL_GAINS_TAX`, 값 = `spec/plan.md §14`(2026-08 근사치, 3주차 확정 대상). 001 `Constants`와 같은 패턴. **이 클래스가 유일한 정의 지점** (FR-027, `contracts/constants.md §1`)
- [X] T003 [P] `MarketInfoText` 상수 — 국내/미국 시장 기본 정보 3줄 + 양도소득세 안내 3줄 in `backend/src/main/java/com/penguinmilk/backend/common/config/MarketInfoText.java` (`contracts/constants.md §2·§3`, FR-023·026)
- [X] T004 [P] `CutInRule` 조건 8개 → 이미지 키 상수 맵 + 우선순위(①→⑧) in `backend/src/main/java/com/penguinmilk/backend/order/CutInRule.java` — 상수 맵 + enum만, 판정 로직은 T064 (FR-017, `contracts/constants.md §4`)
- [X] T005 [P] ★ `spring-kafka` 의존성 추가 in `backend/build.gradle.kts` — `implementation("org.springframework.kafka:spring-kafka")`. classpath에만, 기동 의존 아님(`NoOpOrderPlacedProducer`가 core 담당 — R-10). 001 소유 파일
- [X] T006 [P] 프론트 `features/trade` + `FeeBreakdown` in `frontend/src/features/trade/FeeBreakdown.tsx` — 예상·확인·결과 세 자리 공용 비용 줄(주문금액·위탁수수료·매도 세금·총 출금/입금액·주문 후 현금), 숫자는 서버 `Costs` 그대로. ⚠️ **요율 라벨(`위탁수수료 0.015%`)은 보류** — 서버는 `fees[].label`로 주지만 001 계약 `Costs`에 `fees[]`가 없어 생성 타입에 안 잡힌다(T074 계약 정합 후). `features/wallet`은 T057과 함께

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: 001 엔티티 쓰기 경로 + 리포지토리 쿼리 + 이벤트 포트 + 응답 DTO

**⚠️ CRITICAL**: 이 페이즈 완료 전에는 어떤 스토리도 시작 불가. T009~T015는 **★ 001 소유 파일 additive 변경** — 001 오너 리뷰. **T007·T008은 돈 경로 로직 테스트 선행**(헌법 IX, C1) — T009·T010·T011 구현보다 먼저 작성·FAIL 확인.

### Tests (테스트 선행) ⚠️

- [X] T007 [P] `WalletMathTest` — `Wallet.applyBuy(settleKrw)`가 `cash_krw` 차감, `settleKrw > cashKrw` 시 `CustomError(INSUFFICIENT_CASH)`, `applySell(settleKrw)`가 가산, `cash_krw < 0` 불가 in `backend/src/test/java/com/penguinmilk/backend/wallet/WalletMathTest.java` (FR-006, `data-model.md §1-2`)
- [X] T008 [P] `PositionMathTest` — `Position.open` 신규, `addBuy`가 수량 가중 평단·평균 체결 환율(위탁수수료 미포함), `reduce`가 수량만 감소·평단 불변, 전량 매도 후 재매수 시 새 기준 재누적 in `backend/src/test/java/com/penguinmilk/backend/wallet/PositionMathTest.java` (FR-014, R-08, `data-model.md §2`)

### Implementation

- [X] T009 ★ `Order` 쓰기용 정적 팩토리 `Order.record(userId, walletId, companyId, side, qty, priceLocal, fxRate, amountKrw, feeKrw, taxKrw, sawNews, sawChart, sawVolume, sawFin, clientOrderId)` + 필요 게터(`getSide`·`getSawNews` 등) in `backend/src/main/java/com/penguinmilk/backend/wallet/Order.java` (`data-model.md §1-1` — `@Immutable`은 INSERT를 막지 않음)
- [X] T010 [P] ★ `Wallet.applyBuy(long settleKrw)`·`applySell(long settleKrw)` 도메인 메서드 in `backend/src/main/java/com/penguinmilk/backend/wallet/Wallet.java` — `cash_krw` 증감, `applyBuy`는 `settleKrw <= cashKrw` 사전 검증 후 위반 시 `CustomError(INSUFFICIENT_CASH)` (`data-model.md §1-2`, T007 통과 대상)
- [X] T011 [P] ★ `Position.open(...)`·`addBuy(qty, priceLocal, fxRate)`(수량 가중 평단·평균 환율)·`reduce(qty)` in `backend/src/main/java/com/penguinmilk/backend/wallet/Position.java` — 매수 위탁수수료 미포함, 매도는 평단 불변 (`data-model.md §1-3·§2`, FR-014, R-08, T008 통과 대상)
- [X] T012 [P] ★ `WalletRepository.findForUpdateByUserIdAndKind(Long userId, String kind)` `@Lock(PESSIMISTIC_WRITE)` in `backend/src/main/java/com/penguinmilk/backend/wallet/WalletRepository.java` (R-03, 헌법 VI — Spring Data 잠금)
- [X] T013 [P] ★ `OrderRepository.findByClientOrderId(UUID)` + `findByUserIdOrderByExecutedAtDesc(Long, Pageable)` in `backend/src/main/java/com/penguinmilk/backend/wallet/OrderRepository.java` (R-02, FR-008 / 성적표 `GET /api/users/me/orders`)
- [X] T014 [P] ★ `PositionRepository.findByWalletIdAndCompanyId(Long, Long)` in `backend/src/main/java/com/penguinmilk/backend/wallet/PositionRepository.java` (R-08)
- [X] T015 [P] ★ `MarketCalendarRepository.findByMarketAndCalDate(String, LocalDate)` + `findFirstByMarketAndCalDateGreaterThanEqualAndTradingDayTrueOrderByCalDateAsc(String, LocalDate)` in `backend/src/main/java/com/penguinmilk/backend/market/MarketCalendarRepository.java` (R-06, FR-003·004)
- [X] T016 `OrderPlacedProducer` 포트 인터페이스 + `OrderPlacedEvent` 레코드 + `NoOpOrderPlacedProducer`(**`@ConditionalOnProperty(name="penguin.events.enabled", havingValue="false", matchIfMissing=true)`** — 프로퍼티 없거나 false면 활성, 기본 no-op) in `backend/src/main/java/com/penguinmilk/backend/order/OrderPlacedProducer.java` · `.../NoOpOrderPlacedProducer.java` (R-10 — core만으로 개발, F1 반영)
- [X] T017 `KafkaOrderPlacedProducer`(**`@ConditionalOnProperty(name="penguin.events.enabled", havingValue="true", matchIfMissing=false)`** — `data` compose 프로파일이 이 env를 `true`로) + `KAFKA_TOPIC_ORDER_PLACED = "order.placed"` 상수(파티션 키 `userId`, 수동 오프셋 커밋 규약) in `backend/src/main/java/com/penguinmilk/backend/order/KafkaOrderPlacedProducer.java` (R-10, `arch/infra.md §3`, 헌법 VIII — 컨슈머는 004, U1 반영: 게이트는 프로퍼티 단일, depends on T005·T016)
- [X] T018 [P] 응답 DTO 레코드 — `OrderPreviewResponse`·`OrderResultResponse`·`OrderPanelResponse`·`MyOrderResponse` (001 `openapi.yaml` `OrderPreview`·`OrderResult`·`OrderPanel`·`MyOrder` 스키마와 1:1, `Costs` allOf 포함) in `backend/src/main/java/com/penguinmilk/backend/order/dto/` (`contracts/README.md`)

**Checkpoint**: 엔티티 쓰기 경로·리포지토리·이벤트 포트·DTO 준비 완료 — 스토리 구현 시작 가능

---

## Phase 3: User Story 1 - 장중에 바로 사고, 결과를 확인한다 (Priority: P1) 🎯 MVP

**Goal**: 로그인 사용자가 국내 종목을 수량 스테퍼/MAX로 골라 확인 다이얼로그(주문금액·위탁수수료·총 출금액·주문 후 현금·시장 정보 3줄)를 보고 확정하면 즉시 전량 체결되고 결과 다이얼로그(잔여현금·보유수량 변화·확인 정보 4항목)가 뜬다.

**Independent Test**: 목 현재가 ₩71,200 종목 3주 매수 → 확인 다이얼로그 검산(213,600 / 32 / 213,632) → 확정 → 결과 다이얼로그 잔여현금 9,786,368 · 보유 0→3 → `GET /api/wallet` positions 반영. 같은 `clientOrderId` 재요청 → 200 재체결 없음.

### Tests for User Story 1 (테스트 선행) ⚠️

> 구현 전에 작성하고 **FAIL 확인** (헌법 IX)

- [X] T019 [P] [US1] `TradingCostTest` — 국내 매수 검산(`amountKrw` 213,600 / `feeKrw` 32 / `settleKrw` 213,632), `HALF_UP` 경계, 비용 원 단위 미만 시 0 in `backend/src/test/java/com/penguinmilk/backend/order/TradingCostTest.java` (FR-025, quickstart 검산식)
- [X] T020 [P] [US1] `MaxQuantityTest` — `floor(가용현금 / (현재가 × (1+위탁수수료율) × 환율))`, 1주+수수료 미만 시 0 in `backend/src/test/java/com/penguinmilk/backend/order/MaxQuantityTest.java` (FR-001, SC-007)
- [X] T021 [P] [US1] `IdempotencyTest` — 멱등 프리미티브(`issue()` UUID v4·유일, `completedOrder()` 재도착 판정). ⚠️ 신규 201 / 재도착 200 / 경합 재조회의 **전체 흐름**은 `OrderServiceIT`(T022) 몫 — 유닛으로 쪼갬 in `backend/src/test/java/com/penguinmilk/backend/order/IdempotencyTest.java` (FR-008, R-02)
- [X] T022 [P] [US1] `OrderServiceIT` (Testcontainers PostgreSQL·Redis) — 국내 즉시 전량 체결, `wallet.cash_krw`·`position`·`orders` 원자적 갱신, 확정 시점 재검사 롤백(현금 소진·장 마감), 총 출금액 > 가용현금 시 `409 INSUFFICIENT_CASH`, 멱등 재도착 200 in `backend/src/test/java/com/penguinmilk/backend/order/OrderServiceIT.java` (FR-002·006, SC-007, R-03). ⚠️ **`@Lock` 동시 경합 스레드 테스트는 US4(T051)로 미룸** — sequential HTTP로는 경합 catch 경로가 안 타짐
- [X] T023 [P] [US1] `OrderContractTest` — `POST /api/orders/preview`·`POST /api/orders`·`GET /api/companies/{id}/order-panel` 응답 최상위 필드가 `openapi.yaml` `OrderPreview`(allOf `Costs`)·`OrderResult`·`OrderPanel` 필수 필드를 담는지 in `backend/src/test/java/com/penguinmilk/backend/order/OrderContractTest.java`. ⚠️ `/v3/api-docs` 딥 diff·`CompanyRef`/`CompanyRef_1` 정리·`422`→`409`는 T070·T074

### Implementation for User Story 1

- [X] T024 [P] [US1] `TradingCost` — 비용 정산(`amountKrw` 국내 `price×qty` / 미국 `price×qty×fx`, `feeKrw = amountKrw × 위탁수수료율`, 매수 `settleKrw = amount+fee` / 매도 `amount−fee−tax`), `BigDecimal`·`setScale(0, HALF_UP)` in `backend/src/main/java/com/penguinmilk/backend/order/TradingCost.java` (R-04). **매수·매도 KR·US 전 케이스 구현(순수 산술, data-model §3 표) — US2/US4 테스트(T037·T049)가 그 위에 검산 추가**. 요율은 `TradingCostRates`에서만
- [X] T025 [P] [US1] `MaxQuantity` 산식(KR·US) in `backend/src/main/java/com/penguinmilk/backend/order/MaxQuantity.java` (R-05)
- [X] T026 [P] [US1] `Idempotency` — `issue()` UUID v4 발급, `completedOrder()` = `OrderRepository.findByClientOrderId` 재도착 판정. 경합 시 재조회는 `OrderService.place()`가 `DataIntegrityViolationException` catch로 처리 in `backend/src/main/java/com/penguinmilk/backend/order/Idempotency.java` (R-02)
- [X] T027 [P] [US1] `MarketHours` — `isOpen(market[, at])` `open_at ≤ at < close_at`(반개구간), 캘린더 결측 시 요일 폴백 + 운영 로그, **Redis 캐시 없음**. 서버 시각은 `Clock` 주입(`common/config/ClockConfig`, 테스트는 `MutableClock`) in `backend/src/main/java/com/penguinmilk/backend/order/MarketHours.java` (FR-003, R-06). **`nextOpenAt`·`closesAt`도 함께 구현(리포지토리 메서드 이미 있음) — T046(US3)은 검산 + 확정 시점 `409 MARKET_CLOSED` 재검사 훅으로 축소**
- [X] T028 [US1] `OrderPanelService` + `OrderPanelController` `GET /api/companies/{companyId}/order-panel` — `market{open, nextOpenAt, closesAt}`·`quote`·`fx`(미국)·`cashKrw`·`holdingQty`·`maxBuyQty`(로그인 시), 비로그인은 로그인 전용 필드 `null` in `backend/src/main/java/com/penguinmilk/backend/order/OrderPanelController.java` · `.../OrderPanelService.java` (FR-001·003, 컨트롤러는 서비스만 주입 — ArchUnit)
- [X] T029 [US1] `OrderService.preview()` + `OrderController` `POST /api/orders/preview` — `Idempotency`로 `clientOrderId` 발급, `TradingCost`로 `amountKrw`·`feeKrw`·`taxKrw(0)`·`settleKrw`·`cashAfterKrw`, `marketInfo`(매수 3줄), 체결하지 않음, `MARKET_CLOSED`/`INSUFFICIENT_CASH`(409)·`QUOTE_UNAVAILABLE`(503) 재검사, **비로그인 401·닉네임 미확정 403은 001 SecurityConfig 경유(C2)** in `backend/src/main/java/com/penguinmilk/backend/order/OrderController.java` · `.../OrderService.java` (FR-008·022·023·025, R-13·R-17). ⚠️ **매수만** — 매도 preview는 `VALIDATION`으로 가드(US5). springdoc↔openapi 딥 대조는 T070
- [X] T030 [US1] `OrderPlacement.execute()`(`@Transactional`) + `OrderService.place()` + `OrderController` `POST /api/orders` — 지갑 행 `findForUpdateByUserIdAndKind` 잠금 → 확정 시점 재검사(`MarketHours`·`QuoteService`·잔고) → `TradingCost` → `wallet.applyBuy` · `position` upsert(`Position.open/addBuy`) · `orders` INSERT(`Order.record` + `saveAndFlush`) → `201 OrderResult`, 멱등 재도착 `200`, 경합(`DataIntegrityViolationException`)은 `OrderService`가 트랜잭션 밖에서 잡아 재조회 in `backend/src/main/java/com/penguinmilk/backend/order/OrderPlacement.java` · `.../OrderService.java` (FR-002·006·008, R-03). ⚠️ **매수만** — 매도(`applySell`·`reduce`·삭제·`INSUFFICIENT_QTY`)는 US4(T053)
- [X] T031 [US1] `OrderPlacement.execute()` — `ConfirmRequest.saw{news,chart,volume,fin}` → `Order.record(...)`로 `orders.saw_*` 4컬럼 저장(확정 시점 값), 별도 이벤트 없음 in `backend/src/main/java/com/penguinmilk/backend/order/OrderPlacement.java` (FR-007, R-12)
- [X] T032 [US1] `OrderService.place()` — `OrderPlacement.execute()` 반환(커밋) 후 `OrderPlacedProducer.publish(OrderPlacedEvent)`(core = no-op) + `OrderResult` 조립(잔여현금·`qtyBefore→qtyAfter`·`saw`·`cutIn=null`) in `backend/src/main/java/com/penguinmilk/backend/order/OrderService.java` (FR-009, R-10)
- [X] T033 [P] [US1] 프론트 `OrderPanel` — 매수/매도 토글, 수량 스테퍼 `[−] n [+]`(정수, 하한 1), `MAX`(서버 `maxBuyQty`), 예상 금액(원화 크게, 미국 달러 작게), 요약(가용현금·보유수량·최대매수·현재가) in `frontend/src/features/trade/OrderPanel.tsx` (FR-001, `spec/screens.md S5`). **비로그인(`cashKrw === null`)은 확인 다이얼로그를 열지 않고 `AUTH_REQUIRED_EVENT`만 쏜다**(FR-020, C2) — 001에 `useRequireLogin`이 아직 없어 `client.ts`가 정의한 그 이벤트를 직접 쓴다(001 `LoginDialog`가 구독)
- [X] T034 [P] [US1] 프론트 `TradeConfirmDialog` — `FeeBreakdown` + 시장 기본 정보 3줄, `취소`·바깥 클릭·ESC 무변화(요청 자체를 안 보낸다) in `frontend/src/features/trade/TradeConfirmDialog.tsx` (FR-022·023, SC-010). 공용 껍데기 `DialogShell.tsx`(`#dialog-root` 포털, z-40)
- [X] T035 [P] [US1] 프론트 `TradeResultDialog` — 종목·`n주 × 체결가`·`FeeBreakdown`(총 출금액·잔여현금 포함)·`보유수량 a→b`·확인한 정보 ✓/✗·`확인` 버튼 + `CutInLayer` 마운트 in `frontend/src/features/trade/TradeResultDialog.tsx` (FR-011)
- [X] T036 [US1] 프론트 `useOrderFlow` — `open`(preview) → `TradeConfirmDialog` → `confirm`(place, preview의 `clientOrderId` 그대로 → 연타 안전) → `TradeResultDialog`. `cancel`은 요청 없음 in `frontend/src/features/trade/useOrderFlow.ts` (FR-009, SC-001·009). ⚠️ **체결 후 재조회는 `order-panel`로 대체** — `GET /api/wallet`(T055)이 ★ A1 대기라 헤더 총 평가자산 갱신은 `onExecuted` 훅만 열어 둠

**Checkpoint**: 국내 종목 매수가 확인→체결→결과까지 독립 동작. MVP 데모 가능(백엔드는 목 서버 없이).

---

## Phase 4: User Story 2 - 미국 종목은 환율까지 체결에 들어간다 (Priority: P1)

**Goal**: 미국 체결금액 = 체결가(USD) × 수량 × 확정 시점 `FxGate.getUsdKrwRate()`(원 단위 사사오입), 위탁수수료는 그 원화 금액에 요율. 체결 환율을 `orders.fx_rate`에 저장(국내 1). 패널 예상·확인·결과 세 지점 같은 환율. stale이어도 체결 + `⚠`.

**Independent Test**: 환율 1,300.5 고정, `$412.30 × 3주` 매수 → `amountKrw` ₩1,608,588 · `feeKrw` ₩1,609 · `settleKrw` ₩1,610,197, `fx.rate` 1,300.5, `orders.fx_rate` = 1300.5. 환율 원천 차단 후 재시도 → 성공 + `⚠`.

### Tests for User Story 2 (테스트 선행) ⚠️

- [X] T037 [P] [US2] `TradingCostTest` 확장 — 미국 매수 검산(₩1,608,588 / 1,609 / 1,610,197), 요율은 **원화 체결금액에 적용**(달러 계산 후 환산 아님) in `backend/src/test/java/com/penguinmilk/backend/order/TradingCostTest.java` (FR-025, 헌법 III)
- [X] T038 [P] [US2] `OrderServiceIT` 확장 — `orders.fx_rate` 저장(미국 = 체결 환율, 국내 = 1), `FX_UNAVAILABLE`(성공값 전무) 시 미국 `503`·국내 정상, 패널 fx·`maxBuyQty` in `backend/src/test/java/com/penguinmilk/backend/order/OrderServiceIT.java` (FR-005·021, R-17). ✅ **`fx.stale` 잔여분 완료**(10회차) — 8/28 고시만 남기고 US 장중(KST 9/1 01:00)에 매수: preview·확정·패널 셋 다 `fx.stale=true`인데 **체결은 정상 진행**되고 `orders.fx_rate`에 그 지연 값이 저장된다. 막는 것은 성공값이 전무한 `FX_UNAVAILABLE`뿐
- [X] T039 [P] [US2] `NfConsistencyIT` (Testcontainers) — `seed/R__006_users.sql`의 `penguin1`(NVDA 3·삼성 20) 기준, 현재가·환율 고정 → **`AssetValuationService.valuate(walletId).totalAssetKrw`**(= 004 랭킹 점수 재계산이 부를 같은 함수, 001 R-05) 검증: `현금 + Σ(수량 × 현재가 × 환율)` 원 단위 성립, 매수 후 총자산은 **위탁수수료만큼만** 감소, 환율 변경 시 미국 포지션 평가액 함께 이동. **엔드포인트(`GET /api/wallet`)와의 일치는 T055에서 assert.** **머지 게이트** in `backend/src/test/java/com/penguinmilk/backend/order/NfConsistencyIT.java` (FR-028, SC-012, 헌법 IX, F6 반영). ⚠️ 001 `Nf01FxConsistencyIT` 미착수 — seed 픽스처를 직접 사용

### Implementation for User Story 2

> **T040~T043은 US1(T024·T029·T030)이 순수 산술로 선반영** — `TradingCost.of()`가 `USD` 분기(원화 체결금액 × 요율), `OrderService.preview()`·`OrderPlacement.execute()`·`OrderPanelService.panel()`이 미국이면 `FxGate.getUsdKrwRate()` 1회 조회·`orders.fx_rate` 저장(국내 `1`)·`FxUnavailableException` → 503 전파. US2는 위 검산 테스트(T037~T039)로 이 동작을 고정.

- [X] T040 [US2] `TradingCost` 미국 분기 — `amountKrw = setScale(0, HALF_UP)(price_usd × qty × fx_rate)`, 이후 요율 적용은 국내와 동일 in `backend/src/main/java/com/penguinmilk/backend/order/TradingCost.java` (R-04, depends on T024) — **US1 T024에서 구현됨**
- [X] T041 [US2] `OrderService` 환율 게이트 통과 — `preview()`·`place()`가 확정 시점 `FxGate.getUsdKrwRate()`, 미국이면 `orders.fx_rate` 저장, `stale`이어도 체결(막지 않음), 국내는 `fx_rate = 1` in `backend/src/main/java/com/penguinmilk/backend/order/OrderService.java` (FR-005·021, R-03, depends on T030·T040) — **US1 T029·T030에서 구현됨** (`OrderPlacement.execute()` 포함)
- [X] T042 [US2] `preview`·`place`·`order-panel` 응답에 `fx`(`FxRate`) 포함, 세 지점이 **같은 게이트 값**임을 보장(같은 요청 처리 안에서 1회 조회) in `backend/src/main/java/com/penguinmilk/backend/order/OrderService.java` · `.../OrderPanelService.java` (US2 §4, 헌법 III, depends on T041) — **US1에서 구현됨**, T038이 세 지점 fx 존재를 assert
- [X] T043 [US2] `FX_UNAVAILABLE` 처리 — `FxGate`가 성공값 전무로 던지면 `preview`/`place`에서 미국 종목 `503 FX_UNAVAILABLE`(retryable), 국내는 정상 경로 in `backend/src/main/java/com/penguinmilk/backend/order/OrderService.java` (spec Edge Case, R-17) — `DbOnlyFxGate`가 `FxUnavailableException`을 던지고 US1 경로가 전파. T038이 검증. (`OrderPanelService`는 catch → `fx: null`)
- [X] T044 [P] [US2] 프론트 `TradeConfirmDialog`·`TradeResultDialog` — 미국 종목 `적용 환율 N원` 줄 + `fx.stale` 시 `⚠ 환율 정보가 지연되고 있습니다`(매매는 막지 않는다) in `frontend/src/features/trade/TradeConfirmDialog.tsx` · `TradeResultDialog.tsx` (FR-005)

**Checkpoint**: 국내 + 미국 매수가 단일 환율 게이트로 동작. NF-01 통과.

---

## Phase 5: User Story 3 - 장이 닫혀 있으면 살 수 없다 (Priority: P2)

**Goal**: `market_calendar` + 서버 시각으로 개폐 판정(반개구간, 마감 정각부터 불가). 닫힌 시장은 버튼 비활성 + `장 마감 · 다음 개장 HH:MM (한국시간)`. 화면 열어 둔 채 개장 시 1분 이내 활성. 서머타임·공휴일은 캘린더가 흡수. 예약 주문 없다.

**Independent Test**: 시각 15:29:59 → 매수 가능, 15:30:00 → 비활성 + 안내. 미국 공휴일 날짜 → 비활성 + 다음 거래일 개장 시각.

### Tests for User Story 3 (테스트 선행) ⚠️

- [X] T045 [P] [US3] `MarketHoursTest` — 개장 정각 포함·마감 정각(15:30:00) 불가(반개구간), 공휴일 종일 비활성(KR 추석·US Labor Day), 서머타임 흡수(EDT open 13:30Z ↔ EST 14:30Z), 다음 개장 = 다음 `is_trading_day`의 `open_at`(금요일 마감 후 = 월요일), 오늘 개장 전이면 오늘, `closesAt` = 오늘 마감, 캘린더 결측(2027) 시 요일 폴백 in `backend/src/test/java/com/penguinmilk/backend/order/MarketHoursTest.java` (FR-003·004, SC-003)

### Implementation for User Story 3

- [X] T046 [US3] `MarketHours.nextOpenAt` + `closesAt` — `MarketCalendarRepository` 다음 거래일 쿼리(T015), 서버 시각(`Clock` 주입), Redis 캐시 없음 in `backend/src/main/java/com/penguinmilk/backend/order/MarketHours.java` (FR-004, R-06) — **US1 T027 초과이행에서 구현됨**(별도 `at` 오버로드 없이 `MutableClock`으로 테스트). T045가 검증
- [X] T047 [US3] `OrderPanelService` — 응답 `market{open, nextOpenAt, closesAt}`(닫힘 시 `nextOpenAt`, 열림 시 `closesAt`) + `OrderService.preview()`/`OrderPlacement.execute()`에서 `MARKET_CLOSED` 재검사(확인 다이얼로그 중 마감 포함, `409`) in `backend/src/main/java/com/penguinmilk/backend/order/OrderPanelService.java` · `.../OrderService.java` (FR-004, spec Edge Case) — **US1에서 구현됨**. `OrderServiceIT` +2(닫힘 패널 `nextOpenAt`·preview `409 MARKET_CLOSED`), 기존 `confirm_rejects_when_market_closed_during_confirm_dialog`
- [X] T048 [P] [US3] 프론트 `OrderPanel` — 장 마감 시 주문 버튼 비활성 + `장 마감 · 다음 개장 HH:MM (한국시간)`(`hhmmKst`가 미국 종목도 한국시간으로 표기), 60초 폴링(`GET /api/companies/{id}/order-panel`)으로 개장 전환 반영 in `frontend/src/features/trade/OrderPanel.tsx` (FR-004, `spec/screens.md S5`)

**Checkpoint**: 닫힌 시장에서 체결 0건, 경계 1분 내 버튼 전환.

---

## Phase 6: User Story 4 - 팔고, 보유 목록과 손익을 본다 (Priority: P2)

**Goal**: 매도 시 총 입금액(체결금액 − 위탁수수료 − 거래세|SEC)이 현금에 더해지고, 수량 감소·전량 매도 시 포지션 삭제. 평단·평균 체결 환율은 매도로 변하지 않는다. 지갑 화면에 총 평가자산·손익(주가 효과 + 환율 효과 분리)·현금/주식 비율·보유 목록.

**✅ A1 종료 (2026-09-01)**: `AssetValuationService` 손익 분해와 `WalletController`를 **001이 직접 내놨다** — 003 인수도, 오너 승인 대기도 없다. T054·T055는 001 산출물로 충족되고 003은 검산 테스트(T050·F6)만 얹었다.

**Independent Test**: 미국 종목 환율 1,300 매수 → 환율 1,350·현재가 동일 → 지갑에서 총 손익 = 환율 효과, 주가 효과 = 0. 전량 매도 → 목록에서 제거.

### Tests for User Story 4 (테스트 선행) ⚠️

- [X] T049 [P] [US4] `TradingCostTest` 확장 — 국내 매도(증권거래세, `settleKrw` ₩284,330), 미국 매도(SEC 수수료, `settleKrw` ₩2,142,580), 매도 `settleKrw ≤ 0` 시 거부(현재가 0 케이스) in `backend/src/test/java/com/penguinmilk/backend/order/TradingCostTest.java` (FR-025, quickstart 검산식)
- [X] T050 [P] [US4] ★ `AssetValuationTest` 확장 — 환율 효과 = `현재가(USD) × 수량 × (fxNow − avgFxRate)`, 주가 효과 = 총 손익 − 환율 효과, 합 = 총 손익 (±1원), 국내 환율 효과 0, `cashRatioPct`·`weightPct` in `backend/src/test/java/com/penguinmilk/backend/wallet/AssetValuationTest.java` (FR-013, SC-004 — 001 T051과 같은 파일, 001 오너 조율). **001이 분해·잔차·`cashRatioPct`까지 작성** — 003은 `weightPct`(총자산 대비, 비중 합 100%)와 국내 `fxEffectKrw = 0` 1건 추가(10회차, ★ 001 소유 파일)
- [X] T051 [P] [US4] `OrderServiceIT` 확장 — 매도 시 `position.qty` 감소·현금 가산·평단/평균 환율 불변, 전량 매도 시 행 삭제(`qtyAfter==0`이면 `reduce()` 대신 `delete` — `CHECK (qty>0)`), 매도 수량 초과·미보유 시 `409 INSUFFICIENT_QTY` in `backend/src/test/java/com/penguinmilk/backend/order/OrderServiceIT.java` (FR-014, R-08). ✅ **매도 후 재매수 재누적 완료**(10회차) — 전량 매도(행 삭제) → 같은 종목 재매수 시 평단이 옛 71,000이 아니라 새 71,200으로 다시 쌓인다. 우려했던 동일 PK delete→insert는 각 요청이 `saveAndFlush`로 끝나 삭제가 먼저 플러시되므로 성립한다

### Implementation for User Story 4

- [X] T052 [US4] `TradingCost` 매도 분기 — `settleKrw = amountKrw − feeKrw − taxKrw`, `taxKrw` = 국내 `amountKrw × KR_TRANSFER_TAX` / 미국 `amountKrw × US_SEC_FEE` (`HALF_UP`), `settleKrw ≤ 0` 거부(`CustomError(VALIDATION)`) in `backend/src/main/java/com/penguinmilk/backend/order/TradingCost.java` (R-04) — **산술은 US1 T024가 선반영, 이번 회차에 `settleKrw ≤ 0` 가드 추가**
- [X] T053 [US4] `OrderService`·`OrderPlacement` 매도 분기 — `preview()`/`place()` `requireBuy` 제거·`side` 분기, 매도 시 `requireHoldingAtLeast`(preview·확정 양쪽) → `wallet.applySell` · 부분 매도 `position.reduce` / 전량 매도 `positionRepository.delete` · `orders.tax_krw` 저장 · `cashAfterKrw` 가산 · `feeLines` 2줄(commission + transferTax/secFee). `INSUFFICIENT_QTY`(409) in `backend/src/main/java/com/penguinmilk/backend/order/{OrderService,OrderPlacement}.java` (FR-025·014, R-04·R-08)
- [X] T054 [US4] ★ `AssetValuationService.valuate()` 완성 — `Valuation` 레코드에 `pnlKrw`·`pnlPct`·`priceEffectKrw`·`fxEffectKrw`·`cashRatioPct`·`positions[]`(`PositionValuation`) 추가, 환율 1회 조회·합산 후 1회 반올림 in `backend/src/main/java/com/penguinmilk/backend/wallet/AssetValuationService.java` (FR-012·013·028, R-07, `data-model.md §1-5`) — **001이 직접 완료**(2026-09-01 `dev`). 003 인수분 없음. 반올림은 "총 손익 먼저, 환율 효과가 잔차 흡수"
- [X] T055 [US4] `WalletController` `GET /api/wallet` — `AssetValuationService.valuate(walletId)` → 001 `openapi.yaml` `Wallet` 스키마, 헤더(001)와 동일 정의 — **001이 직접 완료**(`WalletService`가 live 지갑 조회). **003 몫이었던 `NfConsistencyIT` 확장 assert(F6) 추가 완료**(10회차): `GET /api/wallet`의 `totalAssetKrw`·`cashKrw`·`stockKrw`·`pnlKrw` == `valuate()`, 응답 안에서 `priceEffect + fxEffect = pnl` in `backend/src/test/java/com/penguinmilk/backend/order/NfConsistencyIT.java`. `GET /api/wallet`은 `OpenApiDiffTest.OWNED`에 이미 들어 있다(F2 충족)
- [X] T056 [P] [US4] `OrderController` `GET /api/users/me/orders` — 본인 주문 목록(성적표): `MyOrder`(`saw` + `t1{status: pending}`), 타인 이력 노출 없음, 페이지 20 in `backend/src/main/java/com/penguinmilk/backend/order/OrderController.java` (헌법 VII, R-13, depends on T013). ⚠️ **T074 선행** — `MyOrderResponse` DTO가 계약 `MyOrder`와 불일치(DTO에 `fxRate`·`amountKrw`·`feeKrw`·`taxKrw` 초과) + 경로는 004 소유(`OpenApiDiffTest.OWNED` 제외 대상)
- [X] T057 [P] [US4] 프론트 `WalletCard` — 총 평가자산·손익(금액·%)·`환율 효과` 별도 행·현금/주식 비율 바·보유 목록(`Position`, 미국 달러/원 병기) in `frontend/src/features/wallet/WalletCard.tsx` (FR-012, `spec/screens.md S10`). 데이터는 001 `useWallet`(`GET /api/wallet`) 하나 — 헤더와 같은 응답이라 두 곳이 다른 값을 못 낸다. ★ `app/wallet/page.tsx`(001 소유 라우트)에 마운트 한 줄. 비로그인 안내·`RetryCard` 실패 상태·`StaleFxBadge` 포함

**Checkpoint**: 매도·포지션 정리·지갑 손익 분해 동작. 주가+환율 = 총 손익 항등식 성립.

---

## Phase 7: User Story 5 - 확정 전에 비용과 기본 정보를 본다 (Priority: P2)

**Goal**: 매도 확인 다이얼로그에 항목별 비용(국내: 위탁수수료·증권거래세 / 미국: 위탁수수료·SEC 수수료), 매수에 시장 기본 정보 3줄. 미국 매도에 양도차익·양도소득세(22%) 금액과 3줄 안내 — **표시 전용, 잔고 무반영**. `취소`는 무변화.

**Independent Test**: 국내 매도 확인에서 위탁수수료·증권거래세 2줄 검산 → 미국 매도에서 SEC 줄 + 양도소득세 블록 → 양도소득세가 총 입금액·현금에 반영 안 됨 확인 → `취소` 후 잔고 무변화.

### Tests for User Story 5 (테스트 선행) ⚠️

- [X] T058 [P] [US5] `CapitalGainsTest` — 양도차익 = `총 입금액 − (평단 × 수량 × 평균 체결 환율)`, 세액 = `양도차익 × 22%`(`HALF_UP`), ≤0(손실·본전) 시 `taxKrw: null`, 매입원가 `HALF_UP` 경계, `notes` 단일 출처 in `backend/src/test/java/com/penguinmilk/backend/order/CapitalGainsTest.java` (FR-026, SC-012)
- [X] T059 [P] [US5] `FeeCompletenessTest` — `preview` 응답 비용 항목: 국내 매수 1줄(commission) / 국내 매도 2줄(+ transferTax) / 미국 매수 1줄 / 미국 매도 2줄(+ secFee) + 미국 매도 `capitalGains` 블록, 누락 0. **양도소득세가 `settleKrw`·`cashAfterKrw`에 반영되지 않음도 assert**(FR-026) in `backend/src/test/java/com/penguinmilk/backend/order/FeeCompletenessTest.java` (SC-011)

### Implementation for User Story 5

- [X] T060 [P] [US5] `CapitalGains` 계산 in `backend/src/main/java/com/penguinmilk/backend/order/CapitalGains.java` — `gainKrw = settleKrw − HALF_UP(avgPriceLocal × qty × avgFxRate)`, `taxKrw = gainKrw × 22%` HALF_UP(≤0이면 `null`), `notes` 3줄은 `MarketInfoText.US_SELL_CAPITAL_GAINS`(T003), 세율은 `TradingCostRates.US_CAPITAL_GAINS_TAX` (FR-026, R-09)
- [X] T061 [US5] `OrderService.preview()` 응답 확장 — `fees[]` 항목별·`marketInfo`는 **US4 T053의 `feeLines(side,…)`가 이미 제공**. 이번 회차는 `capitalGains`(미국 매도만) 배선 + `requireHoldingAtLeast`가 `Position`을 반환하도록 변경(평단·평균 환율 재사용) in `backend/src/main/java/com/penguinmilk/backend/order/OrderService.java` (FR-023·024·026, R-09·R-13)
- [X] T062 [P] [US5] 프론트 `TradeConfirmDialog` 완성 — 매도 비용 2줄(`FeeBreakdown`이 국내 증권거래세 / 미국 SEC로 분기), 매수 시장 기본 정보 3줄, 미국 매도 양도소득세 블록(양도차익 + 세액 또는 `해당 없음 (손실 매도)` + 안내 3줄), `취소`·바깥 클릭 무변화 in `frontend/src/features/trade/TradeConfirmDialog.tsx` (FR-023·024, `spec/plan.md §7-1`)

**Checkpoint**: 매수·매도 확인 다이얼로그가 학습 정보를 완전히 표시. 양도소득세는 표시만.

---

## Phase 8: User Story 6 - 컷인 연출 (Priority: P3)

**Goal**: `TradeResultDialog`가 뜨는 순간 조건(①②④⑧)이 맞으면 화면 측면에서 이미지가 슬라이드 인, 1.2초 후 자동 퇴장. z-45 별도 층, `pointer-events:none`, 클릭 즉시 제거. 확인 다이얼로그엔 안 붙음. 이미지가 없어도 매매 정상.

**Independent Test**: 첫 매수 체결 → 컷인 등장 → 1.2초 후 퇴장. 컷인 표시 중 `확인` 클릭 → 정상. 이미지 파일 제거 후 재시도 → 다이얼로그만 정상.

### Tests for User Story 6 (테스트 선행) ⚠️

- [X] T063 [P] [US6] `CutInRuleTest` — 조건 ①(첫 매수)·②(직전 5거래일 −5%↓ 매수)·④(+10%↑ 익절)·⑧(한 종목 80%↑) 판정 + 임계값 경계(−5 / +10 / 80 포함, 바로 아래는 미발동), 매수·매도 적용 대상 구분, 동시 충족 시 우선순위 ①→⑧ 1개, 판정 데이터 결측 시 `null` in `backend/src/test/java/com/penguinmilk/backend/order/CutInRuleTest.java` (FR-016·017, R-11). ⚠️ **"같은 조건 하루 1회" 미구현** — 표시 이력 저장 위치 미정(아래 T064 참조)

### Implementation for User Story 6

- [X] T064 [P] [US6] `CutInRule.decide(Context)` — **순수 함수**(조회는 호출부). `Context(sell, firstBuy, fiveDayChangePct, realizedGainPct, holdingWeightPct)` → 우선순위 최상 1개 또는 `null`. 임계값 상수 `-5` / `+10` / `80`(constants.md §4). `null` 필드 = 판정 데이터 없음 → 불충족 in `backend/src/main/java/com/penguinmilk/backend/order/CutInRule.java` (R-11, T004 상수 맵 위에)
  - ⚠️ **"같은 조건 하루 1회" 미해결** — 컷인 전용 테이블·이벤트는 헌법 V로 기각됐고 `backend.order`는 Redis 직접 접근 금지(헌법 VI, `ConstitutionArchTest`). 표시 이력을 어디에 둘지(예: `quote`/`fx`처럼 허용 패키지의 얇은 컴포넌트, 또는 004 소관) **오너 결정 필요**. 결정 전까지 조건 충족 시 매번 발동한다 — 연출 과다일 뿐 체결·잔고에는 무영향
- [X] T065 [US6] `OrderService.place()` — `OrderResult.cutIn` 채우기(①②④⑧ 판정 결과 `{key}` 또는 null), 판정 데이터 조회 실패 시 `RuntimeException`을 삼키고 컷인만 생략(체결 정상) in `backend/src/main/java/com/penguinmilk/backend/order/OrderService.java` (FR-016·018). `DailyPriceRepository`(② 일봉 6개)·`AssetValuationService.valuate().totalAssetKrw`(⑧ 비중, ★ A1의 `weightPct` 없이 직접 계산) 주입. `OrderPlacement.Placed`에 `avgPriceLocalBefore` 추가(④ 익절률 — 전량 매도로 행이 사라져도 남게). 재도착(200) 응답은 컷인 없음
- [X] T066 [P] [US6] 프론트 `CutInLayer` — `fixed z-[45] pointer-events-none`, 좌측 중앙, `w-[280px]`, 1.2초 1회 슬라이드 인·자동 퇴장, 클릭 즉시 제거, `TradeResultDialog`에만 마운트 in `frontend/src/features/trade/CutInLayer.tsx` (FR-016, `spec/screens.md S7 ②`). 키프레임은 컴포넌트 안 `<style>` — 001 소유 `globals.css`를 건드리지 않는다
- [X] T067 [P] [US6] 프론트 `CutInLayer` — `OrderResult.cutIn.key` → `/cutin/{key}.png`, **파일 부재 시 `onError`로 조용히 미표시**(오류 없음), `cutIn == null` 시 미표시 in `frontend/src/features/trade/CutInLayer.tsx` (FR-018). ⚠️ 이미지 4종은 3주차 제작(D0 #6) — 지금은 `public/cutin/`이 비어 있어 항상 조용히 넘어간다

**Checkpoint**: 모든 스토리 독립 동작. 컷인 없이도 매매 100%.

---

## Phase 9: Polish & Cross-Cutting Concerns

**Purpose**: 스토리 전반 검증·정리

- [X] T068 [P] Edge Case 테스트 — 현재가 실패(`503 QUOTE_UNAVAILABLE`, `retryable: true`), **소수점 수량 거부**(`400 VALIDATION`, 잘려서 체결되지 않음까지 assert), `qty ≤ 0` 거부, 매도 총 입금액 ≤0 거부(`400`), 비용 원 단위 미만 시 `₩0`·차감 0 in `backend/src/test/java/com/penguinmilk/backend/order/OrderEdgeCaseIT.java` (spec Edge Cases). 확인 다이얼로그 중 장 마감·현금 소진(`409`)은 `OrderServiceIT`가 확정 경로로 이미 덮어 중복하지 않음
  - ★ **001 소유 `application.yml` additive 1건** — `spring.jackson.deserialization.accept-float-as-int: false`. Jackson 기본값이 켜져 있어 `qty: 1.5`가 **조용히 `1`로 잘려 체결**되고 있었다(spec Edge Case "소수점 수량 거부" 위반). 이 회차에서 발견·수정
- [X] T069 [P] 요율 단일 출처 정적 검사 — `src/main/java`·`src/main/resources`(`.java`·`.yml`·`.sql` 등)를 훑어 `TradingCostRates` 밖에 §14 요율 리터럴이 없는지. 앞뒤 숫자·점 lookaround로 `10.001`·`0.0015` 같은 부분 매칭 제외. 가드가 헛돌지 않게 "지키는 리터럴이 실제로 상수 파일에 있는지"도 함께 검사 in `backend/src/test/java/com/penguinmilk/backend/order/TradingCostRatesGuardTest.java` (FR-027, 헌법 추가 제약)
- [X] T070 [P] `ConstitutionArchTest` + `OpenApiDiffTest` 통과 확인 — 매 `./gradlew check`에서 초록. `backend.order`는 `fx.FxRate`·`RedisTemplate`·`EntityManager` 직접 접근이 없고, 컨트롤러 3종은 리포지토리를 주입받지 않는다(헌법 III·VI). 구현된 주문 경로 3개는 계약에 존재(`implementedPathsMustExistInContract`)
  - ⚠️ **잔여**: 주문 엔드포인트는 `OpenApiDiffTest.OWNED`에 없어 **200 응답 스키마 딥 대조가 안 걸린다**. springdoc이 `order.dto.CompanyRef`와 001 `CompanyService.CompanyRef`를 `CompanyRef`/`CompanyRef_1`로 쪼개는 문제도 그대로다. 둘 다 **T074 계약 정합**과 함께 처리(계약에 `fees[]`·`409`가 들어가야 `OWNED` 승격이 의미가 있다)
- [X] T071 [P] 주문 폭주 시 조회 지연 없음 — 체결 응답 동기 반환, `order.placed` 발행이 응답을 막지 않음(커밋 후 비동기 or no-op) 검증 in `backend/src/test/java/com/penguinmilk/backend/order/OrderThroughputIT.java` (FR-009, SC-009). **시간을 재지 않고 구조를 고정한다** — 결과가 같은 응답에 담기는지(202+폴링이 아님) · 발행이 주문 행 생성 뒤인지 · 재도착은 재발행하지 않는지 · 20건 연속 체결 후에도 지갑·패널이 마지막 응답과 일치하는지. 발행 실패가 체결을 되돌리지 않는다는 계약은 `OrderPlacedProducerTest`(신규, 컨테이너 불필요)가 맡는다
- [ ] T072 `NfConsistencyIT`를 CI 필수 잡으로 등록 — 실패 시 머지 차단 in `.gitlab-ci.yml` 또는 Jenkins 파이프라인 정의 (헌법 IX, `runbook/ci-cd-status.md`, 008 FR-016). 📌 2026-09-02 확인: `Jenkinsfile` test 스테이지가 backend 변경 시 `gradlew check`를 돌리므로 **`NfConsistencyIT` 실패 = 파이프라인 실패**는 이미 성립한다. 남은 것은 **GitLab 쪽 "파이프라인 성공해야 머지" 설정**(레포 설정이라 코드로 못 박는다) 확인 한 번
- [ ] T073 [P] [quickstart.md](./quickstart.md) 전체 수동 시나리오 검증 (US1~US6 + 검산식 표 + `./gradlew check` 녹색) in `specs/003-trading/quickstart.md`
  - ✅ **2026-09-02 1차 — 비로그인 경로까지 확인**(`docker compose --profile core up -d` → http://localhost, 프론트 이미지는 T079 마운트 포함). `/stocks/34`(KT)에서 **주문 패널이 실제로 렌더링**됐다: 매수/매도 토글·수량 스테퍼·`₩169,434`(국내라 달러 병기 없음)·현재가 행이 서버 값으로 채워지고, 장중이라 버튼 활성(KR 09:00–15:30). **비로그인 `매수` 클릭 시 확인 다이얼로그가 열리지 않았다**(C2·FR-020 — `AUTH_REQUIRED_EVENT`만 나가고 001 `LoginDialog`가 아직 없어 화면 변화 없음). `/wallet`은 `로그인하면 내 지갑을 볼 수 있어요` 안내.
  - ⏳ **남은 것은 로그인 이후 전 구간** — 체결 검산(213,600 / 32 / 213,632), 확인·결과 다이얼로그, 컷인, 지갑 손익 분해. Google OAuth 로컬 자격증명이 필요하다.
- [X] T074 001 계약 정합 docs MR — `specs/001-foundation/contracts/openapi.yaml` 주문 엔드포인트 응답 `422` → `409`/`503`(`ErrorCode` 정렬, R-17), `Costs`에 `fees[]` 추가 여부 결정 (`contracts/README.md` 정합 2건 — 001 오너 승인, 코드 MR과 분리)
- [X] T075 docs MR 트래킹 — `arch/api.md`·`arch/data-model.md`에 003 엔드포인트 반영, 001 `spec.md` Key Entities 산문에 `fee_krw`·`tax_krw` 한 줄 추가(스키마는 이미 반영됨 — `data-model.md §0`) (헌법 I·워크플로 — 코드 MR과 분리). ⚠️ 2026-09-02 확인: `arch/api.md`에 003 주문 엔드포인트가 없었다 — 2026-09-17에 기획 문서를 더 두지 않기로 해 그대로 닫는다. 계약의 진실은 `specs/001-foundation/contracts/openapi.yaml`이다
- [X] T076 [P] 프론트 체결 후 무효화 배선 — `useOrderFlow.confirm()` 성공 직후 001 `invalidateAfterTrade(queryClient, companyId, userId)` 호출(`lib/queryKeys.ts`가 지갑·주문패널·시세·성적표·랭킹 키를 한 곳에서 관리한다), `OrderPanel`의 수동 `fetch`+`setInterval`을 `useQuery(qk.companyOrderPanel)`로 교체해 같은 무효화에 딸려 오게 in `frontend/src/features/trade/{useOrderFlow.ts,OrderPanel.tsx}` (FR-009·012). **이게 없으면 체결해도 헤더 총 평가자산이 옛 잔고로 남는다** — 001 셸이 003용으로 만들어 둔 함수를 아무도 부르지 않던 상태였다
- [X] T077 [P] 표기 단일화 — `features/trade/format.ts`의 원화·시각 포맷을 001 `lib/format`(`formatKrw`·`formatHhmm`)에 위임, 환율은 `formatRate`(`₩1,384.20`), 손으로 쓴 `⚠ 환율 정보가 지연되고 있습니다`를 001 `StaleFxBadge`로 교체 in `frontend/src/features/trade/{format.ts,TradeConfirmDialog.tsx,TradeResultDialog.tsx}` (헌법 II — 같은 숫자·같은 경고는 화면마다 같은 모양이어야 한다)
- [X] T078 [P] `WalletCard` 컴포넌트 테스트 4건 — 총자산·손익·환율 효과 행, 비율 바(`cashRatioPct`에서 오고 프론트가 다시 계산하지 않는다), 미국만 달러 병기, 비로그인 안내 in `frontend/src/features/wallet/__tests__/WalletCard.test.tsx`. CI가 `pnpm test`/`pnpm lint`를 돈다(`Jenkinsfile` test 스테이지)
- [X] T079 `OrderPanel` 마운트 — 002가 `StockDetailShell`에 비워 둔 `lg:` 우측 열(`aside`, 320px)에 `<OrderPanel companyId={companyId} />`. 패널이 자기 데이터를 직접 가져오므로 002가 넘길 props는 없다. `StockDetailShell.test.tsx` 2건이 **마운트를 고정한다** — 패널이 `/api/companies/42/order-panel`을 실제로 부르는지 + 002의 영역 배치(현재가·차트·뉴스·지표)가 그대로인지. 📌 `lg:` 미만(모바일)은 T081
- [X] T080 [P] `DualCurrency` — 원화 크게 + 달러 작게 병기 (`frontend/AGENTS.md §5`가 003 몫으로 예고). `OrderPanel` 예상 금액이 이걸 쓴다 in `frontend/src/features/trade/DualCurrency.tsx` (FR-011). ⚠️ **`WalletCard` 보유 목록에는 쓰지 않았다** — 그 행의 `$412.30`은 평가액이 아니라 **현재가**라 "같은 금액의 두 표기"가 아니다. 붙여 두면 `₩1,608,588 = $412.30`으로 읽힌다. 대신 `현재가` 라벨을 붙였다
- [X] T081 모바일 주문 진입 — `lg:` 미만 하단 고정 CTA 바(72px, 현재가 + 매도/매수) → 탭하면 `OrderPanel`이 바텀시트로 in `frontend/src/features/trade/MobileOrderBar.tsx` (`screens.md S5`·§8 S5b). 002가 `pb-[72px]`로 비워 둔 자리에 앉는다. 곁들여: `DialogShell`이 모바일에서 **풀 바텀시트**(상단 `rounded-3xl` + 핸들, §8 S7)로, `OrderPanel`에 `initialSide`(바의 `매도`가 매도 상태로 열려야 한다) + 토글 `aria-pressed`(§6). 테스트 5건
- [X] T082 [P] 주문 패널 조회를 `lib` 훅으로 — `useOrderPanel(companyId)` in `frontend/src/lib/trade.ts`. **`OrderPanel`이 `api.get`을 직접 부르던 것은 AGENTS.md §4 위반**이었고, T081로 소비자가 둘(패널·CTA 바)이 되면서 키 중복까지 생길 참이었다. 훅 하나로 모아 같은 키를 공유한다 — 한 화면에서 현재가가 갈리지 않고 체결 후 무효화도 둘 다 듣는다

---

## Phase 10: 마감 중 종가 매매 (2026-09-17 개정)

**Purpose**: 장이 닫혀 있어도 그 시장의 마지막 종가로 즉시 체결한다 (spec Clarifications 2026-09-17, FR-002·003·004·031·032, SC-003·SC-013).

**왜 뒤늦게 붙는가**: US3가 원래 "장이 닫혀 있으면 살 수 없다"였다. 두 시장이 모두 닫힌 시간대가 하루의 대부분이라 그 규칙이 서비스를 못 쓰게 만든다는 것이 드러나 스토리를 뒤집었다. **체결 코어는 손대지 않는다** — `OrderPlacement.Fill`이 이미 "가격·환율·시각은 호출자가 정한다"로 갈라져 있고(009 리플레이가 주차 종가로 같은 `settle()`을 탄다), 이 개정은 그 호출자가 무엇을 넣을지만 바꾼다.

### 조사 — 이게 먼저다 ⚠️

- [ ] T083 **마감 후 국내 현재가 실측** — 15:30 이후 KIS 국내 `inquire-price`를 찍어 `stck_prpr`이 그날 종가로 고정되는지, 값이 비지 않는지 확인하고 결과를 spec Assumptions에 적는다 (spec FR-031 전제). **이 결과가 나머지 전부의 전제다** — 값이 비면 FR-031의 소스를 `daily_price` + 공백 보정으로 다시 정해야 한다. 미국은 `price_kis.fetch_quote` 주석에 실측이 이미 있다(`장 마감 후에도 last에 마지막 체결가가 남는다`)
- [X] ~~T084 [P] `spec/plan.md §15` NON-GOAL 원문 확인~~ — **2026-09-17 닫힘. 원문을 볼 수 없다**(기획 문서 중단). **우리가 만드는 것은 예약 주문이 아니라 즉시 체결**이라 "예약 주문 없음"과 충돌하지 않는다는 판단은 그대로 둔다. 헌법 본문을 훑어 확인한 결과 마감 중 매매를 막는 조항은 없고, 원칙 V 첫 항목이 그 §15 목록에 기대고 있으나 목록을 볼 수 없어 **어떻게 다시 세울지는 팀 판단으로 넘겼다**(헌법 Sync Impact Report 2026-09-17). 뒤집을 근거가 나오면 그때 헌법 개정 MR이 선행한다
- [ ] T085 [P] 마감 시간대 시세 키 생존 확인 — pm에서 마감 후 `TTL price:KR:*`를 재고, 수집이 멈췄을 때 몇 분 만에 사라지는지 확인한다 (spec Assumptions "마감 시간대에는 시세 키의 수명이 그 구간 전체를 덮어야 한다"). **여기서 막히면 마감 매매가 열리자마자 막히는 시간대가 생긴다** — 007·011 소관이므로 결과를 그쪽에 넘긴다

### 계약

- [X] T086 [P] `OrderPanel`에 체결 기준 표시를 더한다 — `priceBasis: "live" | "close"` in `specs/003-trading/contracts/orders.openapi.yaml` + `specs/001-foundation/contracts/openapi.yaml` (spec FR-004). **`Quote`에 넣지 않는다** — 그 스키마는 시세의 성질이고, 기준 선택은 주문 패널의 판단이다. `market.open`은 그대로 둔다(안내에 계속 쓴다)

### 테스트 선행 ⚠️ — 돈 경로다 (헌법 IX)

- [X] T087 [P] 마감 중 체결 통합 테스트 — 고정 시계로 ① 견적이 409가 아니라 종가를 준다 ② 체결가가 현재가 계약의 값과 같다 ③ `priceBasis: "close"`가 응답에 실린다 ④ 마감 중 현재가 실패는 그대로 503 in `backend/src/test/java/com/penguinmilk/backend/order/{OrderServiceIT,OrderEdgeCaseIT}.java` (spec FR-031, SC-003). 📌 **새 파일(`AfterHoursOrderIT`) 대신 기존 IT에 넣었다** — 뒤집힌 단언들이 원래 있던 자리 바로 옆에 서야 "여기가 바뀐 경계"가 보인다. 마감 중 현재가 실패(503)만 `OrderEdgeCaseIT`로 갔다(그 파일이 503 경로를 모아 둔 곳이다)
- [X] T088 [P] 경계 시각 테스트를 **뒤집는다** — 기존 `MarketHoursTest`·`OrderServiceIT`의 "마감이면 `MARKET_CLOSED`" 단언을 지우지 말고 "마감이면 종가 체결"로 고쳐 의도를 남긴다. 15:29:59 → `live`, 15:30:00 → `close` in `backend/src/test/java/com/penguinmilk/backend/order/{MarketHoursTest,OrderServiceIT}.java` (spec Edge Case "장 개폐 경계 시각")
- [X] T089 [P] **주말 체결의 T+1 채점** 단위 테스트 — 금요일 마감 후 토요일 체결(금요일 종가)의 T+1이 월요일 종가인지. `marketDate`가 거래일이 아닌 날을 돌려줄 때 `nextTradingDay`가 제대로 건너뛰는지 in `backend/src/test/java/com/penguinmilk/backend/scoring/ScoringEngineTest.java` (spec Edge Case "주말·공휴일 체결의 T+1 채점", 004 FR-018). **지금 비어 있는 자리다** — 마감 매매를 열기 전에는 주말 체결 자체가 없어서 아무도 밟지 않았다
- [X] T090 [P] NF-01 환율 일관성 — 미국 종목 마감 후 체결이 게이트를 통과하는지 in `backend/src/test/java/com/penguinmilk/backend/nf/NfConsistencyIT.java` (헌법 IX, 008 FR-016). 주말에는 금요일 고시가 `stale`로 유지되므로 그 경로가 막히지 않는 것까지 본다

### 구현 — 백엔드

- [X] T091 마이그레이션 `V8__주문에_마감_중_체결_여부를_남긴다.sql` — `orders.after_hours BOOLEAN NOT NULL DEFAULT false` in `backend/src/main/resources/db/migration/` (spec FR-032). `V1`은 동결이므로 새 `Vn`이다(`db/migration/README.md`). ⚠️ **seed `R__*.sql`은 건드리지 않는다** — 내용이 바뀌면 체크섬이 달라져 `TRUNCATE`가 다시 돈다(AGENTS.md)
- [X] T092 `Fill`에 기준 구분을 더한다 — `Fill.afterHours(closePrice, fx, now, per, pbr)` 팩토리와 `afterHours` 필드. `settle()` 본문은 **한 줄도 고치지 않는다** — 저장만 한 칸 늘어난다 in `backend/src/main/java/com/penguinmilk/backend/order/OrderPlacement.java` (spec FR-031·032)
- [X] T093 확정 경로의 `MARKET_CLOSED`를 기준값 분기로 바꾼다 — `OrderPlacement.execute`의 `if (!marketHours.isOpen(...)) throw`를 지우고, 판정 결과로 `Fill.live` / `Fill.afterHours`를 고른다. **개폐 판정은 같은 시계로 계속 읽는다**(`Clock` 주입) in `backend/src/main/java/com/penguinmilk/backend/order/OrderPlacement.java` (spec FR-002·003)
- [X] T094 견적 경로도 같이 — `OrderService.preview`의 `MARKET_CLOSED`를 지우고 응답에 `priceBasis`를 싣는다 in `backend/src/main/java/com/penguinmilk/backend/order/OrderService.java` (spec FR-004)
- [X] T095 [P] 주문 패널 응답에 `priceBasis` — `open=false`여도 `quote`·`maxBuyQty`가 채워지는지 확인(지금도 `quote`는 실린다) in `backend/src/main/java/com/penguinmilk/backend/order/OrderPanelService.java` (spec FR-004)
- [X] T096 [P] 시장별 기본 정보 3줄 문구 교체 — `~에만 거래됩니다` → `~에 거래되고, 그 밖의 시간에는 종가로 체결됩니다` in `backend/src/main/java/com/penguinmilk/backend/order/MarketInfoText.java` (spec Assumptions). **이 문구는 매수 확인 다이얼로그에 그대로 뜬다** — 마감 중에 "거래할 수 없다"로 읽히면 안 된다

### 구현 — 화면

- [X] T097 `tradable`에서 개폐를 뺀다 — `panel.market.open && ...` → `panel.quote !== null && (!us || panel.fx !== null)` in `frontend/src/features/trade/OrderPanel.tsx` (spec FR-004)
- [X] T098 `장 마감` 배지를 **`다음 개장 HH:MM (한국시간)` 한 줄로 바꾼다** in `frontend/src/features/trade/OrderPanel.tsx`·`MobileOrderBar.tsx` (spec FR-004). 📌 **오너 확인으로 두 번 좁혔다**(2026-09-17): 처음에는 `장 마감 · 종가 <금액>으로 체결됩니다 · 다음 개장 …` 한 줄이었고, 다음에 `장 마감`을 빼고 두 줄로 나눴으며, 마지막에 금액 줄도 뺐다. 금액은 바로 위 `현재가` 줄이 이미 같은 수를 보여 주고, `장 마감`은 버튼이 활성인 것과 어긋난다. **체결 기준을 말하는 자리는 확인 다이얼로그 하나로 남겼다**(T099)
- [X] T099 확인 다이얼로그에도 같은 표시 — 확정 버튼 바로 위에 종가 체결임을 적는다 in `frontend/src/features/trade/TradeConfirmDialog.tsx` (spec SC-013 "사용자가 본 값과 체결값이 어긋난 사례 0건"). **패널에만 적고 다이얼로그에 안 적으면 확정 직전 화면에서 그 사실이 사라진다**
- [X] T100 [P] 프론트 테스트 — 마감 상태에서 버튼이 활성이고 종가 문구가 뜨는지, 개장 상태에서는 안 뜨는지 in `frontend/src/features/trade/__tests__/OrderPanel.test.tsx`

### 검증

- [ ] T101 시계를 마감 후로 고정해 국내·미국 각각 매수·매도 한 번씩 체결하고, `orders` 행의 `price_local`이 그 시각 현재가 계약 값과 같은지 SQL로 대조 (spec SC-003)
  - ✅ **2026-09-17 부분 확인 — 체결 앞까지**. 로컬 백엔드(18090, V8 적용)와 개발 서버(3601)로 실측했다. 미국장이 닫혀 있는 시각이라 `GET /api/companies/5/order-panel`이 `open=false`·`priceBasis=close`·`quote=205.8345 USD`·`fx=1384.2`를 내고, 화면에 `다음 개장 22:30 (한국시간)`이 뜨며 **매수 버튼에 `disabled` 속성이 없다**(헤드리스 DOM 대조). 같은 시각 국내 종목(34)은 장중이라 마감 안내가 0건이다.
  - ⏳ **남은 것은 실제 체결 한 번과 `orders` 행 대조** — 구글 OAuth 로컬 자격증명이 필요하다(T073·001 T078과 같은 이유). IT는 이미 덮고 있다(`confirm_fills_at_close_when_market_shuts_during_confirm_dialog`가 `after_hours=true`를, `preview_quotes_at_close_when_market_shut`이 체결가 = 현재가 계약 값을 단언한다)
- [ ] T102 다음 날 `daily_price`가 들어온 뒤 그 주문들이 정상 채점되는지 확인 — `scored_at`이 채워지고 `score_return`이 T+1 종가 기준인지 (spec Edge Case, 004 FR-018)

**Checkpoint**: 장이 닫힌 시간대에 매매가 되고, 사용자가 본 금액으로 체결되며, 마감 중 체결임이 주문 행에 남는다.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: 의존 없음 — 즉시 시작. T005는 ★ 001 `build.gradle.kts`
- **Foundational (Phase 2)**: Setup 후 — **모든 스토리 차단.** T007·T008(돈 경로 테스트) → T010·T011 구현. T009~T015는 ★ 001 소유 파일 additive (001 오너 리뷰). T017 depends T005·T016
- **User Stories (Phase 3~8)**: Foundational 후
  - US1(P1) → US2(P1)는 US1의 `TradingCost`·`OrderService`·`OrderController`·다이얼로그를 확장 → US1 다음
  - US3(P2)는 Foundational + US1 후 (US1의 `MarketHours.isOpen`·`OrderService.place` 재검사에 훅만 추가)
  - US4(P2)는 US1(체결) + US2(환율) 권장. `AssetValuationService`·`WalletController`는 **001이 완료**(A1 종료)
  - US5(P2)는 US4(매도 비용) + US2(환율). `preview` 응답·확인 다이얼로그 확장
  - US6(P3)는 US1(결과 다이얼로그) + US4(`AssetValuationService` — ⑧ 판정). 연출 층
- **Polish (Phase 9)**: 원하는 스토리 완료 후. T072는 US2(NF-01) 후

### User Story Dependencies

- **US1 (P1)**: Foundational 후. 다른 스토리 의존 없음 🎯 MVP
- **US2 (P1)**: US1 확장 (공유 파일: `TradingCost.java`·`OrderService.java`·`OrderController.java`·`TradeConfirmDialog.tsx`·`TradeResultDialog.tsx`). 순차
- **US3 (P2)**: Foundational 후 대체로 독립. `MarketHours.java`(US1이 `isOpen`, US3이 `nextOpenAt`)·`OrderPanelService.java` 공유
- **US4 (P2)**: US1 + US2 권장. `TradingCost.java`·`OrderService.java` 공유. `AssetValuationService.java`·`WalletController.java`는 001 산출물(A1 종료) — 003은 `AssetValuationTest`에 검산만 얹는다(★ 001 소유 파일)
- **US5 (P2)**: US4 + US2. `OrderService.preview()`·`TradeConfirmDialog.tsx` 확장
- **US6 (P3)**: US1 + US4. `OrderService.place()` 공유. 완전 분리된 연출 층

### Within Each User Story

- 테스트 먼저 작성·FAIL 확인 → 상수/유틸 → 서비스 → 엔드포인트 → 프론트 → 통합
- 같은 파일을 만지는 태스크는 순차 (`OrderService.java`·`TradingCost.java`·`OrderController.java`·`TradeConfirmDialog.tsx`·`AssetValuationService.java`)

### Parallel Opportunities

- Setup: T002·T003·T004·T005·T006 전부 병렬
- Foundational: T007·T008(테스트) 병렬 → T009 먼저(`Order.record`를 T030이 참조) → T010·T011·T012·T013·T014·T015·T018 병렬 → T016→T017
- 각 스토리의 `[P]` 테스트는 함께 실행
- US3는 US1과 대체로 독립 — 팀 여력 시 병렬
- 프론트 컴포넌트(`OrderPanel`·`CutInLayer`·`WalletCard`)는 서로 다른 파일이라 병렬 (전부 001 셸 후)

---

## Parallel Example: User Story 1

```bash
# US1 테스트 먼저 (함께):
Task: "TradingCostTest 국내 매수 검산 in backend/src/test/java/com/penguinmilk/backend/order/TradingCostTest.java"
Task: "MaxQuantityTest in backend/src/test/java/com/penguinmilk/backend/order/MaxQuantityTest.java"
Task: "IdempotencyTest in backend/src/test/java/com/penguinmilk/backend/order/IdempotencyTest.java"
Task: "OrderServiceIT 원자 체결 in backend/src/test/java/com/penguinmilk/backend/order/OrderServiceIT.java"
Task: "OrderContractTest in backend/src/test/java/com/penguinmilk/backend/order/OrderContractTest.java"

# US1 상수/유틸 (함께):
Task: "TradingCost 국내 비용 정산 in backend/src/main/java/com/penguinmilk/backend/order/TradingCost.java"
Task: "MaxQuantity 산식 in backend/src/main/java/com/penguinmilk/backend/order/MaxQuantity.java"
Task: "Idempotency in backend/src/main/java/com/penguinmilk/backend/order/Idempotency.java"
Task: "MarketHours.isOpen in backend/src/main/java/com/penguinmilk/backend/order/MarketHours.java"

# US1 프론트 컴포넌트 (함께, 001 셸 후):
Task: "OrderPanel in frontend/src/features/trade/OrderPanel.tsx"
Task: "TradeConfirmDialog 매수 in frontend/src/features/trade/TradeConfirmDialog.tsx"
Task: "TradeResultDialog in frontend/src/features/trade/TradeResultDialog.tsx"
```

---

## Implementation Strategy

### MVP First (User Story 1 + 2)

1. Phase 1 Setup → Phase 2 Foundational (CRITICAL, T007·T008 테스트 선행, ★ 001 오너 리뷰 포함)
2. Phase 3 US1 — 국내 종목 매수 확인→체결→결과 (백엔드 + 목 서버)
3. **STOP & VALIDATE**: quickstart 시나리오 1 (국내 매수 검산)
4. Phase 4 US2 — 미국 종목 환율 + NF-01
5. **STOP & VALIDATE**: 시나리오 2 + `NfConsistencyIT`
6. 데모 (매수 MVP)

### Incremental Delivery

1. Setup + Foundational → 기반 준비
2. US1 → 시나리오 1 → 데모 (국내 매수)
3. US2 → 시나리오 2 + NF-01 → 데모 (미국 매수, 환율)
4. US3 → 시나리오 3 → 데모 (장 마감 게이트)
5. US4 → 시나리오 4 → 데모 (매도 + 지갑 손익 분해) — **★ A1 승인 후**
6. US5 → 시나리오 5 → 데모 (비용 상세 + 양도소득세)
7. US6 → 시나리오 6 → 데모 (컷인)
8. Polish → NF-01 CI 게이트, Edge Cases, 계약 정합 docs MR

### 돈 경로 규칙 (헌법 IX·워크플로)

- 돈 경로 계산 태스크는 **테스트가 먼저** — Foundational T007·T008, US1 T019~T023, US2 T037~T039, US4 T049~T051, US5 T058~T059. FAIL 확인 후 구현.
- 관련 MR은 **리뷰어 2명**.
- `NfConsistencyIT`·`TradingCostTest` 실패는 머지 차단.
- 요율은 `TradingCostRates` → `spec/plan.md §14` 한 곳 (T069 정적 검사).
- ★ 001 소유 파일 변경(T005·T009~T015·T050·T068의 `application.yml`·T057의 `app/wallet/page.tsx`)은 001 오너 리뷰. **A1(인수)은 종료 — 001이 직접 구현했다.**

---

## Notes

- `[P]` = 다른 파일, 미완 태스크 의존 없음
- `[Story]` 라벨은 추적용 — Setup·Foundational·Polish는 라벨 없음
- **★** = 001 소유 파일 additive 변경 — 001 오너 리뷰 (`research.md` R-16). **A1은 2026-09-01 종료** — 001이 `AssetValuationService`·`WalletController`를 직접 냈다
- 001 셸 도착분: `layout.tsx`·`client.ts`·`Header`·`lib/{format,session,fx,queryKeys,perf}`·`StaleFxBadge`·`RetryCard`·`/wallet` 라우트. **아직 없는 것: `useRequireLogin`·`LoginDialog`** — `OrderPanel`은 `client.ts`가 정의한 `AUTH_REQUIRED_EVENT`를 직접 쏜다(001이 훅을 내놓으면 `submit()` 한 줄 교체)
- 스키마·seed 파일 생성 없음 — `V1__baseline.sql`·`seed/R__*` 재사용 (`data-model.md §0·§5`)
- 에러 코드는 `backend.common.error.ErrorCode` 재사용 (`MARKET_CLOSED`·`INSUFFICIENT_CASH`·`INSUFFICIENT_QTY` = 409, `FX_UNAVAILABLE`·`QUOTE_UNAVAILABLE` = 503) — 새 코드 없음 (R-17)
- `order.placed` 프로듀서 게이트는 **`penguin.events.enabled` 프로퍼티 단일** (U1). `NoOpOrderPlacedProducer` = 없음/false, `KafkaOrderPlacedProducer` = true. `@Profile` 안 씀
- 체결 후 커밋 → 이벤트 발행 순서 (T032). 이벤트 발행 실패가 체결을 롤백하지 않는다. 컨슈머는 004
- 각 체크포인트에서 멈춰 스토리 독립 검증 가능

## 진행 상태 — T056·T074·T075 (2026-09-02)

**003 잔여가 5건 → 2건이 됐다**(T072·T073). 004 오너가 진행했고 003 오너 리뷰가 필요하다.

### T056 — 004가 이미 구현했다

`GET /api/users/me/orders`는 004 US5에서 `scoring` 패키지에 만들었다
(`MyOrdersService`·`MyOrdersController`, MR !102). 이 태스크가 스스로 적어 둔 대로
**경로가 004 소유**여서 그쪽에서 채우는 것이 맞았고, 003이 만들어 둔
`order/dto/MyOrderResponse`는 계약과 어긋나 있어(초과 필드 4개) 그때 삭제했다.

계약 검사(`RankingContractTest`)가 이 경로를 필수로 대조한다 — 사라지거나 계약과 어긋나면
빌드가 빨갛게 된다.

### T074 — 계약이 내지 않는 상태 코드를 약속하고 있었다

| 항목 | 전 | 후 |
| --- | --- | --- |
| 주문 두 경로의 업무 규칙 위반 | `422` | **`409`** |
| `Costs.fees[]` | 없음 | **추가** |

**`422`는 구현이 한 번도 내지 않는 코드였다.** `ErrorCode`가 `MARKET_CLOSED`·
`INSUFFICIENT_CASH`·`INSUFFICIENT_QTY`를 `CONFLICT`(409)로, `FX_UNAVAILABLE`·
`QUOTE_UNAVAILABLE`을 `SERVICE_UNAVAILABLE`(503)로 갖고 있다. 프론트가 상태 코드로 분기하지
않아(`code`·`retryable`을 본다) 실사용 버그로 드러나지는 않았지만, 계약이 거짓을 말하고 있었다
— 헌법 I이 금지하는 상태다. `FX_UNAVAILABLE`을 409에서 뺀 것도 같은 이유다(그것은 503이다).

**`fees[]`는 서버가 이미 보내고 있었다.** `OrderPreviewResponse`·`OrderResultResponse`에
`List<FeeLine>`이 있는데 계약에 없어 프론트가 타입으로 받지 못했다. 그 결과
`FeeBreakdown.tsx`가 *"요율까지 붙은 라벨은 서버 `fees[].label`에 있으나 계약에 없어 아직
못 쓴다"*는 주석을 달고 요율 없는 라벨을 그리고 있었다. 넣지 않으면 화면이 `0.015%`를
직접 적게 되고, 그러면 요율 상수가 `TradingCostRates`와 화면 두 곳이 된다.

`key`(`commission`·`transferTax`·`secFee`)를 함께 둔 이유는 화면이 **라벨 문자열로 분기하지
않게** 하기 위해서다 — 라벨은 요율이 바뀌면 함께 바뀐다.

`pnpm gen:api`로 `schema.d.ts`를 재생성했다. `tsc --noEmit` 0건, 거래 테스트 11건 통과 —
`Costs`에 필수 필드가 하나 늘었지만 화면이 그 객체를 직접 만드는 곳이 없다.

### T075 — 문서 세 곳 중 둘은 이미 되어 있었다

| 대상 | 상태 |
| --- | --- |
| `arch/api.md` 003 엔드포인트 | **이미 있다** — §3-4 orders에 세 경로 모두. 태스크의 "아직 없다" 메모가 밀렸다 |
| `arch/data-model.md` | 스키마 반영 완료(§0에 `orders`) — 엔드포인트는 이 문서의 소관이 아니다 |
| 001 `spec.md` Key Entities | **추가했다** — 주문 엔티티에 위탁수수료·세금 |

001 `spec.md`에 적으면서 "매매 비용은 현금에서만 빠져 총 평가자산 항등식에 제3항이 없다"를
함께 남겼다. 그 사실이 NF-01의 전제이고, 산문에 없으면 다음 사람이 항등식에 비용을 더하려 한다.

### 검증

```
backend:  sh gradlew test --tests 'com.penguinmilk.backend.contract.*' --tests 'OrderContractTest'
          →  BUILD SUCCESSFUL
frontend: pnpm gen:api · npx tsc --noEmit  →  0건
          vitest run src/features/trade    →  11 passed
```

### 남은 것 (003)

- **T072** — `Jenkinsfile` test 스테이지가 backend 변경 시 `gradlew check`를 돌리므로
  **`NfConsistencyIT` 실패 = 파이프라인 실패**는 코드 쪽에서 이미 성립한다(확인했다).
  남은 것은 GitLab 저장소 설정 **"파이프라인이 성공해야 머지"** 한 번이고, 그것은 코드로 박을 수
  없다 — 메인테이너 권한이 필요하다.
- **T073** — quickstart 전체 수동 검증. 001 T078·004 T070과 같은 이유로 구글 OAuth
  자격증명이 필요하다.

---
