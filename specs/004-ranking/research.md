# Phase 0 Research: 004-ranking

**목적**: 랭킹·라이벌·포트폴리오·채점의 구현 결정을 문서·코드 근거로 해소한다. `spec.md`에 `NEEDS CLARIFICATION` 마커는 없다(checklist 2026-08-26 전 항목 통과). 아래는 **구현 결정**이다. 형식: 결정 / 근거 / 기각한 대안.

**baseline**: `origin/dev` `69897a8`(2026-09-02 기준). 001(인증·환율 게이트·총 평가자산·탈퇴)·002(종목 화면)·003(주문·비용·컷인 ①②④⑧) 백엔드와 001·002·003 프론트 셸이 머지되어 있다. 004는 이 위에 얹는다 — 003 rev2와 같은 방식.

기준 문서: `specs/001-foundation/{spec,plan,research,data-model,schema.sql,contracts/openapi.yaml}` · `specs/003-trading/{plan,research,data-model,contracts/constants.md}` · `specs/007-pipeline/{plan,tasks,data-model}` · `spec/plan.md §8·§9·§14` · `spec/features.md §8(RK)·§9(SC)` · `spec/screens.md S8·S9` · `arch/architecture.md §1-2·§2-3·§3-3·§3-4` · `arch/infra.md §5·§6·§10` · `.specify/memory/constitution.md` v1.0.2.

---

## R-01 — `ranking:live` ZSET의 쓰기 주체 3곳과 004의 몫

- **결정**: ZSET 점수(총 평가자산 원 단위)를 쓰는 곳은 셋이고 004는 그중 둘을 추가한다.

  | 쓰기 주체 | 언제 | 프로파일 | 소유 |
  | --- | --- | --- | --- |
  | 007 `jobs/stream_realtime.py` | 현재가 갱신 → 그 종목 보유자 / 환율 갱신 → 전체. 5초 마이크로배치 | `data`·`full` | **007**(2026-08-31 합의, 007 plan Technical Context·T040·T061 완료) |
  | 001 `SeedRunner.seedRanking()` | 기동 시 seed 지갑 전부 | `seed` | 001 |
  | **004 `RankingRefresher.refresh(userId)`** | **닉네임 확정 커밋 직후**(`RegistrationService`) · **내 체결 커밋 직후**(`OrderService.place()`) | 전부 | 004 |
  | **004 `RankingSnapshotJob`** | 매시 정각 + 각 시장 마감 직후 — 스냅샷 전에 **전체 재계산** | 전부 | 004 |

  네 곳 모두 값은 `AssetValuationService.valuate(walletId).totalAssetKrw`(Java) 또는 그와 같은 산식·같은 환율(`fx:usdkrw:last`, Python `total_asset_krw`)에서만 나온다. **004는 점수를 계산하지 않는다** — 001 R-05·`RankingBoard` 주석 그대로.

- **근거**:
  - FR-006·FR-007(현재가·환율 트리거)은 007 스트림 잡이 이미 구현·테스트(T040·T061)했다. 004가 같은 것을 다시 만들면 쓰기 주체가 넷이 되고 헌법 V에 어긋난다.
  - FR-008(NF-01)·US2 AC3 "같은 시각에 조회하면 원 단위까지 같다" — 내가 매수하면 지갑 총 평가자산이 즉시 위탁수수료만큼 준다. 스트림 잡은 **내 종목 현재가가 움직일 때**만 나를 재계산하므로 그 사이 랭킹 점수가 지갑과 어긋난다. 체결 커밋 직후 한 번 `put`하면 이 창이 닫힌다. `core` 프로파일(Kafka·Spark 없음)에서도 랭킹이 살아 움직이는 유일한 경로다.
  - 스냅샷 전 전체 재계산은 (a) 스냅샷을 "그 시각의 진짜 값"으로 만들고 (b) `core`에서 시세 목이 바뀌었을 때 매시간 따라잡고 (c) 어떤 이유로든 벌어진 드리프트를 매시간 고친다. 사용자 수백 × 포지션 수 개라 수 초.
- **가입 직후 등재 (2026-09-02 analyze G1)**: `RegistrationService.confirmNickname()`은 계정과 지갑만 만들고 ZSET을 건드리지 않는다(dev 코드 확인). 그대로 두면 **갓 가입한 사람이 랭킹을 열었을 때 자기 행이 없다** — 첫 체결 전이고 정시 잡 전이면 최대 한 시간. spec Edge Cases "거래가 없는 신규 사용자 … 랭킹에 포함된다"와 SC-001(자기 행 100%)을 정면으로 어긴다. 그래서 두 겹으로 막는다:
  1. **원천** — `RegistrationService`가 커밋 후 `rankingRefresher.refresh(userId)`를 부른다(001 `WithdrawalService.sweepAgainAfterCommit`와 같은 `afterCommit` 패턴). 계정이 존재하는 순간부터 ZSET에 있다.
  2. **읽기 시점 자가 복구** — `RankingService.board(viewer)`에서 `me`가 목록에 없으면 `refresh(viewer)` 1회 후 다시 읽는다. 등재 훅이 놓친 계정(이 변경 이전에 가입한 사람, `valuate()` 실패로 `refreshAll`이 건너뛴 지갑)까지 덮는다. 실패하면 `me = null`로 두고 목록은 정상 응답한다.
  - 결과적으로 계약의 `Ranking.me`가 `null`이 되는 경우는 **자가 복구까지 실패한 때뿐**이다(현재가·환율 조회 불가). 그 조건을 계약 description에 적어 둔다.
- **기각한 대안**: 004가 `order.placed` Kafka 컨슈머로 재계산 — `core`에 Kafka가 없고, 체결은 같은 프로세스 안에서 일어나므로 큐를 한 번 다녀올 이유가 없다(R-12). 매 요청마다 전체 재계산해 응답 — p95 100ms 목표(`arch/infra.md §10`)와 "Redis 직접"이라는 설계 의도 위반.
- **ArchUnit**: `StringRedisTemplate`은 `fx`·`quote`·`ranking` 패키지 + `SeedRunner`만 허용(`ConstitutionArchTest.lowLevelDataAccessOnlyInAllowedPlaces`). 004의 Redis 코드는 전부 `backend.ranking`에 둔다. `scoring` 패키지는 Redis를 만지지 않는다.

