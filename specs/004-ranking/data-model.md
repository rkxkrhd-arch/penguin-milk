# Phase 1 Data Model: 004-ranking

> **스키마 변경 0.** 004는 새 테이블·새 컬럼·새 Flyway 버전을 만들지 않는다.
> `backend/src/main/resources/db/migration/V1__baseline.sql`(= `specs/001-foundation/schema.sql`, `verifySchemaSync`가 SHA 대조)이 004가 읽고 쓰는 모든 컬럼을 이미 보유한다 — `ranking_snapshot`·`rival`·`orders.scored_*`는 001이 004를 위해 만들어 둔 것이다(001 data-model.md §3 "랭킹", `orders` 행 "004 `scored_at`·`score_close_local`·`score_return`").
> 이 문서는 (1) 004가 각 테이블·Redis 키에 하는 읽기/쓰기 (2) 001·003 소유 파일에 additive로 더하는 코드 (3) 저장하지 않는 파생 값의 식 — 을 정한다.
> 관련: `spec.md` FR-001~023, [research.md](./research.md) R-01~R-11, `constitution.md III·V·VI·VII`.

## 0. 004가 건드리는 저장소 — 전부 존재

### PostgreSQL (`V1__baseline.sql`)

| 테이블 | 004의 관계 | 근거 컬럼 (이미 있음) | 스키마 변경 |
| --- | --- | --- | --- |
| `ranking_snapshot` | **INSERT**(매시·마감 스냅샷 잡) · **READ**(복원·MDD) | `user_id`·`rank`·`total_asset_krw`·`check_rate NUMERIC(5,4) NULL`·`captured_at`, `idx_ranksnap_time`·`idx_ranksnap_user`, `ON DELETE CASCADE` | 없음 |
| `rival` | **INSERT / DELETE**(등록·해제) · READ(라이벌 탭·`isRival`) | PK `(user_id, rival_user_id)`, `CHECK (user_id <> rival_user_id)`, 양쪽 FK `CASCADE` | 없음 |
| `orders` | **UPDATE `scored_at`·`score_close_local`·`score_return`**(네이티브, T+1 채점) · READ(`saw_*` 집계, 성적표, 기여도 `amount_krw`) | `idx_order_unscored`(부분 인덱스 — 미채점만 스캔), `idx_order_user`, CHECK(세 컬럼 동시 NULL/NOT NULL) | 없음 |
| `users` | READ(닉네임) · **행 잠금**(라이벌 상한 직렬화, R-07) | `id`·`nickname` | 없음 |
| `wallet`·`position` | READ — **`AssetValuationService` 경유만** | — | 없음 |
| `company` | READ(업종·통화, 컷인 ⑦ 시장 평균) | — | 없음 |
| `market_calendar` | READ(T+1 거래일 — `MarketCalendarRepository` 경유) | `is_trading_day` | 없음 |
| `daily_price` | READ(T+1 종가 — `DailyPriceRepository` 경유) | `close_local`, PK `(company_id, trade_date)` | 없음 |
| `fx_rate` | **직접 접근 안 함** — `FxGate` 경유(헌법 III, ArchUnit) | — | 없음 |

### Redis (`arch/infra.md §5`)

| 키 | 타입 | TTL | 004의 관계 | 소유 코드 |
| --- | --- | --- | --- | --- |
| `ranking:live` | ZSET member=`userId`(문자열) score=총 평가자산(원 정수) | 없음 | READ(`ZREVRANGE 0 -1 WITHSCORES`, `ZCARD`) · WRITE(`ZADD` — 체결 직후·매시·복원) · DELETE(탈퇴, 001) | `backend.ranking.RankingBoard` **만**(ArchUnit) — 007 Python 잡은 별도 쓰기 주체 |
| **`ranking:updated_at`** (신규, R-03) | String — epochSeconds | 없음 | WRITE(ZSET 쓰기마다) · READ(`Ranking.updatedAt`) | `RankingBoard` + 007 `stream_realtime.py`(요청) |
| `price:{mkt}:{code}`·`fx:usdkrw*` | — | — | **직접 접근 안 함** — `QuoteService`·`FxGate` 경유 | 001 |

`ranking:updated_at`은 `arch/infra.md §5` 표에 11번째 행으로 더했다(T066, 2026-08-28). `noeviction`·TTL 없음은 `ranking:live`와 같은 이유 — 축출되면 갱신 시각이 사라진다.

### 브라우저 (프론트, R-10)

