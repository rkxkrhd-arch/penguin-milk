# Quickstart — 004-ranking 검증 가이드

각 시나리오는 `spec.md`의 Independent Test를 실행 절차로 옮긴 것이다. **돈 경로**(랭킹 점수·확인율·T+1 성과율·MDD·기여도)라 US1·US2·US5의 검산과 NF-01은 자동 테스트가 선행되어야 한다(헌법 IX, [research.md](./research.md) R-14). UI 절차는 이 문서로 대체 가능.

## 0. 사전 준비

| 항목 | 값 |
| --- | --- |
| baseline | `origin/dev` `69897a8`(2026-09-02) 이후 — 001·002·003 백엔드·프론트 셸 머지됨 |
| 프로파일 | `docker compose --profile core up` (postgres·redis·backend blue/green·frontend·nginx). `SPRING_PROFILES_ACTIVE=core,seed` |
| 스키마 | **작업 없음** — `V1__baseline.sql`이 `ranking_snapshot`·`rival`·`orders.scored_*` 보유 |
| 목 데이터 | `seed/R__006_users.sql` — `penguin1`(NVDA 3·삼성 20·주문 3건, 확인율 66.67%)·`penguin2`(현금만, 라이벌→penguin3)·`penguin3`(현대차 10). 스냅샷 목 3행. `SeedRunner`가 `ranking:live`를 채움 |
| 계약 | `specs/001-foundation/contracts/openapi.yaml` 5 operation([contracts/README.md](./contracts/README.md)). 목: `npx @stoplight/prism-cli mock specs/001-foundation/contracts/openapi.yaml` |
| 로그인 | 001 구글 OAuth2 + 닉네임, 또는 seed `mock-sub-1..3`. **`GET /api/ranking`만 비로그인 200**이고 나머지 경로는 401(FR-005 개정 2026-09-08) |
| 테스트 훅 | Redis `price:*`·`fx:usdkrw*` 값을 `core`에서 직접 SET(`docker compose exec redis redis-cli`), 시각은 `MutableClock`(003 support) |
| 자동 테스트 | `cd backend && sh gradlew check` — Testcontainers(postgres 16.15·redis 7.4.11) + `verifySchemaSync` + `ConstitutionArchTest` + `RankingContractTest` |

> **프론트 의존**: 001 US4의 `RequireAuth`(T067)·`useRequireLogin`(T068)이 미착수다. 004 화면은 `useAuth()` + `auth:required` 이벤트로 가드하고, 머지되면 교체한다(R-13).

---

## 시나리오 1 — 전체 랭킹에서 내 위치를 본다 (US1, P1)

**목표**: 100명 중 47위 사용자가 첫 화면에서 자기 행을 보고, 목록을 끝까지 이어 내린다.

1. 테스트 픽스처: 사용자 100명 INSERT(닉네임 `u001`~`u100`), 지갑 현금을 `10,000,000 + (100 − i) × 1,000`으로 두어 순위가 정해지게 한다. 47위 사용자(`u047`)에게 주문 4건(saw 합 4·2·0·4 → 62.5%)과 18% 사용자 1명(saw 합 3·2·2 / 12 → 58%가 아님 — 3건 중 합 2 → 2/12 = 16.7%)을 만든다. `RankingRefresher.refreshAll()`로 ZSET 적재.
2. `u047`로 `GET /api/ranking` →
   - `items[0..29].rank` = 1~30, `me.rank = 47`, `me.isMe = true`
   - `nextCursor`가 비어 있지 않고, `total = 100`, `tab = "all"`
   - 그 커서로 `GET /api/ranking?cursor=…` → `items[0].rank = 31`, 겹치는 행 없음. 네 번째 페이지(91~100)에서 `nextCursor = null`
   - `?limit=0`·`?limit=51`·망가뜨린 `cursor` → `400 VALIDATION`
   - 정렬은 `totalAssetKrw` 내림차순. 확인율 16.7% 행의 `checkRatePct < 30` → 화면에서 `text-ink-faint`. 확인율은 순위에 영향 없음(자산 기준 유지).
   - 자산 필드는 `totalAssetKrw` 하나(원화) — 달러 필드 없음.