---

## R-02 — 랭킹 조회: 전량 적재 + 애플리케이션 정렬, 라이벌은 같은 목록의 필터

- **결정**: `RankingService.board()`는 `ZREVRANGE ranking:live 0 -1 WITHSCORES`로 **전체를 한 번에** 읽고, `users`(닉네임)·확인율(R-04)을 SQL 한 번으로 조인해 메모리에서 정렬한다.
  - 정렬 키: `totalAssetKrw DESC` → `checkRate DESC NULLS LAST` → `nickname ASC`(FR-001 동점 규칙).
  - 순위 = 정렬 후 1부터. 동점이어도 순위는 갈린다(닉네임 순) — 스펙이 그렇게 정했다.
  - `items` = 커서가 가리키는 자리부터 `limit`행, `me` = 내 행(어느 페이지를 읽어도 함께 나간다), `nextCursor` = 마지막 행의 정렬 키(더 없으면 `null`). 자르는 규칙은 R-16에 있다 — 2026-09-21 이전에는 `top`(1~10) + `around`(내 순위 ±3)였다.
  - **라이벌 탭**은 같은 정렬 목록을 `나 + 내 라이벌`로 필터한 뒤 1부터 다시 매긴다. `total` = 그 목록 크기, `rivalCount` = 라이벌 수. 별도 ZSET·별도 점수 없음(FR-012, RK-13).
  - ZSET에 있지만 `users`에 없는 멤버(탈퇴 직후 경합)는 건너뛰고 `RankingBoard.remove`로 지운다.
- **근거**:
  - Redis ZSET 동점 순서는 멤버 문자열(`userId`) 사전순이라 FR-001의 확인율·닉네임 규칙을 Redis 안에서 만들 수 없다. 그리고 **동점은 흔하다** — 거래 없는 신규 사용자는 전부 정확히 ₩10,000,000이다(Edge "신규 사용자 … 랭킹에 포함").
  - 사용자 수백(§14 규모)이면 전량 적재는 O(N) 수 ms. `ZREVRANK`/`ZREVRANGE` 창 방식(`arch/architecture.md §1-2` 표)은 동점 규칙 때문에 어차피 창 경계에서 재정렬이 필요해 더 복잡하다.
  - 라이벌을 같은 목록의 필터로 처리하면 코드 경로가 하나고, `arch §8-3` "전체 ZSET에서 뽑아 정렬, 별도 ZSET 없음"과 같은 결과다.
- **기각한 대안**: `ZREVRANGE 0 9` + `ZREVRANK me` + 창 조회 — 동점 처리 불가. 라이벌용 `ZSCORE × 21` — 전량 목록이 이미 손에 있어 불필요.
- **문서 이탈 (2026-09-02 analyze I2)**: `arch/architecture.md §1-2`의 랭킹 연산 표는 아직 `ZREVRANK`·`ZREVRANGE`·`ZSCORE × 21` 창 방식을 적고 있다. 이 결정이 그 표를 대체하므로 같은 docs MR에서 §1-2도 갱신했다(T066 — §5 Redis 키·§8 남은 결정과 함께).
- `ponytail:` 전량 적재는 사용자 1만 명 이상이면 창 방식으로 바꾼다. 그때는 동점 규칙을 "점수 같으면 순위도 같음"으로 스펙 정정하는 것이 먼저다. 확인율 집계(`checkRateInputsAll()`)도 매 요청 전체 스캔이라 같은 임계에서 캐싱 대상이 된다 — 현재 규모(사용자 수백 × 주문 수십)에서는 SQL 한 번이다.

---

## R-03 — 갱신 시각: Redis `ranking:updated_at` 한 키

- **결정**: ZSET을 쓰는 모든 주체가 쓰기 직후 `SET ranking:updated_at <epochSeconds>`(TTL 없음)를 함께 한다. `Ranking.updatedAt`은 이 값이다. 키가 없으면(초기 기동·복원 직후) 스냅샷 `captured_at` 최댓값으로 대체한다.
  - Java: `RankingBoard.put/putAll`이 자동으로 쓴다(한 곳).
  - Python: `jobs/stream_realtime.py` `process_batch()` 끝에 `r.set(RANKING_UPDATED_AT_KEY, epoch)` **한 줄** — 007 오너에게 요청([contracts/internal.md](./contracts/internal.md) §1). 반영 전까지는 004 쪽 갱신(체결·매시)만 기록되고, 그 값이 화면에 정직하게 드러난다.
- **근거**: FR-004 헤더 `갱신 HH:MM`, Edge "랭킹 갱신 지연(스트림 장애): 마지막 갱신 시각이 그대로 드러난다 — 별도 오류 화면 없음". 응답 시각을 넣으면 지연이 숨겨진다. ZSET에는 시각을 담을 자리가 없다.
- **기각한 대안**: 응답 시각(지연 은폐) · 최신 스냅샷 시각만 사용(매시 갱신이라 5초 스트림을 반영 못 함) · 멤버별 갱신 시각 Hash(사용자 수만큼 키, 화면은 하나만 쓴다).
- **문서 영향**: `arch/infra.md §5` Redis 키 표에 11번째 행 추가(docs MR). 008 data-model.md §3의 키 수(10종) 갱신은 008 오너.

---

## R-04 — 확인율: `orders.saw_*` 4컬럼 SQL 집계, 파생 값 저장 안 함

- **결정**: `확인율 = Σ(saw_news+saw_chart+saw_volume+saw_fin) ÷ (주문 수 × 4)`. `OrderRepository`에 집계 쿼리 하나(JPQL 프로젝션): 전 사용자 `GROUP BY user_id`(랭킹용, 사용자 수백 행) · 특정 사용자 1건(포트폴리오·성적표용). 주문 0건 → `null` → 화면 `—`. `%` 변환은 DTO에서(계약 `checkRatePct`).
  - 순수 함수 `scoring.CheckRate.of(sawSum, orderCount)`에 산식을 두고 SQL 결과를 이 함수로 검증하는 테스트를 둔다(대조 벡터: 4·2·0·4 → 62.5%, seed `penguin1` 3·2·3 → 66.67%).