| 키 | 값 | 용도 |
| --- | --- | --- |
| `localStorage["cutin:{imageKey}:{yyyy-MM-dd}"]` | `"1"` | 컷인 "같은 조건 하루 1회" — 003 ①②④⑧·004 ③⑤⑥⑦ 공용 |

**새 테이블·Kafka 토픽·이벤트·Redis 키(위 1개 외) 없음**(헌법 V).

## 1. 001·003 소유 파일에 004가 더하는 것 — additive 코드 (스키마 무관)

**★ 001·003 오너 리뷰.** `schema.sql`·`arch/data-model.md`는 건드리지 않는다.

### 1-1. `backend.ranking.RankingBoard` (001, 확장 — 004가 이 패키지의 주인이 된다)

| 메서드 | 용도 |
| --- | --- |
| `put(userId, totalAssetKrw)` (기존) → 내부에서 `ranking:updated_at`도 SET | R-03 |
| `putAll(Map<Long, Long>)` — 파이프라인 ZADD + updated_at SET | 전체 재계산·복원 |
| `List<Entry> all()` — `ZREVRANGE 0 -1 WITHSCORES` → `(userId, score)` | R-02 |
| `Optional<Instant> updatedAt()` | `Ranking.updatedAt` |
| `remove(userId)`·`score(userId)`·`size()` (기존) | 탈퇴·테스트 |

### 1-2. `backend.wallet.OrderRepository` (001·003) — 쿼리 4개 추가

```
// 확인율 — 전 사용자 (랭킹) · 특정 사용자 (포트폴리오·성적표)   R-04
@Query("select o.userId, count(o), sum(case when o.sawNews then 1 else 0 end + case when o.sawChart then 1 else 0 end
        + case when o.sawVolume then 1 else 0 end + case when o.sawFin then 1 else 0 end)
        from Order o group by o.userId")
List<Object[]> checkRateInputsAll();
… checkRateInputs(@Param userId)

// 기여도 — 종목별 매수/매도 체결금액 합   R-09
@Query("select o.companyId, o.side, sum(o.amountKrw) from Order o where o.userId = :userId group by o.companyId, o.side")
List<Object[]> tradedAmountByCompany(@Param userId);

// T+1 채점 대상 — 부분 인덱스 idx_order_unscored 사용   R-05
List<Order> findByScoredAtIsNullOrderByExecutedAtAsc();

// T+1 채점 쓰기 — @Immutable 우회(네이티브). scored_at IS NULL 조건으로 멱등   R-05
@Modifying @Query(value = "update orders set scored_at = now(), score_close_local = :close, score_return = :ret
        where id = :id and scored_at is null", nativeQuery = true)
int scoreT1(@Param id, @Param close, @Param ret);

// 컷인 ③ — 최근 7일 매도   R-10
List<Order> findByUserIdAndSideAndExecutedAtAfter(Long userId, String side, OffsetDateTime since);
```

`findByUserIdOrderByExecutedAtDesc(userId, Pageable)`(003 추가)은 그대로 성적표 목록에 쓴다.

### 1-3. `backend.user.UserRepository` (001) — 잠금 1개

```
@Lock(LockModeType.PESSIMISTIC_WRITE)
Optional<User> findForUpdateById(Long id);      // 라이벌 20 상한 직렬화 (R-07) — 003 findForUpdateByUserIdAndKind 패턴
List<User> findAllById(Iterable<Long>)           // JpaRepository 기본 — 닉네임 조인용
```

### 1-4. `backend.user.RivalRepository` (001) — 조회 1개

```
List<Rival> findByUserId(Long userId);           // 내 라이벌 목록 (라이벌 탭·isRival)
// 기존: deleteByRivalUserId · countByUserId · deleteById(RivalId)
```

### 1-5. `backend.order.OrderService.place()` (003) — 1줄

커밋 후 `orderPlacedProducer.publish(...)` 옆에 `rankingRefresher.refresh(principal.userId())`. 실패해도 체결에 영향 없음(예외는 `RankingRefresher` 안에서 로그로).

**컷인 ⑧ 판정이 같은 요청에서 부른 `valuate()`를 재사용하지 않는다.** 그 값은 `holdingWeightPct` 안에 갇혀 있고, 전량 매도면 그 메서드가 평가를 건너뛴다 — 포지션이 닫혀 순위가 가장 크게 움직이는 경우다. 값을 빼내려면 003 돈 경로 메서드의 구조를 바꿔야 하는데, 지갑 하나 평가는 Redis 몇 번이라 003 SC-001(2초) 예산에 무의미하다. 아끼는 값보다 결합이 비싸다.