3. `updatedAt`이 `HH:MM`으로, `fx.rate`·`fx.stale`이 헤더에. `fx:usdkrw` 값을 지우고 `fx_rate`의 `as_of`를 3일 전으로 → `fx.stale = true` → `⚠`.
4. 화면 하단 `※ 모의 투자 성적이며 실제 수익과 무관합니다`(`RankingDisclaimer`, 001 FR-014).
5. 비로그인 `GET /api/ranking` → `200`. `me = null`, `rivalCount = 0`, 모든 행의 `isMe`·`isRival`이 `false`이고 `items`·`total`·`nextCursor`는 로그인 응답과 같다. `?tab=rivals`도 `200`이며 `total = 0`에 빈 목록이다. 화면은 표 위에 안내 한 줄과 로그인 버튼을 두고 다이얼로그를 띄우지 않는다.
   - `GET /api/ranking/search?q=penguin`·`/suggest?q=penguin`은 비로그인에서 그대로 `401 UNAUTHENTICATED`다 — 순위표를 연 것이 그 아래 경로까지 열지 않았음을 여기서 함께 확인한다.
6. 동점: 사용자 3명 총자산 동일, 확인율 80/`null`/80, 닉네임 `b`/`a`/`a2` → 순위 `a2`(80, 닉네임 앞) → `b`(80) → `a`(null 최후). (`RankingOrderingTest`)
7. 사용자 3명뿐(seed) → `items` 3행, `nextCursor = null` — 한 페이지로 끝난다.
8. **신규 가입자**(Edge Cases, SC-001): 구글 인증 → 닉네임 확정(`POST /api/users/me/nickname`) → **거래 없이 바로** `GET /api/ranking` → `me`가 채워지고 `totalAssetKrw = 10,000,000`, `checkRatePct = null`(화면 `—`), `returnPct = 0`. 목록에도 그 행이 있다. 정시 스냅샷 잡을 기다리지 않는다.
9. **자가 복구**: 위 사용자의 ZSET 엔트리를 지우고(`ZREM ranking:live <userId>`) 다시 조회 → `me`가 다시 채워지고 엔트리가 복구되어 있다.
10. **환율 지연·갱신 지연**: `fx_rate`의 `as_of`를 3일 전으로 → 헤더 `⚠`가 붙고 **순위는 마지막 성공 환율로 계속 계산된다**(응답 200, 행 수 불변). `ranking:updated_at`을 지우면 `updatedAt`이 최신 스냅샷 `captured_at`으로 떨어지고 화면에 그 시각이 그대로 드러난다(별도 오류 화면 없음).

**기대**: SC-001(자기 행 100%, 신규 가입자 포함), SC-004(30% 미만 흐림 100%, 정렬 영향 0), SC-009(진입 1초 — 백엔드 p95 100ms).

---

## 시나리오 2 — 랭킹은 살아 있고, 지갑과 같은 숫자다 (US2, P1) — **NF-01 머지 게이트**

**목표**: 현재가·환율이 바뀌면 순위가 따라오고, 랭킹의 내 자산 = 지갑 자산(원 단위).

`RankingConsistencyIT` (Testcontainers, `seed` 프로파일):

1. 환율 고정(`fx_rate` 1행 1,400.0000, 캐시 삭제) → `RankingRefresher.refreshAll()` → 같은 시각에
   - `GET /api/wallet`(`penguin1`).totalAssetKrw
   - `GET /api/ranking`.me.totalAssetKrw
   - `GET /api/users/me/portfolio`.totalAssetKrw
   - `RankingBoard.score(penguin1)`
   네 값이 **원 단위까지 동일**(FR-008, SC-002).
2. **현재가 갱신 → 보유자만**: Redis `price:US:NVDA`를 `200.00|180.50|<epoch>`로 SET → `refreshAll()` → `penguin1` 점수 변동, `penguin2`·`penguin3` 점수 불변(비보유자). `data` 프로파일이면 007 스트림이 5초 안에 같은 일을 한다(AC1 "30초 이내").
3. **환율 갱신 → 전체**: `fx_rate` 1,500 → 캐시 삭제 → `refreshAll()` → 미국 종목 보유자(`penguin1`) 점수 변동, 국내만(`penguin3`)·현금만(`penguin2`) 불변. 지갑과 다시 원 단위 일치(AC2·AC3).
4. **내 체결 직후**: `penguin1`이 삼성전자 1주 매수(`OrderService.place`) → 트랜잭션 커밋 → `RankingRefresher.refresh` → `RankingBoard.score(penguin1)` == `GET /api/wallet`.totalAssetKrw(위탁수수료만큼 준 값). 스트림 없이도 즉시.
5. **복원**(AC4, SC-008): `redis-cli FLUSHDB`(또는 `DEL ranking:live`) → `GET /api/ranking` → seed 스냅샷 배치로 복원: 1위 `penguin1` 10,250,000 · 2위 `penguin3` 10,150,000 · 3위 `penguin2` 10,000,000, `updatedAt` = 스냅샷 `captured_at`. 이어서 `RankingSnapshotJob.run()` → 실제 값으로 최신화.
6. **스냅샷**(AC5): `RankingSnapshotJob.run()` → `ranking_snapshot`에 사용자 수만큼 행, 같은 `captured_at`, `penguin1.check_rate = 0.6667`, `penguin2.check_rate IS NULL`. 두 번 연속 실행(두 인스턴스 흉내) → 두 번째는 어드바이저리 락에 막혀 행 추가 0(`RankingSnapshotJobIT`).