- **근거**: FR-021(SC-05), `spec/plan.md §9` "확인율 = AVG(saw* 합)/4", 헌법 V "확인율은 `Order.saw*` 4컬럼 집계. 새 테이블·토픽 금지". 전 기간 누적, 기간 필터 없음(Assumptions).
- **기각한 대안**: 사용자별 확인율 컬럼/캐시 — 파생 값 저장(data-model §1 규약 위반). 스냅샷의 `check_rate`를 읽기 — 최신 주문이 반영 안 됨(스냅샷은 이력·복구용).

---

## R-05 — 채점 엔진: `backend.scoring.ScoringEngine` 단일 모듈, 트리거는 10분 폴링

- **결정**:
  - `ScoringEngine.scoreT1(now)`: `orders WHERE scored_at IS NULL`(부분 인덱스 `idx_order_unscored`)을 읽어 주문마다 ① 체결일을 **그 종목 시장의 현지 날짜**로 환산(KR `Asia/Seoul`, US `America/New_York` — `MarketHours`와 같은 매핑) ② `market_calendar`에서 체결일 **다음** 거래일(`findFirstByMarketAndCalDateGreaterThanEqualAndTradingDayTrueOrderByCalDateAsc(market, execDate+1)`) ③ `daily_price(company_id, T+1)`이 있으면 채점, 없으면 건너뜀(`채점 대기` 유지 — Edge "종가 데이터 아직 없음").
  - 산식(FR-019): 매수 `(close − price_local) ÷ price_local`, 매도 `(price_local − close) ÷ price_local`. 소수 저장(`score_return NUMERIC(10,6)`), 계약 `t1.returnPct`는 ×100.
  - 쓰기: `OrderRepository`에 **네이티브** `UPDATE orders SET scored_at=now(), score_close_local=:close, score_return=:ret WHERE id=:id AND scored_at IS NULL`. `@Immutable`은 유지한다(001 `Order` 주석 "004가 @Immutable을 걷어내거나 별도 경로로" → 별도 경로). CHECK(세 컬럼 동시 NULL/NOT NULL) 만족.
  - 트리거 `scoring.T1ScoringTrigger`: `@Scheduled(fixedDelayString = "${penguin.scoring.interval:PT10M}")`이 엔진을 부른다. 엔진은 트리거를 모른다(헌법 VI, SC-01 "2차 즉시 채점은 트리거만 추가").
  - blue/green 두 인스턴스가 동시에 돌아도 **같은 입력 → 같은 값**이고 `WHERE scored_at IS NULL`로 한 번만 써지므로 잠금 없이 멱등. 중복 실행 비용은 무시.
- **근거**: FR-018·FR-019·SC-007("종가 확정 후 1시간 이내 100%"), `arch/infra.md §6` "`t1-scoring` — 거래일 종가 확정 후, cron + 채점 엔진 호출", `arch/architecture.md §2-3` "채점 엔진 — Backend, 2차와 공용 단일 모듈". 007 `collector-batch`(`batch_daily.py`)가 일봉을 언제 넣는지에 엔진이 의존하지 않도록 **폴링**으로 둔다 — 종가가 들어오면 다음 폴링(≤10분)에 채점되어 1시간 목표 안이다. 미국 종목은 미국 캘린더(AC5).
- **기각한 대안**: 008 `scheduler` 컨테이너가 백엔드 내부 엔드포인트를 호출 — `core`에 `scheduler`가 없어 헌법 추가 제약 위반, 계약에 없는 경로. Hibernate 엔티티 UPDATE — `@Immutable`을 걷어내면 003의 append-only 보장이 사라진다. 채점 시각을 마감 cron으로 고정 — 일봉 적재 지연 시 하루를 놓친다.
- `ponytail:` 폴링 10분·잠금 없음. 주문이 수만 건/일이 되면 `SKIP LOCKED` 배치로.

---

## R-06 — 스냅샷 잡과 복원: 매시 + 마감, 복원은 읽기 시점에

- **결정**:
  - `ranking.RankingSnapshotJob.run()`: ① `pg_try_advisory_xact_lock(hashtext('ranking-snapshot'))`(네이티브 쿼리 1개, `RankingSnapshotRepository`) — 못 잡으면 다른 인스턴스가 하는 중이라 종료 ② `RankingRefresher.refreshAll()`(R-01) ③ `RankingService.board()`의 전체 순위를 같은 `captured_at`(1개 값)으로 `ranking_snapshot`에 INSERT — `rank`·`total_asset_krw`·`check_rate`(NULL 허용).
  - 스케줄(Assumptions 기본값): `@Scheduled(cron="0 0 * * * *")` 매시 정각 + KR 마감 직후 `0 31 15 * * MON-FRI`(`Asia/Seoul`) + US 마감 직후 `0 1 16 * * MON-FRI`(`America/New_York`, 서머타임은 zone이 흡수). 공휴일의 여분 스냅샷은 무해.
  - **복원**(FR-009·SC-008): `RankingService.board()`가 `ZCARD == 0`이고 `users`가 비어 있지 않으면 최신 `captured_at` 배치의 스냅샷 행을 `RankingBoard.putAll`로 올린 뒤 계속한다. "다음 갱신에서 최신화"는 R-01의 체결·매시·스트림이 맡는다.