### 1-6. `backend.order.dto.MyOrderResponse` (003) — **삭제**

계약 `MyOrder`와 불일치(초과 필드 4개). 004 `scoring.dto.MyOrder`가 대신한다(R-11). 사용처 없음(003 T056 보류분).

### 1-7. `frontend/src/features/trade/CutInLayer.tsx` (003) — `useCutInOnce(key)` 추가

localStorage 하루 1회 게이트. 003 결과 다이얼로그와 004 포트폴리오가 같은 레이어·같은 훅을 쓴다.

### 1-8. `backend.common.config` — `SchedulingConfig`(`@EnableScheduling`) 신규

001·003에 스케줄러가 없었다. `@Scheduled` 두 잡(스냅샷·T+1)을 위해 한 번 켠다. 테스트는 `spring.task.scheduling.enabled=false`류 프로퍼티 대신 잡 메서드를 직접 호출한다.

### 1-9. `backend.company.CompanyRepository` (001·002) — 조회 1개 *(2026-09-02 analyze I1)*

```
List<Company> findByMarket(String market);       // 컷인 ⑦ — 그 시장 6업종 평균 등락률 (R-10)
// 기존: findByIndustryAndMarketOrderByCode(industry, market)
```

⑦은 보유 0인 사용자가 자기 포트폴리오를 열 때만 판정하므로 호출 빈도가 낮다. 기존 메서드를 업종 6회 부르는 것보다 한 번이 싸다.

### 1-10. `backend.user.RegistrationService` (001) — 가입 후 랭킹 등재 *(2026-09-02 analyze G1)*

`confirmNickname()`은 계정과 지갑만 만들고 `ranking:live`를 건드리지 않는다. 그대로 두면 갓 가입한 사람이 랭킹에서 자기 행을 못 본다(spec Edge Cases·SC-001 위반). 커밋 후 `rankingRefresher.refresh(user.getId())`를 부른다.

- `TransactionSynchronizationManager.registerSynchronization(...afterCommit)` — 001 `WithdrawalService.sweepAgainAfterCommit`와 같은 패턴. 트랜잭션이 롤백되면 ZSET에 유령이 남지 않는다.
- 실패는 `RankingRefresher` 안에서 흡수된다. 가입 자체가 랭킹 때문에 실패하지 않는다.
- 이 훅이 놓치는 계정(변경 전 가입자, `valuate()` 실패로 건너뛴 지갑)은 `RankingService`의 읽기 시점 자가 복구가 덮는다(§3-1).

### 1-11. `frontend/src/lib/format.ts` (001) — 퍼센트 포맷 *(2026-09-02 analyze A1)*

`formatKrw`·`formatSignedKrw`·`formatRate`·`formatHhmm`만 있고 퍼센트가 없다. 부호 있는 퍼센트는 003 `features/trade/format.ts`의 `pct(value, digits = 2)`에 있는데, 그 파일이 자기 주석에 *"쓰는 곳이 늘면 그때 `lib`으로 올린다"*고 적어 두었다. `WalletCard`(003 S10)가 이미 거기서 끌어 쓰고 004가 세 번째다.

```
formatSignedPct(value, digits = 2): string   // "+2.40%" — 수익률·T+1 성과·기여도(%p는 접미만 다름)
formatPct(value, digits = 2): string         // "66.67%" — 확인율·비중. 부호를 붙이지 않는다
```

`features/trade/format.ts`는 `export const pct = formatSignedPct`로 재수출해 003·`WalletCard` 호출부를 건드리지 않는다 — 같은 파일이 `won`·`rate`·`hhmmKst`를 이미 그렇게 001 모듈로 넘겼다.

### 1-12. `frontend/src/lib/industry.ts` (신규) — 업종 한글 표기 *(2026-09-02, 003 S10 머지 후)*

003 `features/wallet/WalletCard.tsx`가 `INDUSTRY_LABEL` 표를 들고 있고 *"002가 같은 표를 쓰게 되면 그때 `lib`으로 올린다"*고 적어 두었다. 004 포트폴리오의 보유 목록이 두 번째 소비자라 그 시점이 됐다. 표를 `lib/industry.ts`로 옮기고 `WalletCard`의 import 한 줄을 바꾼다(★ 003 파일).

## 2. 004 신규 엔티티 매핑 (테이블은 기존)

### `backend.ranking.RankingSnapshot` ↔ `ranking_snapshot`