**CI 필수. 실패 시 머지 금지**(헌법 IX, 008 FR-016). 001 `Nf01FxConsistencyIT`·003 `NfConsistencyIT`와 같은 seed 픽스처.

---

## 시나리오 3 — 라이벌만 모아 좁은 판에서 겨룬다 (US3, P2)

1. `penguin1`로 `POST /api/rivals {userId: penguin2}` → `201 {rivalCount: 1}`. 상대(`penguin2`)에게는 아무 변화 없음 — 알림·동의 없음. 화면 버튼 `+ 라이벌` → `✓ 라이벌`(mutation 성공 후 `['ranking']` 무효화, 1초 이내 — SC-006).
2. `penguin3`도 등록 → `rivalCount: 2`. `GET /api/ranking?tab=rivals` → `total = 3`(나 + 2), `items` 3행 순위 1~3 재계산, `nextCursor = null`(상한 21명이라 늘 한 페이지), `rivalCount = 2`, 헤더 `라이벌 2명`.
3. 라이벌 0명 사용자(`penguin3`)의 `?tab=rivals` → `total = 1`, `rivalCount = 0` → 화면 `라이벌을 추가하면 그 사람들과만 겨루는 순위를 볼 수 있어요`.
4. `DELETE /api/rivals/{penguin2}` → `204` → 라이벌 탭에서 사라짐(2행). 다시 `DELETE` → `404`.
5. 21명 상한: 사용자 25명 픽스처 → 20명 등록 후 21번째 `POST` → `409 RIVAL_LIMIT` `라이벌은 20명까지 등록할 수 있습니다`. 동시 20·21번째 요청 2건(스레드 2) → 성공은 정확히 1건(사용자 행 잠금, `RivalServiceIT`). SC-006 "21명째 성공 0건".
6. `POST /api/rivals {userId: 나}` → `409 RIVAL_SELF`. 화면은 내 행에 버튼 자체가 없다(AC6).
7. 이미 등록한 상대 재등록 → `201 {rivalCount: 그대로}` (멱등, R-07).
8. 라이벌 탈퇴(Edge): `penguin2`가 `penguin3` 등록 → `penguin3` 탈퇴(001 `WithdrawalService`) → `penguin2`의 `rivalCount` 0, 라이벌 탭에서 즉시 사라짐, 전체 랭킹에서도 사라짐(ZREM).

---

## 시나리오 4 — 다른 사람의 포트폴리오를 본다 (US4, P2)

1. `penguin2`로 `GET /api/users/{penguin1.id}/portfolio` →
   - 있음: `nickname`·`rank`·`totalAssetKrw`·`returnPct`·`checkRatePct`(66.67)·`cashRatioPct`·`holdings[]`(NVDA·삼성전자 각 `company{industry}`·`weightPct`·`returnPct`·`valueKrw`)·`isRival`·`isMe: false`
   - **없음**(`PortfolioPiiTest`, SC-005): 응답 JSON 문자열에 `qty`·`avgPrice`·`avgFx`·`priceEffect`·`fxEffect`·`executedAt`·`googleSub`·`email`·`picture` 키 부재. `scorecard: null`, `cutIn: null`.
2. 현금 100%인 `penguin2` 열람 → `holdings = []`, `cashRatioPct = 100` → 화면 `현금 비중 100%` 한 줄(Edge).
3. 본인 `GET /api/users/me/portfolio` → `isMe: true`, `scorecard` 채워짐(시나리오 5), `cutIn` 판정(아래).
4. 컷인(AC3, FR-016): `penguin1` 현금·시세를 조정해 누적 수익률 +20% 이상 → `cutIn: {key: "genius"}` → 화면 `CutInLayer` 1회 슬라이드 인. 같은 날 다시 열람 → `localStorage["cutin:genius:<오늘>"]`로 표시 생략. 보유 0 + KR 6업종 평균 `changePct` +3% → `watching`. 7일 내 매도가 대비 +10% 종목 → `sold_too_early`(우선순위 ③ 최상).
5. 존재하지 않는 `userId` → `404`. 비로그인 → `401`.
6. 닉네임 클릭 경로: 랭킹 행 닉네임 → `/portfolio/{userId}` → `[← 랭킹으로]`.