- **근거**: FR-009(RK-07) "주기적으로 사용자별 순위·총 평가자산·확인율·시각 저장, 장애 시 마지막 스냅샷으로 복원". **복원을 재계산이 아니라 스냅샷으로 하는 이유**: Redis가 비었다는 것은 `price:*`(TTL 60s)도 함께 사라졌다는 뜻이고, 그때 `valuate()`는 `QUOTE_UNAVAILABLE`을 던진다. 스냅샷은 DB에만 의존해 그 상황에서 유일하게 동작한다. 스키마·인덱스(`idx_ranksnap_time`·`idx_ranksnap_user`)는 001이 이미 이 용도로 만들었다(data-model §3 "004 FR-022 MDD·FR-009 복원용").
- **기각한 대안**: 기동 시에만 복원(`ApplicationReadyEvent`) — 런타임 Redis 장애를 다음 재시작까지 방치. 복원 전용 엔드포인트 — 계약에 없음. ShedLock 등 잡 잠금 라이브러리 — 의존성 추가, PostgreSQL 어드바이저리 락 한 줄이면 된다.

---

## R-07 — 라이벌: `backend.ranking.RivalService`, 상한은 사용자 행 잠금으로

- **결정**:
  - `POST /api/rivals {userId}` → `RivalService.add(me, target)`: 한 `@Transactional`에서 ① `me == target` → `RIVAL_SELF`(409) ② 대상 `users` 존재 확인 → 없으면 `NOT_FOUND`(404) ③ `UserRepository.findForUpdateById(me)`(`@Lock(PESSIMISTIC_WRITE)`, 001 파일 additive)로 내 행 잠금 ④ 이미 등록이면 **멱등 — 상태 변경 없이 201 + 현재 `rivalCount`** ⑤ `countByUserId(me) >= Constants.RIVAL_MAX(20)` → `RIVAL_LIMIT`(409) ⑥ INSERT → 201 `{rivalCount}`.
  - `DELETE /api/rivals/{userId}` → 존재하면 삭제 204, 없으면 404(계약).
  - 상대에게 알림·동의 요청 없음 — 만들 것이 없다(FR-010·FR-013).
- **근거**: FR-010·FR-011·SC-006 "21명째 등록 성공 0건". 라이벌 20 상한을 DB가 아니라 앱이 검사한다(schema.sql `rival` 주석 `ponytail:` — "트리거로 내리는 건 우회 사례가 나오면"). 동시 등록 두 건이 20을 넘는 경합은 내 사용자 행 잠금으로 직렬화 — 003 `findForUpdateByUserIdAndKind` 패턴과 같다. `RIVAL_LIMIT`·`RIVAL_SELF`는 `ErrorCode`에 이미 있다(409, 메시지 `라이벌은 20명까지 등록할 수 있습니다`).
  - 멱등 201 선택 이유: 계약 `Error.code` enum에 "이미 등록됨"에 해당하는 코드가 없다. 새 코드를 추가하는 것보다 `✓ 라이벌`을 두 번 눌러도 같은 화면이 되는 쪽이 사용자에게도 단순하다. 계약 409 description의 "이미 등록됨" 문구 정정을 001에 요청([contracts/README.md](./contracts/README.md) §2 ①).
- **기각한 대안**: 20 상한 DB 트리거 — schema.sql 결정과 배치. `rival` 테이블 전체 카운트 후 INSERT(잠금 없음) — 경합 시 21.

---

## R-08 — 포트폴리오 열람: `AssetValuationService` 결과를 **깎아서** 내려준다

- **결정**: `GET /api/users/{userId|me}/portfolio` → `PortfolioService.view(viewer, target)`:
  - 대상 live 지갑 → `assetValuationService.valuate(walletId)` → `holdings[] = positions.map(company, weightPct, pnlPct→returnPct, valueKrw)`. **`qty`·`avgPriceLocal`·`avgFxRate`·`priceEffectKrw`·`fxEffectKrw`는 DTO에 존재하지 않는다**(FR-015, 헌법 VII). 보유 0이면 `holdings = []`, `cashRatioPct = 100`(Edge "현금 100% 한 줄"은 화면이 그린다).
  - `rank` = `RankingService.rankOf(target)`(R-02 목록에서), `returnPct` = `(totalAssetKrw − SEED_KRW) ÷ SEED_KRW × 100`, `checkRatePct`(R-04), `isRival`·`isMe`.
  - 본인(`me` 또는 `userId == viewer`)만 `scorecard`(R-09)·`cutIn`(R-10). 타인은 둘 다 `null`.
  - 대상 없음 → 404. 비로그인은 `SecurityConfig` `anyRequest().hasAuthority(ROLE_USER)`가 401(FR-005).
- **근거**: FR-014·FR-015·SC-005. 스펙 Assumptions "보유 수량은 비노출 목록에 없지만 비중·평가액으로 역산 가능하므로 표시하지 않는다(오너 변경 가능)" — 계약 `Portfolio.holdings` description "수량 없음"으로 이미 고정. 총 평가자산은 랭킹·헤더·지갑과 같은 함수에서 나와 NF-01이 이 화면에도 성립한다.
- **테스트(SC-005)**: `PortfolioPiiTest` — 타인 포트폴리오 응답 JSON에 `qty`·`avgPrice`·`executedAt`·`googleSub`·`email` 키가 **없음**을 문자열 수준으로 단언.
- **기각한 대안**: 별도 조회 서비스로 평가 — 환율 통과 지점이 둘이 된다(헌법 III). 클라이언트에서 지갑 응답을 가리기 — 네트워크에 수량이 실린다.

---

## R-09 — 누적 성적표(FR-022): 순수 함수 `scoring.Scorecard` + 스냅샷·주문 집계

- **결정**:

  | 항목 | 식 | 입력 |
  | --- | --- | --- |
  | 누적 수익률 | `(totalAssetKrw − SEED) ÷ SEED × 100` | `valuate()` + `Constants.SEED_KRW`(§14) |
  | 확인율 | R-04 | `orders` 집계 |
  | MDD | 내 `ranking_snapshot`을 KST **날짜별 마지막 값**으로 접은 뒤 `max((peak − v) / peak)`. 표본 하루면 0 | `RankingSnapshotRepository.findByUserIdOrderByCapturedAtAsc` |
  | 종목별 기여도(%p) | `(Σ매도 amount_krw − Σ매수 amount_krw + 현재 평가액) ÷ SEED × 100` | `orders` `GROUP BY company_id, side SUM(amount_krw)` + `valuate().positions` |

  - 기여도는 **현금흐름 기준**이다: 매도 대금 − 매수 대금 + 지금 들고 있는 평가액 = 그 종목이 계좌에 남긴 손익(실현 + 미실현). 하루에 여러 번 사고팔아도 합산 하나로 끝난다(Edge). 매매 비용은 현금에서만 빠지므로 기여도 합과 총 손익은 비용만큼 다르다 — 003 FR-028과 같은 성질, 화면에 각주 한 줄.
  - 계산은 `Scorecard.of(...)` 순수 함수. 조회는 `PortfolioService`.