| 필드 | 컬럼 | 비고 |
| --- | --- | --- |
| `id` | `id` IDENTITY | |
| `userId` | `user_id` | FK CASCADE — 탈퇴 시 DB가 지운다 |
| `rank` | `rank` | `>= 1` |
| `totalAssetKrw` | `total_asset_krw` | `long` |
| `checkRate` | `check_rate` | `BigDecimal(5,4)` 또는 `null`(주문 0건) |
| `capturedAt` | `captured_at` | 한 번의 잡 실행은 **같은 값** — 배치 식별자 역할 |

`RankingSnapshotRepository`:

```
List<RankingSnapshot> findByCapturedAt(OffsetDateTime capturedAt);          // 복원 — 최신 배치
Optional<OffsetDateTime> findMaxCapturedAt();                                 // @Query select max(s.capturedAt)
List<RankingSnapshot> findByUserIdOrderByCapturedAtAsc(Long userId);         // MDD (idx_ranksnap_user)
@Query(value = "select pg_try_advisory_xact_lock(hashtext('ranking-snapshot'))", nativeQuery = true)
boolean tryLockSnapshotJob();                                                // blue/green 중복 실행 방지 (R-06)
```

`Rival`·`RivalId`·`RivalRepository`는 001 것을 그대로 쓴다(`backend.user`). `Order`는 `@Immutable` 유지.

## 3. 쓰기 규칙

### 3-1. `ranking:live` 갱신 (R-01)

| 사건 | 대상 | 값 |
| --- | --- | --- |
| **닉네임 확정 커밋 직후** (`RegistrationService`) | 새 계정 1명 | `assetValuationService.valuate(walletId).totalAssetKrw` (= 시드) |
| 내 체결 커밋 직후 (`OrderService.place`) | 나 1명 | 〃 |
| 매시 정각 · KR 15:31 KST · US 16:01 ET (`RankingSnapshotJob`) | live 지갑 전부 | 〃 (지갑마다) |
| **읽기 시점 자가 복구** (`RankingService.board`에서 `me` 부재) | 나 1명 | 〃 |
| 007 스트림 (data·full) | 현재가 → 보유자 / 환율 → 전체 | Python `total_asset_krw` — 같은 산식·`fx:usdkrw:last` |
| 복원 (`ZCARD == 0`) | 최신 스냅샷 배치 전부 | `ranking_snapshot.total_asset_krw` |

ZSET 쓰기마다 `ranking:updated_at = now()`. `valuate()`가 `QUOTE_UNAVAILABLE`/`FX_UNAVAILABLE`을 던지면 **그 지갑은 건너뛰고 이전 점수를 유지**한다(틀린 점수보다 낡은 점수 — 007 `recompute_scores`와 같은 정책).

### 3-2. `ranking_snapshot` INSERT (R-06)

잡 1회 = 순위표 전체 행. `rank`·`total_asset_krw`는 `RankingService.board()`의 정렬 결과(R-02 동점 규칙 적용 후), `check_rate`는 R-04 집계(소수, 0건 `null`), `captured_at`은 잡 시작 시각 하나.

### 3-3. `orders` T+1 채점 (R-05)

| 컬럼 | 값 |
| --- | --- |
| `scored_at` | `now()` |
| `score_close_local` | `daily_price.close_local` — 체결일(종목 시장 현지 날짜) **다음** 거래일(`market_calendar`, 그 시장) |
| `score_return` | 매수 `(close − price_local) ÷ price_local` · 매도 `(price_local − close) ÷ price_local` — 소수, `NUMERIC(10,6)` HALF_UP |

`WHERE scored_at IS NULL` — 재실행·두 인스턴스 동시 실행에 멱등. T+1 종가 행이 없으면 UPDATE하지 않는다(다음 폴링).

### 3-4. `rival` (R-07)

| 사건 | 처리 |
| --- | --- |
| 등록 | `me` 행 잠금 → `me == target` 409 `RIVAL_SELF` → 대상 없음 404 → 이미 있음 **201 멱등** → `count >= 20` 409 `RIVAL_LIMIT` → INSERT |
| 해제 | `deleteById(RivalId(me, target))` 204 · 없으면 404 |
| 대상 탈퇴 | DB CASCADE + 001 `WithdrawalService.deleteByRivalUserId` — 004 코드 없음 |

## 4. 파생 값 (저장 안 함 — 서버 계산)