---

## 시나리오 5 — 과정을 채점받는다 (US5, P2)

**검산(`CheckRateTest`·`ScoringEngineTest`·`ScorecardTest`) — 구현보다 먼저.**

1. **확인율**: 주문 4건 saw 합 4·2·0·4 → `(4+2+0+4)/16 = 62.5%`. seed `penguin1` 3·2·3 → `8/12 = 66.67%`. 주문 0건 → `null` → 화면 `—`. 랭킹 행·포트폴리오·성적표 세 곳이 같은 값.
2. **T+1 채점**: 어제(거래일) 체결 매수 `price_local 71,000`, 오늘 종가 `daily_price` 72,420 INSERT → `ScoringEngine.scoreT1()` → `score_return = (72,420 − 71,000)/71,000 = 0.020000`, `score_close_local = 72,420`, `scored_at` 채움. 매도 주문 `73,500` → `(73,500 − 72,420)/73,500 = 0.014694`(부호 반대, 이 경우 양수 = 잘 팔았다).
3. **T+1이 공휴일**(AC5): KR 2026-09-23(수) 체결 → 9-24·25 추석 휴장 → 9-28(월) 종가로 채점. US 종목: KST 2026-09-08 23:00 체결 = ET 9-8 세션 → T+1 = ET 9-9 종가(미국 캘린더).
4. **종가 아직 없음**(Edge): `daily_price` 행 없으면 UPDATE 0건, `t1.status = "pending"` 유지. 다음 폴링(10분)에서 처리. 재실행 멱등(`scored_at IS NULL`).
5. `GET /api/users/me/orders` → `items[].saw{news,chart,volume,fin}` + `t1{status, closeLocal, returnPct}`(% 단위, `0.02 → 2.0`). 화면 `확인한 정보 뉴스 ✓ 차트 ✓ 거래량 ✓ 재무 ✗` + `+2.0%` 또는 `채점 대기`. 21건 이상이면 `hasMore: true`, `page=1`로 다음 20건.
6. **누적 성적표**(AC4, `me` 포트폴리오 `scorecard`):
   - `cumulativeReturnPct = (totalAssetKrw − 10,000,000) / 10,000,000 × 100`
   - `checkRatePct` = 위 1
   - `mddPct`: 스냅샷 시계열 `10.0M → 10.5M → 9.8M → 10.2M`(일별) → 고점 10.5M 대비 9.8M → `6.67`. 표본 하루 → `0`(Edge).
   - `contributions[]`: 삼성전자 — 매수 1,420,000 · 매도 367,500 · 현재 15주 평가액 V → `(367,500 − 1,420,000 + V) / 10,000,000 × 100` %p. NVDA — 매수 747,270 · 현재 3주 평가액. 같은 종목 하루 여러 번 매매도 합산 하나(Edge).
7. 성적표 위치: 내 포트폴리오 화면 하단(Assumptions) → 그 아래 내 주문 목록.

**기대**: SC-007(종가 확정 후 1시간 내 채점 100% — 10분 폴링, 확인율 정의식 불일치 0).

---

## 시나리오 6 — 표에 없는 사람을 찾아 라이벌로 등록한다 (US6, P3)

1. 사용자 60명 픽스처(`u001`~`u060`, seed 3명보다 부유) → `penguin1`은 63등. `GET /api/ranking` → `items` 30행(1~30). **`u045`는 첫 페이지에 없다** — 이어 내리면 닿지만 몇 등인지 모르면 훑는 수밖에 없다.
2. `GET /api/ranking/suggest?q=u02` → `items` 5명(`u020`~`u024`), 닉네임 오름차순. 응답에 `rank`·`totalAssetKrw`·`checkRatePct`·`isRival`이 **없다**(FR-025).
3. `GET /api/ranking/search?q=u020` → `total: 1`, `items[0].rank`가 **전체 랭킹의 순위**(20)와 같다. 같은 사용자의 `totalAssetKrw`가 `GET /api/ranking`의 값과 원 단위까지 같다 — SC-010.
4. `POST /api/rivals {userId: u020}` → `201` → `GET /api/ranking?tab=rivals`에 `u020`이 나온다. 표에 없던 사람을 등록한 것이다(FR-010·024).
5. `GET /api/ranking/search?q=u0` → `total: 25`, `items` 20개. 화면은 `20명만 보여 줍니다 · 검색어를 좁혀 보세요`(FR-024).
6. 대소문자·부분 일치: `?q=ENGUIN2` → `penguin2` 1건. `?q=enguin` → seed 3명.
7. 0건: `?q=고래` → `200`, `total: 0`, `items: []`. 화면 `그 닉네임을 가진 사용자가 없습니다`. **오류가 아니다.**
8. 검증: `?q=p` → `400 VALIDATION`. `?q=` (공백만) → `400`. `q` 누락 → `400`. 비로그인 → `401 UNAUTHENTICATED`(FR-005).
9. 화면(SC-011): 닉네임 네 글자를 연달아 입력 → **검색 조회 0건**, 제안 조회는 입력이 멎은 뒤 1건. 엔터 → 검색 조회 1건. `frontend`의 `src/app/ranking/__tests__/page.test.tsx`가 호출 수를 센다.