- **근거**: FR-022(SC-07), 001 data-model §3 "`(user_id, captured_at)` 인덱스는 004 FR-022 MDD('일별 스냅샷 기준')용". 기여도를 체결 시점 평단으로 계산하려면 매도 시점의 원가를 저장해야 하는데 `position.avg_price_local`은 매수마다 덮어써진다 — 저장하지 않는 값을 만들지 않는다(헌법 V).
- **기각한 대안**: 실현 손익 이력 테이블 — 헌법 V. MDD를 실시간 총자산으로 — 스펙이 "일별 스냅샷 기준"으로 정의.

---

## R-10 — 컷인 ③⑤⑥⑦(FR-016)과 "하루 1회"는 프론트 localStorage

- **결정**:
  - 판정(서버, `PortfolioService`, 본인 열람 시): ⑤ 누적 수익률 ≥ +20 → `genius` · ⑥ ≤ −20 → `hodl` · ⑦ `positions` 비어 있고 그 사용자 마지막 체결 시장(없으면 KR)의 6업종 평균 `changePct` ≥ +3 → `watching` · ③ 최근 7일 내 매도 주문 중 `현재가 ≥ 매도가 × 1.10`인 것이 있으면 → `sold_too_early`. 우선순위 ①→⑧ 규칙에 따라 **③ → ⑤ → ⑥ → ⑦** 순으로 첫 충족 1개. 003 `CutInRule` enum의 `PORTFOLIO_VIEW` 항목을 그대로 쓴다(키·임계값 상수 재사용). 판정 데이터 조회 실패 → `cutIn = null`, 열람은 정상(Edge).
  - **"같은 조건 하루 1회"는 프론트가 건다**: `features/trade/CutInLayer`(003)가 이미 있다. 여기에 `useCutInOnce(key)` — `localStorage["cutin:{key}:{yyyy-MM-dd}"]`가 있으면 표시 생략, 없으면 표시하고 기록. **003의 ①②④⑧에도 그대로 적용된다**(003 tasks T064 ⚠ "저장 위치 미정" 해소).
- **근거**: FR-016(RK-10), 003 R-11 "③⑤⑥⑦은 포트폴리오·지갑 열람 시(004 RK-10)", 003 constants.md §4 표. 컷인은 연출이라 기기별로 하루 1회면 충분하고, 서버에 표시 이력을 두면 테이블(헌법 V 금지)이나 Redis 키(infra §5 표 추가·소유 패키지 문제)가 필요하다. `localStorage`는 두 문제를 다 피한다.
- **기각한 대안**: Redis `cutin:{userId}` — 키·소유 패키지 추가. 세션 속성 — 로그아웃하면 하루 1회가 풀린다. DB — 헌법 V.

---

## R-11 — `GET /api/users/me/orders`: 004 소유, DTO는 계약에 맞춘다

- **결정**: `scoring.MyOrdersController` + `MyOrdersService` — `OrderRepository.findByUserIdOrderByExecutedAtDesc(userId, PageRequest.of(page, 21))`로 21건 읽어 `hasMore = size > 20`, 20건 반환. 항목은 계약 `MyOrder` **그대로**: `orderId, executedAt, company, side, qty, priceLocal, saw, t1{status, closeLocal, returnPct}`. 003이 만들어 두고 쓰지 않는 `order/dto/MyOrderResponse`(계약에 없는 `fxRate·amountKrw·feeKrw·taxKrw` 포함)는 **삭제**(003 오너 승인 — 003 tasks T056이 "004 소유·계약 정합 후"로 보류한 그 항목).
- **근거**: 001 `OpenApiDiffTest` 주석 "`/api/users/me/orders`·`/api/users/{userId}/portfolio`는 004 소유라 목록에서 제외". `ContractDocs.assertMatchesContract`가 200 응답 최상위 속성 이름을 계약과 대조하므로 초과 필드는 빌드 실패다. 헌법 I — 계약이 진실. 본인만이라 `executedAt`·`qty` 노출은 문제없다(FR-015는 **타인** 열람 규칙).
- **기각한 대안**: 계약을 DTO에 맞춰 확장 — 화면(S9 성적표)이 금액을 요구하지 않는다.

---

## R-12 — `order.placed` Kafka 컨슈머는 만들지 않는다

- **결정**: 004는 컨슈머를 두지 않는다. 003이 "컨슈머는 004 소관"이라 적어 둔 용도 둘 중 **랭킹 재계산 트리거**는 R-01의 프로세스 내 `RankingRefresher.refresh(userId)`가 대신하고, **통계 집계**는 근거 FR이 없다.
- **근거**: 헌법 I·V(FR 없는 기능 금지). `core` 프로파일에 Kafka가 없어 컨슈머로 만들면 랭킹이 `data`에서만 움직인다. 이벤트 자체(프로듀서·토픽)는 그대로 둔다 — 2차 통계나 외부 소비자가 생기면 그때 붙인다.
- **기각한 대안**: 컨슈머가 ZADD — 같은 프로세스에서 큐를 한 바퀴 돌 뿐이고 `core`에서 동작하지 않는다.

---

## R-13 — 프론트: S8·S9 두 화면, 훅은 `lib/ranking.ts`, 001 셸 컴포넌트 배치