| 값 | 식 | 계산 위치 | 쓰는 곳 |
| --- | --- | --- | --- |
| 순위 `rank` | `totalAssetKrw DESC, checkRate DESC NULLS LAST, nickname ASC` 정렬 후 1부터 | `RankingService` | 랭킹·포트폴리오·스냅샷 |
| 라이벌 순위 | 같은 목록을 `나 + 라이벌`로 필터 후 1부터 | 〃 | 라이벌 탭 |
| `items` | 커서가 가리키는 자리부터 `limit`행. `rank`는 전체 순위 그대로 | 〃 | 랭킹 |
| `nextCursor` | 마지막 행의 정렬 키(`자산`·`확인율`·`닉네임`·`userId`)를 base64url로. 더 없으면 `null` | `ranking.RankingCursor` | 랭킹 |
| 수익률 `returnPct` | `(totalAssetKrw − SEED_KRW) ÷ SEED_KRW × 100` | 〃 | 랭킹 행·포트폴리오·성적표(누적 수익률과 같은 값) |
| 확인율 `checkRatePct` | `Σ saw_* ÷ (주문 수 × 4) × 100`, 0건 `null` | `scoring.CheckRate` ← `OrderRepository` 집계 | 랭킹·포트폴리오·성적표·스냅샷(소수) |
| T+1 성과율 `t1.returnPct` | `score_return × 100`; `scored_at IS NULL` → `status: pending` | `scoring.MyOrdersService` | 성적표 목록 |
| MDD `mddPct` | 스냅샷을 KST 날짜별 마지막 값으로 접은 시계열에서 `max((peak − v) ÷ peak) × 100`. 표본 1일 → 0 | `scoring.Scorecard` | 성적표 |
| 기여도 `contributions[].pctPoints` | `(Σ매도 amount_krw − Σ매수 amount_krw + 현재 valueKrw) ÷ SEED_KRW × 100` | 〃 | 성적표 |
| 포트폴리오 `holdings[]` | `valuate().positions` → `{company, weightPct, returnPct=pnlPct, valueKrw}` **만** | `PortfolioService` | 포트폴리오 |
| `cashRatioPct` | `valuate().cashRatioPct` | 001 | 포트폴리오 |
| 컷인 ③⑤⑥⑦ | R-10 순서로 첫 충족 `CutInRule.imageKey()` 또는 `null` | `PortfolioService` | 내 포트폴리오 |
| `updatedAt` | `ranking:updated_at` → 없으면 `max(captured_at)` | `RankingService` | 랭킹 헤더 |
| `fx` | `fxGate.getUsdKrwRate()` — 실패 시 `null`(계약 정합 요청 ②) | 〃 | **조회 시점 게이트 값**(점수를 만든 환율과 같다고 보장하지 않는다). 화면 표시는 `FxRateLabel`이 `useFx()`로 따로 읽는다(R-13) |
| `me` | 정렬 목록에서 viewer 행. 없으면 `refresh(viewer)` 1회 후 재조회 | 〃 | 랭킹. 자가 복구까지 실패한 때만 `null`(R-01) |

**총 평가자산은 004가 계산하지 않는다.** `AssetValuationService.valuate()` 하나(헌법 III·NF-01). 환율은 그 함수 안에서 `FxGate` 1회.

## 5. seed 픽스처 (`seed/R__006_users.sql`, 001)

| 사용자 | 지갑 | 포지션 | 주문 | 확인율 | 라이벌 | 스냅샷(목) |
| --- | --- | --- | --- | --- | --- | --- |
| `penguin1` (`mock-sub-1`) | ₩4,500,000 | NVDA 3 @ $180.50 fx 1380 · 삼성전자 20 @ ₩71,000 | 3건 — saw 합 3·2·3 | **8/12 = 66.67%** | — | rank 1, 10,250,000, 0.75 |
| `penguin2` (`mock-sub-2`) | ₩10,000,000 | 없음 | 0건 | `—` | → penguin3 | rank 3, 10,000,000, NULL |
| `penguin3` (`mock-sub-3`) | ₩8,200,000 | 현대차 10 @ ₩195,000 | 0건 | `—` | — | rank 2, 10,150,000, NULL |

- `penguin2`·`penguin3`는 확인율 `null`이고 시세 목에 따라 총 평가자산이 갈린다 — 동점 규칙 테스트는 별도 픽스처(시세 목 조정)로.
- 스냅샷 목 3행은 **복원 테스트의 기대값**이다(`FLUSHDB` 후 순위 1·2·3 = penguin1·3·2, 총자산 그대로). 다음 `refreshAll`에서 실제 값으로 바뀐다.
- 새 seed 파일은 만들지 않는다. 동점·라이벌 20명 케이스는 테스트 안에서 INSERT.