---

## 계약 · 헌법 검사

```
cd backend && sh gradlew check
```

- `RankingContractTest` — 004 소유 5 operation ↔ `openapi.yaml`(`ContractDocs`).
- `ConstitutionArchTest` — `StringRedisTemplate`은 `ranking` 패키지만(`scoring`·컨트롤러 사용 시 실패), 컨트롤러 리포지토리 주입 금지, `fx_rate` 접근 금지.
- `verifySchemaSync` — 스키마 변경 0이므로 항상 통과.
- 프론트: `cd frontend && pnpm lint && pnpm test` — `fetch`/`axios` 직접 호출·손으로 쓴 응답 타입은 lint가 잡는다.

## 성능 확인 (SC-003·006·007·009)

설계로만 충족되던 네 수치를 한 번은 실측해 기록한다. 부하 도구를 새로 들이지 않는다 — 008 FR-022 비기능 시나리오("랭킹 조회 폭주")가 이미 그 자리다.

| 기준 | 확인 방법 | 기록 위치 |
| --- | --- | --- |
| SC-009 랭킹 진입 1초 (95th) | `/ranking?perf=1` — 001 `lib/perf.ts`의 `markShellReady` 계측. 백엔드 p95는 `GET /api/ranking` 50회 반복의 `X-Request-Id` 로그 `ms` | tasks.md 진행 상태 |
| SC-003 30초 반영 | `data` 프로파일에서 007 quickstart US2(목 시세 변경 → `ranking:live` 반영)와 함께. `core`에는 틱 원천이 없다(research R-15) | 007 quickstart 결과 표 |
| SC-006 라이벌 반영 1초 | `+ 라이벌` 클릭 → 표 갱신까지. mutation 후 `['ranking']` 무효화 1회 왕복 | tasks.md 진행 상태 |
| SC-007 종가 후 1시간 채점 | `penguin.scoring.interval` 기본 10분 → 최악 10분. 일봉 INSERT 시각과 `scored_at` 차이로 확인 | tasks.md 진행 상태 |

랭킹 조회는 Redis 한 번과 SQL 두 번(닉네임·확인율)이다. `arch/infra.md §10`의 "Redis 직접 p95 100ms"와 전제가 달라졌으므로 실측값을 남긴다. 임계를 넘기면 확인율 집계 캐싱이 첫 후보다(research R-02).

## 검산식 요약

| 케이스 | 입력 | 기대 |
| --- | --- | --- |
| 확인율 | saw 합 4·2·0·4 | 62.5% |
| 확인율 (seed penguin1) | 3·2·3 | 66.67% |
| 확인율 | 주문 0건 | `null` → `—` |
| T+1 매수 | 체결 71,000 · T+1 종가 72,420 | +2.0000% |
| T+1 매도 | 체결 73,500 · T+1 종가 72,420 | +1.4694% |
| 동점 순위 | 자산 동일, 확인율 80/null/80, 닉네임 b/a/a2 | a2 → b → a |
| 첫 페이지 | 100명, `limit` 기본값 | rank 1~30, `nextCursor` 있음 |
| 이어 읽기 | 위 커서로 재조회 | rank 31~60, 겹침 0 |
| 마지막 페이지 | rank 91~100 | 10행, `nextCursor = null` |
| 커서 뒤 목록 이동 | 커서 행의 자산이 오른 뒤 재조회 | 그 정렬 키 뒤의 첫 행부터 — 순위 번호는 여전히 전체 기준 |
| MDD | 일별 10.0M·10.5M·9.8M·10.2M | 6.67% |
| MDD | 표본 1일 | 0% |
| 누적 수익률 | 총자산 10,240,000 | +2.4% |

**완료 판정**: US1~US5 + NF-01(`RankingConsistencyIT`) + 계약·헌법 검사가 전부 통과하고, 타인 포트폴리오 응답에 비노출 키가 0건이면 004 완료. 007 `data` 프로파일에서 시세 틱 → 30초 내 순위 반영은 007 quickstart US2와 함께 확인(SC-003).