- **결정**:
  - `app/ranking/page.tsx`(스텁 교체, S8): 탭 `전체/라이벌`은 `useState`(URL 파라미터 아님 — 새로고침에 살아야 할 상태가 아니다) · `useRankingBoard(tab)`(`useInfiniteQuery`, `qk.rankingBoard(tab)`, **`refetchInterval: 30_000`** — SC-003 30초·SC-006 1초는 mutation 후 즉시 무효화로) · 헤더 `갱신 HH:MM`(`formatHhmm(updatedAt)`) + **`FxRateLabel`(001)** · 행: 1~3위 accent, 내 행 `neon-blue/10 + border-l-2`, 확인율 `< 30 → text-ink-faint`, `null → —`, 닉네임 → `/portfolio/{userId}`, `RivalButton`(내 행에는 없음) · 목록 끝에 `더 보기` + 그 버튼이 보이면 자동으로 이어 읽음(R-16) · 내 순위는 목록 아래 `sticky` 한 줄 · 하단 `RankingDisclaimer`(001) · 라이벌 0명 빈 상태 문구(S8 표).
  - **헤더 환율의 출처는 `FxRateLabel` 하나다 (2026-09-02 analyze D1)**. 그 컴포넌트는 props가 없고 `useFx()`로 직접 읽으며 `환율 정보 없음`·`⚠ StaleFxBadge`를 이미 안에서 처리한다. 004가 `Ranking.fx`로 같은 줄을 다시 그리면 표시 경로가 둘이 되고, 프런트 규칙(`AGENTS.md §4` "환율은 `useFx()` 단일 통과 지점")과도 어긋난다. 응답의 `Ranking.fx`는 계약이 요구하는 필드라 **조회 시점 게이트 값**으로 채우되 화면은 읽지 않는다 — 001 `Wallet.fx`와 헤더 `useFx()`의 관계가 같다. **점수를 만든 환율과 같다고 주장하지 않는다**: `board()`는 ZSET 점수를 읽을 뿐 `valuate()`를 부르지 않고, 그 점수는 007 스트림이 다른 시점 값으로 썼을 수 있다(analyze 2차 I2).
  - 퍼센트 표기 함수가 `@/lib/format.ts`에 없다(원화·환율·시각만 있다). 부호 있는 퍼센트는 003 `features/trade/format.ts`의 `pct`에 있고, 그 파일이 *"쓰는 곳이 늘면 그때 `lib`으로 올린다"*고 스스로 적어 두었다 — `WalletCard`(003 S10)가 이미 거기서 끌어 쓰고 004가 세 번째다. `pct`를 `lib/format`으로 올려 `formatSignedPct`로 두고 거래 모듈은 재수출만 남긴다(그 파일이 `won`·`rate`·`hhmmKst`를 이미 그렇게 넘겼다). 부호 없는 `formatPct`는 확인율·비중용으로 새로 만든다.
  - 같은 이유로 `WalletCard`의 `INDUSTRY_LABEL`(업종 한글 표기)도 `lib/industry.ts`로 올린다 — 004 보유 목록이 두 번째 소비자다. 003 S10과 004 S9는 보유 목록의 모양이 거의 같으므로 행 구성·손익 색 규칙을 그쪽에 맞춘다. 다른 점은 **004에 수량·평단 열이 없다**는 것 하나다(FR-015).
  - `app/portfolio/[userId]/page.tsx`(S9, `me` 허용): 상단 닉네임·순위·`RivalButton` · 총 평가자산·수익률·확인율 · `HoldingsList`(종목·업종·비중·수익률·평가액 + 현금 한 줄) · **본인만**: `Scorecard`(누적 수익률·확인율·MDD·기여도) → `MyOrdersList`(20건 + 더 보기, `확인한 정보 뉴스 ✓ 차트 ✓ …` + `채점 대기`/성과율) · `cutIn`이 있으면 `CutInLayer` + `useCutInOnce`.
  - `RivalButton`: `useMutation`(POST/DELETE) → 성공 시 `['ranking']`·`qk.portfolio(userId)` 무효화. `+ 라이벌` ↔ `✓ 라이벌`. 21명째는 서버 409 `RIVAL_LIMIT` `message`를 버튼 아래 한 줄로(toast 금지 — `frontend/AGENTS.md §3`).
  - 로그인 가드: 001 US4의 `RequireAuth`(T067)·`useRequireLogin`(T068)이 **미착수**다. 004 화면은 `useAuth()`로 `nicknameConfirmed`일 때만 조회(`enabled`)하고, 비로그인이면 `auth:required` 이벤트를 쏘아 001 `LoginDialog`에 맡긴다. `RequireAuth`가 머지되면 그것으로 교체.
  - 상태 처리는 `AreaState`(002)·`RetryCard`(001)·스켈레톤. 숫자는 `num` 유틸·`@/lib/format`.
- **근거**: `spec/screens.md S8·S9`, `frontend/AGENTS.md`(TanStack Query·`qk`·`RetryCard`·toast 금지·`num`), 001 tasks T055·T060("004가 랭킹 화면에 삽입"), `lib/queryKeys.ts`에 `ranking(scope)`·`portfolio(userId)`·`orders` 키와 `invalidateAfterTrade`의 ranking·portfolio 무효화가 **이미** 있다 — 004는 키를 추가하지 않는다.
- **기각한 대안**: 탭을 URL `?tab=`로 — `useSearchParams` Suspense 경계(AGENTS.md §8). 폴링 5초 — 백엔드 p95 100ms 목표는 지키지만 사용자 수백 × 5초는 의미 없는 부하, 스펙은 30초.

---

## R-14 — 테스트 선행 대상(헌법 IX) — 돈 경로

랭킹 점수·확인율·T+1 성과율·MDD·기여도는 전부 돈 경로다. MR 리뷰어 2명. 아래를 구현보다 먼저 쓴다.

| 테스트 | 검증 | 근거 |
| --- | --- | --- |
| `RankingOrderingTest` | 동점 → 확인율 DESC → 닉네임 ASC, `null` 확인율 최후, 커서 페이지 경계(첫 페이지·이어 읽기·마지막 페이지·`limit` 범위·목록이 움직인 뒤의 커서) | FR-001·002 |
| `RankingCursorTest` | 인코딩 ↔ 디코딩 왕복, 닉네임에 구분자가 섞여도 깨지지 않음, 손상된 커서 → `VALIDATION` | FR-002 |
| `CheckRateTest` | 4·2·0·4 → 62.5%, 0건 → null, seed penguin1 → 66.67% | FR-021 |
| `ScoringEngineTest` | 매수/매도 부호, T+1 공휴일 → 다음 거래일, US 종목 US 캘린더(KST 23:00 체결 → ET 당일), 종가 없음 → 미채점 유지, 재실행 멱등 | FR-019, Edge |
| `ScorecardTest` | MDD(고점 갱신·하루 표본 0·날짜별 마지막 값), 기여도 = 매도−매수+평가액, 누적 수익률 | FR-022 |
| `RivalServiceIT` | 20 상한(21번째 409), 자기 자신 409, 재등록 멱등 201, 해제 204/404, 대상 탈퇴 시 소멸 | FR-010·011 |
| `RankingSnapshotJobIT` | 스냅샷 행 수 = 사용자 수·같은 captured_at, `FLUSHDB` 후 조회 → 스냅샷 순위 복원 → `refreshAll` 후 최신화, 어드바이저리 락 | FR-009·SC-008 |
| `PortfolioPiiTest` | 타인 응답에 `qty`·`avgPrice`·`executedAt`·`googleSub` 부재, `scorecard`·`cutIn` null | FR-015·SC-005 |
| **`RankingConsistencyIT`** | 환율·현재가 고정 → `GET /api/ranking`.me.totalAssetKrw == `GET /api/wallet`.totalAssetKrw == `GET /api/users/me/portfolio`.totalAssetKrw(원 단위) · 매수 체결 후 `RankingRefresher` 경유 ZSET 점수 == 지갑 · 환율 변경 후 재계산 → 함께 이동 | **FR-008 · NF-01 · 머지 게이트** |
| `RankingContractTest` | 004 소유 5 operation — `ContractDocs.assertMatchesContract` | 헌법 I |

`Nf01FxConsistencyIT`(001)·`NfConsistencyIT`(003)와 같은 `seed/R__006_users.sql` 픽스처(`penguin1`~`3`)를 쓴다. 새 seed 파일은 만들지 않는다.

---

## R-15 — 30초 반영(FR-006·SC-003)의 프로파일별 책임

| 프로파일 | 현재가·환율 트리거 | 내 체결 | 매시 |
| --- | --- | --- | --- |
| `data`·`full` | 007 `stream-realtime` 5초 마이크로배치(≤ 30초) | `RankingRefresher.refresh` 즉시 | `RankingSnapshotJob` |
| `core` | **시세 틱 원천이 없다**(seed 목 고정) — 재계산할 사건이 없음 | 〃 | 〃 |

`core`에서 FR-006을 시연하려면 `quickstart.md` US2처럼 Redis `price:*`를 직접 바꾸고 `RankingRefresher.refreshAll()`을 테스트에서 호출한다. `core`에 30초 폴링 재계산을 넣지 않는다 — 007과 같은 일을 두 번 하는 것이고(헌법 V), 실제 틱은 `data`에만 있다.

---

## R-16 — 순위표 페이지네이션: 정렬 키 커서 (2026-09-21, FR-002 개정)

- **결정**: `GET /api/ranking`이 `cursor`·`limit`(기본 30, 상한 50)을 받고 `items`·`nextCursor`를 돌려준다. `top`·`around`는 없앤다.
  - 커서는 **마지막 행의 정렬 키**(`totalAssetKrw`·`checkRate`·`nickname` + 진단용 `userId`)를 base64url로 감싼 불투명 문자열이다. 서버는 정렬된 목록에서 `RankingOrder.ORDER.compare(row, cursor) > 0`인 **첫 자리**부터 `limit`행을 자른다.
  - `rank`는 전체 순위 그대로다. 전량을 이미 정렬해 들고 있으므로(R-02) 페이지를 잘라도 번호가 어긋날 자리가 없다 — DB 키셋 페이징과 다른 점이다.
  - `me`는 모든 페이지 응답에 실린다. 화면은 목록 밖에 `sticky`로 고정해 그린다(SC-001).
  - 라이벌 탭도 같은 경로다. 상한이 나 + 20명이라 늘 한 페이지로 끝난다.
- **근거**:
  - **offset은 이 목록에서 쓸 수 없다.** 007 스트림이 5초마다 점수를 고쳐 쓰므로(R-01) `page=2`로 끊으면 그사이 한 명이 위로 올라오는 것만으로 다음 페이지 전체가 한 칸 밀린다 — 같은 사람이 두 번 나오거나 통째로 빠진다. `useMyOrders`가 `page`로 되어 있는 것은 주문이 **다시 정렬되지 않는 목록**이라서고, 그 선례가 여기로 넘어오지 못하는 이유가 이것이다.
  - **정렬 키는 이미 하나다.** `RankingOrder.ORDER`가 FR-001의 규칙 전부를 담고 있고 닉네임이 유일하므로 `(자산, 확인율, 닉네임)`은 목록에서 유일하다. 커서 비교에 같은 comparator를 그대로 쓰면 정렬 의미가 둘로 갈리지 않는다.
  - **잘라 내는 비용이 사실상 없다.** `board()`는 원래도 전량을 읽어 정렬한다 — 페이지는 그 결과의 `subList`다.
- **대가 (알고 고른 것)**:
  - 커서를 받아 둔 뒤 그 행의 자산이 크게 움직이면 경계에서 몇 행이 겹치거나 빠진다. 자리 번호로 끊을 때의 **체계적인** 밀림과 달리 한 행의 이동에만 걸리는 오차이고, 30초 폴링이 첫 페이지부터 순서대로 다시 이어 읽으며 메운다(TanStack `useInfiniteQuery`는 refetch 때 `getNextPageParam`으로 커서 사슬을 다시 만든다).
  - 페이지를 넘길 때마다 `rankedAll()`(Redis 전량 + `findAllById` + 확인율 집계)이 한 번 더 돈다. 사용자 수백 규모에서는 수 ms이고 p95 100ms 안이다.
- **기각한 대안**:
  - `page`·`hasMore`(주문 목록과 같은 모양) — 위의 밀림. 스크롤을 내리는 사람에게 같은 닉네임이 두 번 보이는 화면이 된다.
  - 조회 세션 동안 정렬 결과를 얼려 두기(스냅샷 토큰) — 사용자마다 목록 한 벌을 서버가 들고 있어야 하고, 그동안 순위가 멈춘다. SC-003(30초 반영)과 정면으로 부딪힌다.
  - `around`를 남기고 무한 스크롤을 얹기 — 같은 사람이 목록과 `around`에 두 번 나오고, 그때 `+ 라이벌` 버튼도 둘이 되어 어느 쪽을 눌렀는지 알 수 없다(`app/ranking/page.tsx`가 검색 결과에 대해 이미 적어 둔 이유와 같다).
  - `anchor=me`(내 순위가 든 페이지로 점프) — 커서를 한 종류 더 만들고 `useInfiniteQuery`의 사슬이 1페이지에서 시작하지 않게 된다. 고정 줄이 순위·자산을 이미 보여 주므로 스펙 Out of Scope로 미뤘다.
- `ponytail:` 정렬 결과를 5초쯤 캐시하면(007 마이크로배치 주기) 페이지를 넘길 때마다 도는 확인율 전체 집계가 한 번으로 줄어든다. 지금 넣지 않은 이유는 `me` 자가 복구 경로(R-01)가 같은 요청 안에서 목록을 **다시** 읽기 때문이다 — 캐시를 두면 그 재읽기를 무효화하는 규칙이 하나 더 붙고, 수백 규모에서 아직 그럴 값이 없다. R-02의 1만 명 임계와 같은 자리에서 함께 본다.


## Technical Context 미확정 항목 → 해결

| 항목 | 해결 |
| --- | --- |
| ZSET 갱신 주기(`arch/architecture.md §8` 남은 결정) | 008 clarify(2026-08-28) 5초 마이크로배치 — 007 구현 완료. 004는 갱신 주체를 추가하지 않고 체결 직후·매시만 더한다(R-01) |
| `updatedAt` 원천 | Redis `ranking:updated_at`(R-03) — 007 한 줄 + infra §5 표 갱신 요청 |
| `t1-scoring` 실행 위치 | 백엔드 `@Scheduled` 10분 폴링(R-05). 008 `scheduler` 컨테이너 의존 없음 |
| 컷인 "하루 1회" 저장 위치(003 미결) | 프론트 localStorage(R-10) |
| `MyOrderResponse` ↔ 계약 불일치(003 보류) | DTO를 계약에 맞추고 003 DTO 삭제(R-11) |
| 라이벌 중복 등록 응답 | 멱등 201(R-07) + 계약 description 정정 요청 |
| 신규 가입자의 ZSET 등재(analyze G1) | 가입 커밋 후 등재 + 읽기 시점 자가 복구(R-01) |
| 헤더 환율 표시 경로 중복(analyze D1) | `FxRateLabel` 하나. `Ranking.fx`는 근거 필드(R-13) |
| 컷인 ⑦의 시장 전 종목 조회(analyze I1) | `CompanyRepository.findByMarket` additive 추가(R-10·data-model §1-9) |
| 퍼센트 포맷 함수 부재(analyze A1) | `@/lib/format.ts`에 `formatPct`·`formatSignedPct` 추가(R-13) |

## 이 plan이 다른 스펙·후속에 남기는 것

- **007**: `stream_realtime.process_batch()` 끝에 `ranking:updated_at` SET 한 줄([contracts/internal.md](./contracts/internal.md) §1). 007 오너 코드 MR.
- **001 계약 docs MR (2026-09-21, FR-002 개정)**: `GET /api/ranking`에 `cursor`·`limit` 파라미터와 `400`, `Ranking`의 `top`·`around` → `items`·`nextCursor`. **코드 MR보다 먼저 머지한다** — `pnpm gen:api`가 만든 타입이 화면보다 늦으면 프런트가 통째로 깨진다(R-16).
- **001 계약 docs MR (US1 착수 전)**: [contracts/README.md](./contracts/README.md) §2 — `Ranking.fx` nullable(환율 성공값 전무 시 랭킹은 살아야 한다 — 001 clarify Q4·`Wallet.fx`와 같은 규칙), `Ranking.me` null 조건 명시, `POST /api/rivals` 409 문구, 선택으로 `503` 선언. **②는 US1 구현이 계약을 어기지 않으려면 선행이다**(analyze O1).
- **001 코드**: `RegistrationService`에 가입 후 등재 한 줄, `UserRepository.findForUpdateById`, `CompanyRepository.findByMarket`, `OrderRepository` 집계·채점 쿼리, `RivalRepository.findByUserId`, `RankingBoard` 확장 — 전부 additive, 001 오너 리뷰.
- **003**: `OrderService.place()`에 `rankingRefresher.refresh(userId)` 한 줄(커밋 후, 컷인 판정이 이미 부른 `valuate()` 결과를 재사용) · `order/dto/MyOrderResponse` 삭제 · `CutInLayer`에 `useCutInOnce` — additive, 003 오너 리뷰.
- **spec.md 정정 요청(docs MR, 스펙 오너 승인)**: FR-006 30초 반영에 프로파일 조건 한 줄(`core`에는 시세 틱 원천이 없다 — R-15), Key Entities의 "랭킹 스냅샷 … 이 스펙이 생성"을 "001 스키마가 이미 보유"로. 둘 다 구현 비차단.
- **기획 문서**: `arch/infra.md §5` Redis 키 표 +1행(`ranking:updated_at`), `arch/architecture.md §1-2` 랭킹 연산 표를 전량 적재 방식으로 갱신(R-02), `§8` "ZSET 갱신 주기" 체크(008 clarify 반영).
- **2차**: 즉시 채점 = `ScoringEngine`에 트리거 하나 추가. 라이벌·랭킹은 `wallet.kind`별로 갈라질 자리(`RankingBoard.KEY`에 kind 접미).
