# 012 Redis 성능 개선 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 008 FR-021이 정한 성능 목표 중 아직 측정된 적이 없는 두 항목(랭킹 조회 p95 100ms, 종목 조회 p95 200ms)을 측정하고, 목표를 못 지키는 원인 두 가지를 Redis로 고친다.

**Architecture:** 원인은 둘이다. ① 시세 조회가 종목 수만큼 Redis 왕복을 낸다(N+1, 호출부 4곳) — `MGET` 한 번으로 접는다. ② 랭킹 조회가 요청마다 `orders` 전량을 `Wallet`과 조인해 `GROUP BY` 한다 — 확인율 집계를 Redis에 캐시한다. 두 변경 모두 **응답 계약을 바꾸지 않는다.**

**Tech Stack:** Spring Boot 3 / Spring Data Redis(StringRedisTemplate) / Testcontainers(postgres 16.15 + redis 7.4.11) / k6(docker image) / 기존 Micrometer + Prometheus + Grafana

**Spec:** 이 문서의 「배경」 절. 상위 근거는 `specs/008-platform/spec.md` FR-021 · SC-005.

**Jira:** S15P21E103-290

**Base:** `origin/dev` (2026-09-21 기준 `1748391`). **`main` 기준으로 세웠던 초안은 폐기했다** — dev가 491커밋 앞서 있었고 `009-past-replay`·`010-landing`·`011-realtime-transport`가 측정 대상 코드를 바꿔 놓았다.

---

## 배경

`specs/008-platform/spec.md`에 성능 목표가 이미 있다.

- **FR-021**: 토픽·종목 조회 p95 **200ms**, 랭킹 조회 p95 **100ms**
- **SC-005 시나리오 4**: 랭킹 조회 **초당 200건**에서 p95 100ms 이내

그런데 같은 문서 235행이 이렇게 적어 두었다.

> FR-021의 "조회 p95 200ms·검색 p95 300ms"는 001·006의 백엔드/DB 쿼리 코드가 있어야 측정 가능하다 — 008은 그 코드를 만들지 않으므로 (…) 나머지 두 항목은 001·006 완료 후 US5에서 함께 측정한다.

001·006은 완료됐고, **그 측정은 아직 아무도 하지 않았다.** 이 작업이 그 미결 항목을 닫는다.

계측 설비는 이미 서 있다 — `application.yml`이 `http.server.requests` 히스토그램과 100ms/200ms/300ms SLO 버킷을 내보내고, `full` 프로파일에 Prometheus·Grafana가 있다. 없는 것은 **부하를 넣는 쪽**과 **부하를 받을 만한 데이터**다.

### 원인 ① — 시세 조회 N+1 (호출부 4곳)

`QuoteService.getQuote()`는 호출당 Redis `GET` 한 번이다. 부르는 쪽이 전부 루프다.

| 호출부 | 왕복 | 비고 |
|---|---|---|
| `ScreenerService.java:203` | 목록 종목 수(최대 48) | |
| `AssetValuationService.java:100` | 보유 포지션 수 | 랭킹 갱신·체결·지갑이 전부 이 함수를 지난다 |
| `PortfolioService.java:324` | 그 시장 24종목 | `marketAveragePct` |
| `PortfolioService.java:298` | 최근 매도 건수 | **`getQuote(long companyId)` 오버로드라 `companyRepository.findById()`까지 매 건** — Redis뿐 아니라 DB에도 N+1이다 |

### 원인 ② — 랭킹 조회의 `orders` 전량 집계

`RankingService.rankedAll()`이 요청마다 `orderRepository.sawAggregateAll()`을 부른다. dev의 그 쿼리는 이렇다.

```sql
select o.user_id, count(o), sum(...)
  from orders o join wallet w on w.id = o.wallet_id
 where w.kind = 'live'
 group by o.user_id
```

`orders`에 걸린 인덱스는 `(user_id, executed_at DESC)` 셋뿐이라 **전량 스캔 + 조인**이다. 그리고 dev에서 이 경로를 타는 빈도가 세 번 늘었다.

1. **`009 FR-024`가 `join Wallet ... where w.kind='live'`를 추가**했다(플레이 지갑 격리). 조인이 붙었다.
2. **랭킹이 무한 스크롤이 됐다.** `frontend/src/lib/ranking.ts`가 `useInfiniteQuery` + `refetchInterval: 30_000`이다. `RankingService.board()` 주석이 직접 적어 두었다 — *"페이지를 넘길 때마다 그 한 벌이 다시 돈다"*, *"대가는 페이지마다 같은 조회가 한 번씩 더 도는 것"*.
3. **비로그인도 본다.** `SecurityConfig`의 `PERMIT_ALL_GET`에 `/api/ranking`이 들어갔다(AU-06). 부하가 로그인 사용자 수보다 커진다.

즉 비용이 `요청마다`에서 **`페이지마다 × 방문자 전체`**로 늘었고, 그 비용은 사용자 수가 아니라 **누적 주문 건수**에 비례한다.

### 011-realtime-transport와의 관계 — 이 계획을 무효화하지 않는다

011이 WebSocket 시세 전파를 새로 깔았다(`quote/stream/` 17개 파일). 겹치지 않는 이유가 셋이다.

- **기본 꺼져 있다.** `application.yml:87` `penguin.quotes.stream.enabled: ${PENGUIN_QUOTES_STREAM_ENABLED:false}`이고 `docker-compose.yml`에 그 환경변수가 없다. 지금 도는 것은 폴링 경로다.
- **Redis를 거치지 않는다.** `QuoteTickConsumer`가 Kafka에서 읽어 메모리 전파 계층(`QuoteConflator`)으로 넣고 소켓으로 내보낸다. REST 경로(스크리너·지갑·포트폴리오)의 Redis `GET` 부하는 그대로다.
- **011 스펙이 범위를 명시했다** — *"랭킹·환율·개폐는 현행 폴링 유지"*. Phase 2는 011과 무관하다.

오히려 011의 문제의식이 이 계획과 같은 방향이다 — *"전파와 재계산이 한 경로에 묶여 있다"*. 011이 전파를 갈랐고, 이 계획은 **재계산 쪽의 조회 비용**을 줄인다.

### 고치지 않는 것

- **`RankingBoard.all()`의 ZSET 전량 읽기** — 동점 규칙(FR-001: 확인율 → 닉네임) 때문에 의도적으로 전량이다. `ZREVRANK`로 바꾸면 동점 순서가 멤버 문자열 순이 되어 계약을 어긴다.
- **응답 계약** — `openapi.yaml`과 `contract/*Test`가 고정한 형태는 그대로다.

---

## Global Constraints

- **헌법 VI (`ConstitutionArchTest.lowLevelDataAccessOnlyInAllowedPlaces`)** — `StringRedisTemplate` 직접 사용은 `fx` · `quote` · `ranking` 패키지와 `SeedRunner`에만 허용. 새 Redis 키의 소유자 클래스는 이 셋 중 하나에 있어야 빌드가 통과한다.
- **헌법 VI — Redis 키마다 소유자가 하나다.** `fx:*`는 fx, `price:*`는 quote, `ranking:*`은 ranking.
- **NF-01** — 총 평가자산은 `AssetValuationService.valuate()` 하나에서만 나온다.
- **테스트에서 시간을 재지 않는다** — `OrderThroughputIT` 주석의 확립된 규칙이다. *"N초 안에를 단언하면 CI 머신 사정에 따라 초록·빨강이 흔들리고, 정작 회귀는 못 잡는다. 대신 구조를 고정한다."* CI 단언은 전부 **Redis 왕복 횟수**이고, 시간은 CI 밖 k6에서만 잰다.
- **⚠️ 데이터를 지우는 작업은 사람의 확인을 받는다**(AGENTS.md 「데이터를 지우거나 고칩니다」). `DELETE`는 `WHERE`가 있어도 확인 대상이다. **이 계획은 벤치 데이터를 `INSERT`만으로 쌓고 지우지 않는다** — 부하 곡선을 "지우고 다시 넣기"가 아니라 "계속 더하기"로 만든 이유가 이것이다. 마지막 정리(Task 3-3)만 확인을 받는다.
- **`seed/R__*.sql`을 수정하지 않는다** — repeatable 마이그레이션이고 여섯 파일 모두 `TRUNCATE`로 시작한다. 내용이 바뀌면 체크섬이 달라져 다시 돌고, 그게 2026-09-08 pm 데이터 사고(S15P21E103-172)의 경로였다. 벤치 데이터는 `bench/`에 따로 둔다.
- **백엔드 작업 디렉터리는 ASCII 경로여야 한다** — 한글 경로에서 `gradle test`가 깨진다. 현재 워크트리는 조건을 만족한다.
- **커밋 본문은 `.gitlab/merge_request_templates/Default.md`의 칸 다섯 개를 모두 채운다.** 한국어 문서는 `fluent-korean` 스타일을 따른다.

---

## File Structure

| 파일 | 책임 |
|---|---|
| `bench/01_bench_users.sql` (신규) | 벤치 사용자 500명 + live 지갑 + 포지션 |
| `bench/02_bench_orders.sql` (신규) | 주문 — 인자로 받은 구간만 **추가**한다(지우지 않는다) |
| `bench/ranking.js` (신규) | k6 — 랭킹 200 RPS, 무한 스크롤 페이지까지 |
| `bench/screener.js` (신규) | k6 — 종목 조회 |
| `bench/README.md` (신규) | 실행 순서와 측정값 기록표 |
| `backend/…/quote/QuoteService.java` (수정) | `getQuotes()` 추가 — `MGET` 1회 |
| `backend/…/company/ScreenerService.java` (수정) | 루프 앞 일괄 조회로 전환 |
| `backend/…/wallet/AssetValuationService.java` (수정) | 동일 |
| `backend/…/ranking/PortfolioService.java` (수정) | `marketAveragePct`·`bestSoldSurgePct` 둘 다 |
| `backend/…/ranking/CheckRateBoard.java` (신규) | `saw:agg` 키의 단일 소유자 |
| `backend/…/ranking/RankingService.java` (수정) | SQL 집계 → `CheckRateBoard` 경유 |
| `backend/src/test/…/quote/QuoteBatchIT.java` (신규) | Redis 왕복 횟수 단언 |
| `backend/src/test/…/company/ScreenerQuoteBatchIT.java` (신규) | 동일 |
| `backend/src/test/…/ranking/CheckRateBoardIT.java` (신규) | 캐시·폴백·정합성 단언 |

**v1 대비 삭제**: `BenchSessionMint` — dev에서 `/api/ranking`이 `permitAll`이라 k6에 세션이 필요 없다.

---

# Phase 0 — 측정 기반

> 운영 코드를 한 줄도 바꾸지 않는다. **이 Phase의 산출물은 "개선 전 숫자"다.**

### Task 0-1: 벤치 데이터 시드

**Files:**
- Create: `bench/01_bench_users.sql`
- Create: `bench/02_bench_orders.sql`

**Interfaces:**
- Produces: `bench%` 닉네임 사용자 500명, 각 live 지갑에 KR 포지션 3개, 주문은 **호출할 때마다 누적 추가**. 이후 모든 k6 시나리오가 이 데이터를 전제한다.

`seed/R__006_users.sql`은 사용자 3명·주문 3건이라 전량 집계가 0ms다. **문제가 재현되지 않는다.**

- [ ] **Step 1: 사용자·지갑·포지션 시드 작성**

```sql
-- bench/01_bench_users.sql
-- 벤치 전용. seed/R__*.sql과 달리 TRUNCATE·DELETE를 쓰지 않는다 — 기존 seed 위에 덧붙인다.
-- 재실행해도 안전하다(NOT EXISTS로 막는다).

INSERT INTO users (google_sub, nickname)
SELECT 'bench-sub-' || i, 'bench' || i
  FROM generate_series(1, 500) AS i
 WHERE NOT EXISTS (SELECT 1 FROM users WHERE nickname = 'bench' || i);

INSERT INTO wallet (user_id, kind, run_id, cash_krw)
SELECT u.id, 'live', NULL, 10000000
  FROM users u
 WHERE u.nickname LIKE 'bench%'
   AND NOT EXISTS (SELECT 1 FROM wallet w WHERE w.user_id = u.id AND w.kind = 'live');

-- 지갑마다 KR 종목 3개. 지갑 id로 종목을 갈라 전원이 같은 종목을 들지 않게 한다 —
-- 전부 같으면 시세 MGET이 1건으로 접혀 N+1이 측정에서 사라진다.
INSERT INTO position (wallet_id, company_id, qty, avg_price_local, avg_fx_rate)
SELECT w.id, c.id, 10, 50000.0000, 1.0000
  FROM wallet w
  JOIN users u ON u.id = w.user_id AND u.nickname LIKE 'bench%'
 CROSS JOIN LATERAL (
       SELECT id FROM company
        WHERE currency = 'KRW'
        ORDER BY ((w.id * 7 + id) % 24)
        LIMIT 3
 ) c
 WHERE w.kind = 'live'
   AND NOT EXISTS (
       SELECT 1 FROM position p WHERE p.wallet_id = w.id AND p.company_id = c.id);
```

- [ ] **Step 2: 주문 시드 작성 — 누적 추가 방식**

```sql
-- bench/02_bench_orders.sql
-- 사용자당 :per_user 건을 **추가**한다. 지우지 않는다(AGENTS.md 데이터 규칙).
-- 부하 곡선은 "지우고 다시 넣기"가 아니라 이 파일을 여러 번 불러 "쌓아 올리기"로 만든다.
--   psql -v per_user=20  → +1만 건
--   psql -v per_user=80  → 누적 5만 건
-- executed_at을 분 단위로 흩어 idx_order_user가 의미를 갖게 한다.

INSERT INTO orders (client_order_id, user_id, wallet_id, company_id, side, qty,
                    price_local, fx_rate, amount_krw, fee_krw, tax_krw, executed_at,
                    saw_news, saw_chart, saw_volume, saw_fin)
SELECT gen_random_uuid(), u.id, w.id, p.company_id, 'buy', 1,
       50000.0000, 1.0000, 50000, 75, 0,
       now() - ((n * 13) || ' minute')::interval,
       n % 2 = 0, n % 3 = 0, n % 5 = 0, n % 7 = 0
  FROM users u
  JOIN wallet w ON w.user_id = u.id AND w.kind = 'live'
  JOIN LATERAL (SELECT company_id FROM position WHERE wallet_id = w.id LIMIT 1) p ON true
 CROSS JOIN generate_series(1, :per_user) AS n
 WHERE u.nickname LIKE 'bench%';
```

- [ ] **Step 3: 적재하고 행 수를 확인**

```bash
docker compose --profile core up -d postgres redis
PSQL="docker compose exec -T postgres psql -U penguinmilk -d penguinmilk"
$PSQL < bench/01_bench_users.sql
$PSQL -v per_user=20 -f - < bench/02_bench_orders.sql
$PSQL -c "select count(*) from orders;
          select count(*) from users where nickname like 'bench%';"
```

Expected: `orders` 10003행(seed 3 + 벤치 1만), `users` 503행.

- [ ] **Step 4: 집계 쿼리가 실제로 느린지 확인**

dev의 실제 쿼리(조인 포함)를 그대로 잰다.

```bash
$PSQL -c "
EXPLAIN (ANALYZE, BUFFERS)
select o.user_id, count(*), sum((o.saw_news)::int + (o.saw_chart)::int
     + (o.saw_volume)::int + (o.saw_fin)::int)
  from orders o join wallet w on w.id = o.wallet_id
 where w.kind = 'live'
 group by o.user_id;"
```

Expected: `Seq Scan on orders` + `Hash Join` + `HashAggregate`. **이 출력을 `bench/README.md`에 그대로 붙인다** — "왜 느린가"의 근거다.

- [ ] **Step 5: 커밋**

```bash
git add bench/01_bench_users.sql bench/02_bench_orders.sql
git commit -m "test(012): 벤치 데이터 시드를 추가한다 — 사용자 500명, 주문은 누적 적재"
```

---

### Task 0-2: k6 시나리오

**Files:**
- Create: `bench/ranking.js`
- Create: `bench/screener.js`
- Create: `bench/README.md`

**Interfaces:**
- Consumes: Task 0-1의 벤치 데이터
- Produces: `bench/results/<날짜>-<단계>.json`

**세션이 필요 없다.** dev의 `SecurityConfig.PERMIT_ALL_GET`에 `/api/ranking`이 있다(AU-06 — *"순위표는 누구나 본다"*). `/api/companies/**`도 원래 공개다. 그래서 v1의 세션 발급 도구가 통째로 빠졌다.

- [ ] **Step 1: 랭킹 시나리오 작성**

```javascript
// bench/ranking.js
// 008 SC-005 시나리오 4 — 랭킹 조회 초당 200건에서 p95 100ms(FR-021).
// 무한 스크롤을 흉내 낸다: 첫 페이지만 치면 실제 부하의 일부만 재현된다.
// RankingService.board()가 "페이지를 넘길 때마다 그 한 벌이 다시 돈다"고 적어 두었으므로
// 페이지를 넘기는 것 자체가 측정 대상이다.
import http from 'k6/http';
import { check } from 'k6';

export const options = {
  scenarios: {
    ranking: {
      executor: 'constant-arrival-rate',
      rate: 200,
      timeUnit: '1s',
      duration: '60s',
      preAllocatedVUs: 50,
      maxVUs: 300,
    },
  },
  // 임계를 넘겨도 계속 돈다 — 개선 전 숫자를 끝까지 받아야 비교가 된다.
  thresholds: {
    http_req_duration: [{ threshold: 'p(95)<100', abortOnFail: false }],
    http_req_failed: [{ threshold: 'rate<0.01', abortOnFail: false }],
  },
};

const BASE = __ENV.BASE || 'http://localhost:8080';
// RankingOrder.DEFAULT_LIMIT = 30. 500명이면 약 17페이지다.
const LIMIT = 30;

export default function () {
  const first = http.get(`${BASE}/api/ranking?limit=${LIMIT}`);
  check(first, { 'first page 200': (r) => r.status === 200 });
  if (first.status !== 200) return;

  // 세 번에 한 번은 다음 페이지까지 넘긴다 — 사람이 스크롤하는 모양에 가깝다.
  const cursor = first.json('nextCursor');
  if (cursor && Math.random() < 0.34) {
    const next = http.get(`${BASE}/api/ranking?limit=${LIMIT}&cursor=${encodeURIComponent(cursor)}`);
    check(next, { 'next page 200': (r) => r.status === 200 });
  }
}
```

- [ ] **Step 2: 스크리너 시나리오 작성**

```javascript
// bench/screener.js
// 008 FR-021 — 종목 조회 p95 200ms. permitAll이라 세션이 필요 없다.
import http from 'k6/http';
import { check } from 'k6';

export const options = {
  scenarios: {
    screener: {
      executor: 'constant-arrival-rate',
      rate: 100,
      timeUnit: '1s',
      duration: '60s',
      preAllocatedVUs: 30,
      maxVUs: 200,
    },
  },
  thresholds: {
    http_req_duration: [{ threshold: 'p(95)<200', abortOnFail: false }],
  },
};

const BASE = __ENV.BASE || 'http://localhost:8080';
// 업종을 돌려 가며 때린다 — 한 업종만 치면 JPA 1차 캐시·PG 버퍼가 과하게 유리해진다.
const INDUSTRIES = ['semiconductor', 'auto', 'oil', 'finance', 'telecom', 'renewable'];

export default function () {
  const industry = INDUSTRIES[Math.floor(Math.random() * INDUSTRIES.length)];
  const res = http.get(`${BASE}/api/companies?industry=${industry}&market=KR`);
  check(res, { 'status 200': (r) => r.status === 200 });
}
```

- [ ] **Step 3: 실행 절차와 기록표 작성**

`bench/README.md`:

````markdown
# 012 성능 측정

## 준비
```bash
docker compose --profile core up -d
PSQL="docker compose exec -T postgres psql -U penguinmilk -d penguinmilk"
$PSQL < bench/01_bench_users.sql
$PSQL -v per_user=20 -f - < bench/02_bench_orders.sql     # 누적 1만 건
```

## 실행
```bash
mkdir -p bench/results
K6="docker run --rm -i --network host -v $PWD/bench:/b grafana/k6 run"
$K6 -e BASE=http://localhost:8080 \
    --summary-export=/b/results/$(date +%F)-ranking-before.json /b/ranking.js
$K6 -e BASE=http://localhost:8080 \
    --summary-export=/b/results/$(date +%F)-screener-before.json /b/screener.js
```

## 부하 곡선 — 주문을 **쌓아 가며** 랭킹만 다시 잰다

지우지 않는다(AGENTS.md 데이터 규칙). 누적 상한까지 더해 가며 같은 시나리오를 돌린다.

```bash
$PSQL -v per_user=80  -f - < bench/02_bench_orders.sql    # 누적 5만
$PSQL -v per_user=100 -f - < bench/02_bench_orders.sql    # 누적 10만
$PSQL -v per_user=800 -f - < bench/02_bench_orders.sql    # 누적 50만
```

## 기록표

| 단계 | 경로 | p50 | p95 | p99 | RPS 달성 | 오류율 |
|---|---|---|---|---|---|---|
| before | /api/ranking | | | | | |
| Phase 1 후 | /api/ranking | | | | | |
| Phase 2 후 | /api/ranking | | | | | |
| before | /api/companies | | | | | |
| Phase 1 후 | /api/companies | | | | | |

## orders 행 수별 랭킹 p95 (Phase 2의 핵심 그래프)

| 누적 orders | before p95 | after p95 |
|---|---|---|
| 1만 | | |
| 5만 | | |
| 10만 | | |
| 50만 | | |
````

- [ ] **Step 4: 커밋**

```bash
git add bench/
git commit -m "test(012): k6 부하 시나리오와 측정 절차를 추가한다"
```

---

### Task 0-3: 베이스라인 측정

- [ ] **Step 1: 두 시나리오를 돌리고 `before` 행을 채운다**
- [ ] **Step 2: 주문을 쌓아 가며 랭킹만 4회 측정해 곡선 표를 채운다**
- [ ] **Step 3: 커밋**

```bash
git add bench/README.md bench/results/
git commit -m "docs(012): 개선 전 베이스라인 측정값을 기록한다"
```

> **게이트.** 누적 50만 건에서도 랭킹 p95가 100ms 이내라면 Phase 2는 근거를 잃는다. 그때는 Phase 1만 가져가고 Phase 2를 접는다. **측정이 계획을 이긴다.**

---

# Phase 1 — 시세 조회를 MGET 한 번으로

### Task 1-1: `QuoteService.getQuotes()`

**Files:**
- Modify: `backend/src/main/java/com/penguinmilk/backend/quote/QuoteService.java`
- Test: `backend/src/test/java/com/penguinmilk/backend/quote/QuoteBatchIT.java` (신규)

**Interfaces:**
- Produces: `Map<Long, Quote> getQuotes(List<Company> companies)` — 키는 `company.getId()`. **시세가 없는 종목은 맵에 없다**(예외를 던지지 않는다). 단건 `getQuote()`는 동작 그대로 둔다.

- [ ] **Step 1: 실패하는 테스트를 쓴다**

```java
package com.penguinmilk.backend.quote;

import static org.assertj.core.api.Assertions.assertThat;

import com.penguinmilk.backend.company.Company;
import com.penguinmilk.backend.company.CompanyRepository;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import java.util.List;
import java.util.Map;
import java.util.Properties;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.data.redis.core.RedisCallback;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.test.context.ActiveProfiles;

/**
 * 012 Task 1-1 — 시세 일괄 조회가 Redis 왕복을 하나로 접는지.
 *
 * <p><b>시간을 재지 않는다</b>(OrderThroughputIT와 같은 이유). 대신 Redis 서버가 세는 명령
 * 호출 수를 본다 — 결정적이고, 누가 루프로 되돌리는 회귀를 정확히 잡는다.
 */
@SpringBootTest
@ActiveProfiles("seed")
class QuoteBatchIT extends PostgresRedisContainers {

    @Autowired
    private QuoteService quoteService;

    @Autowired
    private CompanyRepository companyRepository;

    @Autowired
    private StringRedisTemplate redis;

    @Test
    void getQuotes_readsAllPricesInOneRoundTrip() {
        List<Company> companies =
                companyRepository.findByIndustryAndMarketOrderByCode("semiconductor", "KR");
        assertThat(companies).hasSize(4);

        resetStats();
        Map<Long, QuoteService.Quote> quotes = quoteService.getQuotes(companies);

        assertThat(quotes).hasSize(4);
        assertThat(callsOf("get")).isZero();
        assertThat(callsOf("mget")).isEqualTo(1);
    }

    @Test
    void getQuotes_omitsCompaniesWithoutPrice() {
        List<Company> companies =
                companyRepository.findByIndustryAndMarketOrderByCode("semiconductor", "KR");
        Company missing = companies.get(0);
        redis.delete(QuoteService.priceKey(missing.getMarket(), missing.getCode()));

        Map<Long, QuoteService.Quote> quotes = quoteService.getQuotes(companies);

        assertThat(quotes).doesNotContainKey(missing.getId());
        assertThat(quotes).hasSize(3);
    }

    @Test
    void getQuotes_matchesSingleFetchValues() {
        List<Company> companies =
                companyRepository.findByIndustryAndMarketOrderByCode("semiconductor", "KR");
        Map<Long, QuoteService.Quote> batch = quoteService.getQuotes(companies);

        for (Company company : companies) {
            assertThat(batch.get(company.getId()))
                    .as("일괄과 단건이 같은 값을 줘야 화면이 갈리지 않는다")
                    .isEqualTo(quoteService.getQuote(company));
        }
    }

    @Test
    void getQuotes_emptyInputDoesNotTouchRedis() {
        resetStats();
        assertThat(quoteService.getQuotes(List.of())).isEmpty();
        assertThat(callsOf("mget")).isZero();
    }

    private void resetStats() {
        redis.execute((RedisCallback<Object>) conn -> {
            conn.serverCommands().resetConfigStats();
            return null;
        });
    }

    /** `cmdstat_get:calls=48,usec=…` 에서 calls만 꺼낸다. 호출이 없으면 줄 자체가 없다. */
    private long callsOf(String command) {
        Properties info = redis.execute(
                (RedisCallback<Properties>) conn -> conn.serverCommands().info("commandstats"));
        String raw = info == null ? null : info.getProperty("cmdstat_" + command);
        if (raw == null) {
            return 0L;
        }
        for (String part : raw.split(",")) {
            if (part.startsWith("calls=")) {
                return Long.parseLong(part.substring("calls=".length()));
            }
        }
        return 0L;
    }
}
```

- [ ] **Step 2: 실패를 확인한다**

```bash
cd backend && ./gradlew test --tests 'QuoteBatchIT'
```

Expected: FAIL — `cannot find symbol: method getQuotes(List<Company>)`

- [ ] **Step 3: 최소 구현을 쓴다**

파싱을 `toQuote`로 뽑아 **단건·일괄이 같은 코드**를 쓰게 한다. 값 형식이 두 군데 적히면 언젠가 갈린다. `QuoteMath`는 dev가 이미 쓰고 있으니 그대로 둔다.

```java
    /**
     * 여러 종목의 현재가를 <b>MGET 한 번</b>으로 읽는다 (012 Task 1-1).
     *
     * <p><b>왜 복수형을 따로 두는가.</b> {@link #getQuote(Company)}를 루프로 부르면 종목 수만큼
     * Redis 왕복이 난다 — 스크리너는 48종목까지 가고, 왕복 0.3ms여도 14ms가 순수 대기다.
     * 값은 같고 왕복만 줄이므로 응답 계약은 바뀌지 않는다.
     *
     * <p><b>결측은 예외가 아니라 부재다.</b> 단건 경로는 키가 없으면 503을 던지지만(종목 하나를
     * 보여 달라는 요청이라 답이 없으면 실패가 맞다), 목록 경로에서 한 종목의 키가 없다고 목록
     * 전체를 죽이면 안 된다(002 FR-028·029). 호출부가 이미 "못 읽은 종목은 건너뛴다"로 동작한다.
     *
     * @return companyId → Quote. 시세를 못 읽은 종목은 <b>키가 없다</b>
     */
    public Map<Long, Quote> getQuotes(List<Company> companies) {
        if (companies.isEmpty()) {
            return Map.of();
        }
        List<String> keys = companies.stream()
                .map(c -> priceKey(c.getMarket(), c.getCode()))
                .toList();
        List<String> values = redis.opsForValue().multiGet(keys);
        if (values == null) {
            return Map.of();
        }
        Map<Long, Quote> out = new LinkedHashMap<>();
        for (int i = 0; i < companies.size(); i++) {
            String raw = values.get(i);
            if (raw != null) {
                out.put(companies.get(i).getId(), toQuote(companies.get(i), raw));
            }
        }
        return out;
    }

    public Quote getQuote(Company company) {
        String raw = redis.opsForValue().get(priceKey(company.getMarket(), company.getCode()));
        if (raw == null) {
            throw new CustomError(ErrorCode.QUOTE_UNAVAILABLE);
        }
        return toQuote(company, raw);
    }

    /** 값 형식 "price|prevClose|asOfEpochSeconds" — 단건·일괄이 같은 파서를 쓴다. */
    private static Quote toQuote(Company company, String raw) {
        String[] parts = raw.split("\\|");
        BigDecimal price = new BigDecimal(parts[0]);
        BigDecimal prevClose = new BigDecimal(parts[1]);
        OffsetDateTime asOf = Instant.ofEpochSecond(Long.parseLong(parts[2])).atOffset(ZoneOffset.UTC);
        // 011 시세 통로가 같은 두 값을 내보낸다. 산식을 여기 두면 두 벌이 되므로 QuoteMath 하나를 쓴다.
        BigDecimal changePct = QuoteMath.changePct(price, prevClose);
        int delayedMinutes = QuoteMath.delayedMinutes(company.getMarket());
        return new Quote(company.getId(), price, company.getCurrency(), asOf,
                delayedMinutes, changePct, prevClose);
    }
```

import에 `java.util.LinkedHashMap`, `java.util.List`, `java.util.Map`을 추가한다.

- [ ] **Step 4: 통과를 확인한다**

```bash
cd backend && ./gradlew test --tests 'QuoteBatchIT'
```

Expected: PASS 4건

- [ ] **Step 5: 커밋**

```bash
git add backend/src/main/java/com/penguinmilk/backend/quote/QuoteService.java \
        backend/src/test/java/com/penguinmilk/backend/quote/QuoteBatchIT.java
git commit -m "feat(012): 시세를 MGET 한 번으로 읽는 일괄 조회를 추가한다"
```

---

### Task 1-2: 스크리너 전환

**Files:**
- Modify: `backend/src/main/java/com/penguinmilk/backend/company/ScreenerService.java:203`
- Test: `backend/src/test/java/com/penguinmilk/backend/company/ScreenerQuoteBatchIT.java` (신규)

**Interfaces:**
- Consumes: `QuoteService.getQuotes(List<Company>)` (Task 1-1)

- [ ] **Step 1: 실패하는 테스트를 쓴다**

```java
package com.penguinmilk.backend.company;

import static org.assertj.core.api.Assertions.assertThat;

import com.penguinmilk.backend.support.PostgresRedisContainers;
import java.util.Properties;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.data.redis.core.RedisCallback;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.test.context.ActiveProfiles;

/** 012 Task 1-2 — 스크리너 한 번에 시세 왕복이 하나인지. */
@SpringBootTest
@ActiveProfiles("seed")
class ScreenerQuoteBatchIT extends PostgresRedisContainers {

    @Autowired
    private ScreenerService screenerService;

    @Autowired
    private StringRedisTemplate redis;

    @Test
    void screen_readsQuotesInOneRoundTrip() {
        redis.execute((RedisCallback<Object>) conn -> {
            conn.serverCommands().resetConfigStats();
            return null;
        });

        ScreenerService.Screener result = screenerService.screen("semiconductor", "KR", "change");

        assertThat(result.count()).isEqualTo(4);
        assertThat(calls("get")).isZero();
        assertThat(calls("mget")).isEqualTo(1);
    }

    private long calls(String command) {
        Properties info = redis.execute(
                (RedisCallback<Properties>) conn -> conn.serverCommands().info("commandstats"));
        String raw = info == null ? null : info.getProperty("cmdstat_" + command);
        if (raw == null) {
            return 0L;
        }
        for (String part : raw.split(",")) {
            if (part.startsWith("calls=")) {
                return Long.parseLong(part.substring("calls=".length()));
            }
        }
        return 0L;
    }
}
```

- [ ] **Step 2: 실패를 확인한다**

```bash
cd backend && ./gradlew test --tests 'ScreenerQuoteBatchIT'
```

Expected: FAIL — `expected: 0 but was: 4`

- [ ] **Step 3: `screen()`에서 일괄 조회하고 `toCard`로 넘긴다**

`screen()`의 `volumeRatios`·`newsCounts` 옆에 한 줄을 더한다.

```java
        Map<Long, BigDecimal> volumeRatios = volumeRatios(ids);
        Map<Long, Integer> newsCounts = newsCounts(ids);
        // 시세도 SQL 넷과 같이 일괄로 읽는다 — 예전에는 toCard가 종목마다 GET을 냈다(012).
        Map<Long, QuoteService.Quote> quotes = quoteService.getQuotes(companies);
```

`toCard` 호출에 `quotes`를 넘기고 시그니처와 앞부분을 바꾼다.

```java
    private CompanyCard toCard(Company company, BigDecimal usdKrw, ScreenerSort sortKey,
            Map<Long, QuoteService.Quote> quotes,
            Map<Long, BigDecimal> volumeRatios, Map<Long, Integer> newsCounts,
            Map<Long, ScreenerStatsRepository.SnapshotRow> snapshots,
            Map<String, IndustryMetricAverage.Stat> industryAvgs) {

        // 시세를 못 읽은 종목은 맵에 없다 — 그 종목만 목록에서 빠진다(FR-028·029).
        // 예전에는 QUOTE_UNAVAILABLE을 try/catch로 받았는데, 일괄 조회는 결측을 부재로 주므로
        // 예외 경로가 사라졌다. 삼킬 예외가 없으니 "다른 CustomError는 다시 던진다"도 불필요하다.
        QuoteService.Quote quote = quotes.get(company.getId());
        if (quote == null) {
            log.warn("시세를 읽을 수 없어 스크리너에서 제외: companyId={} code={}",
                    company.getId(), company.getCode());
            return null;
        }
```

이하 본문은 그대로다. `CustomError`·`ErrorCode` import가 이 파일에서 더 안 쓰이면 지운다(`validate`가 여전히 쓰면 남긴다).

- [ ] **Step 4: 통과와 회귀를 함께 확인한다**

```bash
cd backend && ./gradlew test --tests 'ScreenerQuoteBatchIT' --tests 'Screener*' --tests 'CompanyContractTest'
```

Expected: PASS 전부. 기존 스크리너 테스트가 깨지면 계약이 바뀐 것이므로 되돌린다.

- [ ] **Step 5: 커밋**

```bash
git add backend/src/main/java/com/penguinmilk/backend/company/ScreenerService.java \
        backend/src/test/java/com/penguinmilk/backend/company/ScreenerQuoteBatchIT.java
git commit -m "perf(012): 스크리너의 종목별 시세 조회를 일괄 조회로 바꾼다"
```

---

### Task 1-3: 평가·포트폴리오 전환

**Files:**
- Modify: `backend/src/main/java/com/penguinmilk/backend/wallet/AssetValuationService.java:100`
- Modify: `backend/src/main/java/com/penguinmilk/backend/ranking/PortfolioService.java:298,324`

**Interfaces:**
- Consumes: `QuoteService.getQuotes(List<Company>)`

`valuate()`는 랭킹 갱신·체결·지갑 화면이 모두 부르므로 여기서 줄이면 세 경로가 같이 빨라진다.

- [ ] **Step 1: `AssetValuationService.valuate()`의 루프를 고친다**

이미 `companies` 맵이 있으므로 그 값으로 일괄 조회한다.

```java
        // 포지션마다 GET을 내지 않는다 — MGET 한 번이다(012).
        Map<Long, QuoteService.Quote> quotes =
                quoteService.getQuotes(List.copyOf(companies.values()));
```

루프 안 조회를 바꾼다. **여기서는 결측이 예외여야 한다** — 한 종목이라도 값이 없으면 총 평가자산이 틀린 값이 되고 그게 NF-01이 막는 사고다. 기존 `getQuote`의 503과 같은 동작이다.

```java
        for (Position position : positions) {
            Company company = companies.get(position.getCompanyId());
            QuoteService.Quote quote = quotes.get(position.getCompanyId());
            if (quote == null) {
                // 종목 하나라도 시세가 없으면 총 평가자산을 낼 수 없다 — 부분 합은 틀린 값이다.
                // 단건 getQuote()가 던지던 것과 같은 예외다(012 전환 전 동작 보존).
                throw new CustomError(ErrorCode.QUOTE_UNAVAILABLE);
            }
```

`CustomError`·`ErrorCode`·`java.util.List` import를 추가한다.

- [ ] **Step 2: 평가 산식의 파수꾼 테스트를 돌린다**

```bash
cd backend && ./gradlew test --tests '*Valuation*' --tests 'NfConsistencyIT' \
    --tests 'Nf01FxConsistencyIT' --tests 'OrderServiceIT'
```

Expected: PASS 전부

- [ ] **Step 3: `PortfolioService.marketAveragePct()`를 고친다**

```java
    private BigDecimal marketAveragePct(long userId) {
        List<Company> companies = companyRepository.findByMarket(lastTradedMarket(userId));
        if (companies.isEmpty()) {
            return null;
        }
        // 24종목을 한 번에 읽는다 — 예전에는 종목마다 GET이었다(012).
        // 평균이므로 못 읽은 종목은 분모에서 빠지면 된다. 전부 못 읽으면 null.
        Map<Long, QuoteService.Quote> quotes = quoteService.getQuotes(companies);
        BigDecimal sum = BigDecimal.ZERO;
        int counted = 0;
        for (QuoteService.Quote quote : quotes.values()) {
            BigDecimal changePct = quote.changePct();
            if (changePct != null) {
                sum = sum.add(changePct);
                counted++;
            }
        }
        if (counted == 0) {
            return null;
        }
        return sum.divide(BigDecimal.valueOf(counted), 2, RoundingMode.HALF_UP);
    }
```

- [ ] **Step 4: `PortfolioService.bestSoldSurgePct()`를 고친다 — DB N+1도 함께 사라진다**

이 루프는 `getQuote(long companyId)` 오버로드를 쓰고 있어 **매 건 `companyRepository.findById()`까지** 냈다. 종목을 한 번에 읽어 두 N+1을 같이 없앤다.

```java
    @Nullable
    private BigDecimal bestSoldSurgePct(long userId) {
        OffsetDateTime since = OffsetDateTime.now(clock).minusDays(SOLD_LOOKBACK_DAYS);
        List<Order> solds = orderRepository.findLiveByUserIdAndSideAndExecutedAtAfter(userId, SELL, since);
        if (solds.isEmpty()) {
            return null;
        }
        // 예전에는 매도 한 건마다 getQuote(companyId)를 불렀다 — 그 오버로드가 findById까지
        // 하므로 DB와 Redis 양쪽에 N+1이었다. 종목을 한 번, 시세를 한 번 읽는다(012).
        List<Company> companies = companyRepository.findAllById(
                solds.stream().map(Order::getCompanyId).distinct().toList());
        Map<Long, QuoteService.Quote> quotes = quoteService.getQuotes(companies);

        BigDecimal best = null;
        for (Order sold : solds) {
            BigDecimal soldAt = sold.getPriceLocal();
            if (soldAt.signum() <= 0) {
                continue;
            }
            QuoteService.Quote quote = quotes.get(sold.getCompanyId());
            if (quote == null) {
                // 시세를 못 읽은 종목은 급등 판정에서 빠진다 — 컷인 하나 때문에 열람을 막지 않는다.
                continue;
            }
            BigDecimal surge = quote.price().subtract(soldAt)
                    .multiply(HUNDRED)
                    .divide(soldAt, 2, RoundingMode.HALF_UP);
            if (best == null || surge.compareTo(best) > 0) {
                best = surge;
            }
        }
        return best;
    }
```

> **동작이 한 군데 바뀐다.** 예전에는 시세를 못 읽으면 `getQuote`가 던져 `bestSoldSurgePct` 전체가 실패했고, 그 예외를 위쪽 컷인 판정이 삼켰다(컷인 생략). 이제는 **그 종목만 빠지고 나머지로 판정한다** — 더 많은 경우에 컷인이 살아남는다. FR-018의 취지("판정 실패가 열람을 막지 않는다")에 더 맞다.

- [ ] **Step 5: 포트폴리오 테스트를 돌린다**

```bash
cd backend && ./gradlew test --tests 'Portfolio*'
```

Expected: PASS

- [ ] **Step 6: 전체 테스트 + ArchUnit**

```bash
cd backend && ./gradlew test
```

Expected: PASS 전부. `ConstitutionArchTest`가 초록이어야 한다 — `quote` 패키지만 Redis를 만졌으므로 통과한다.

- [ ] **Step 7: 커밋**

```bash
git add backend/src/main/java/com/penguinmilk/backend/wallet/AssetValuationService.java \
        backend/src/main/java/com/penguinmilk/backend/ranking/PortfolioService.java
git commit -m "perf(012): 지갑 평가와 포트폴리오의 시세 조회를 일괄 조회로 바꾼다"
```

---

### Task 1-4: Phase 1 재측정

- [ ] **Step 1: 다시 빌드해 올린다**

```bash
docker compose --profile core up -d --build backend-blue
```

- [ ] **Step 2: 같은 명령으로 두 시나리오를 다시 돌린다** (`-before` → `-phase1`)
- [ ] **Step 3: 기록표의 "Phase 1 후" 행을 채우고 커밋한다**

```bash
git add bench/README.md bench/results/
git commit -m "docs(012): Phase 1 측정값을 기록한다"
```

> **게이트.** 스크리너 p95가 200ms 안에 들어왔는지 본다. 랭킹은 거의 안 변했을 것이다 — 랭킹의 병목은 Redis가 아니라 `orders` 집계다. **그 차이가 Phase 2의 근거가 된다.**

---

# Phase 2 — 확인율 집계를 캐시한다

### Task 2-1: `CheckRateBoard`

**Files:**
- Create: `backend/src/main/java/com/penguinmilk/backend/ranking/CheckRateBoard.java`
- Test: `backend/src/test/java/com/penguinmilk/backend/ranking/CheckRateBoardIT.java`

**Interfaces:**
- Produces: `Map<Long, BigDecimal> allCheckRates()` — userId → 확인율(0~1). 주문이 없는 사용자는 키가 없다.

`saw:agg` 키의 단일 소유자다. `ranking` 패키지에 두는 이유는 둘이다 — ArchUnit이 `fx`·`quote`·`ranking` 밖에서 `StringRedisTemplate`을 금지하고(헌법 VI), 이 집계를 쓰는 화면이 랭킹 하나이기 때문이다. 포트폴리오의 단건 확인율은 `sawAggregate(userId)`라 이 경로와 무관하다.

캐시 구조는 `RedisFxGate`를 따른다 — Redis 실패를 삼키고 DB로 내려간다.

- [ ] **Step 1: 실패하는 테스트를 쓴다**

```java
package com.penguinmilk.backend.ranking;

import static org.assertj.core.api.Assertions.assertThat;

import com.penguinmilk.backend.support.PostgresRedisContainers;
import java.math.BigDecimal;
import java.util.Map;
import java.util.Properties;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.data.redis.core.RedisCallback;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.test.context.ActiveProfiles;

/** 012 Task 2-1 — 확인율 집계 캐시. 값이 같고, 두 번째부터 SQL을 안 친다. */
@SpringBootTest
@ActiveProfiles("seed")
class CheckRateBoardIT extends PostgresRedisContainers {

    @Autowired
    private CheckRateBoard board;

    @Autowired
    private StringRedisTemplate redis;

    @BeforeEach
    void clearCache() {
        redis.delete(CheckRateBoard.KEY);
    }

    @Test
    void firstCallFillsCache_secondCallReadsIt() {
        Map<Long, BigDecimal> first = board.allCheckRates();
        assertThat(redis.hasKey(CheckRateBoard.KEY)).isTrue();
        assertThat(board.allCheckRates()).isEqualTo(first);
    }

    @Test
    void cachedValuesStayInRange() {
        Map<Long, BigDecimal> rates = board.allCheckRates();
        assertThat(rates).isNotEmpty();
        assertThat(rates.values()).allSatisfy(rate ->
                assertThat(rate).isBetween(BigDecimal.ZERO, BigDecimal.ONE));
    }

    @Test
    void survivesRedisKeyLoss_fallsBackToDatabase() {
        Map<Long, BigDecimal> warm = board.allCheckRates();
        redis.delete(CheckRateBoard.KEY);
        assertThat(board.allCheckRates()).isEqualTo(warm);
    }

    @Test
    void secondCallIssuesNoDatabaseAggregate() {
        board.allCheckRates();

        redis.execute((RedisCallback<Object>) conn -> {
            conn.serverCommands().resetConfigStats();
            return null;
        });
        board.allCheckRates();

        // 캐시 히트면 Redis는 GET 하나, 쓰기(SET)는 없다.
        assertThat(calls("get")).isEqualTo(1);
        assertThat(calls("set")).isZero();
    }

    private long calls(String command) {
        Properties info = redis.execute(
                (RedisCallback<Properties>) conn -> conn.serverCommands().info("commandstats"));
        String raw = info == null ? null : info.getProperty("cmdstat_" + command);
        if (raw == null) {
            return 0L;
        }
        for (String part : raw.split(",")) {
            if (part.startsWith("calls=")) {
                return Long.parseLong(part.substring("calls=".length()));
            }
        }
        return 0L;
    }
}
```

- [ ] **Step 2: 실패를 확인한다**

```bash
cd backend && ./gradlew test --tests 'CheckRateBoardIT'
```

Expected: FAIL — `CheckRateBoard` 클래스 없음

- [ ] **Step 3: 구현한다**

```java
package com.penguinmilk.backend.ranking;

import com.penguinmilk.backend.scoring.CheckRate;
import com.penguinmilk.backend.wallet.OrderRepository;
import com.penguinmilk.backend.wallet.SawAggregate;
import java.math.BigDecimal;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

/**
 * {@code saw:agg} 키의 단일 소유자 — 전 사용자 확인율 집계 캐시 (012).
 *
 * <p><b>왜 캐시가 필요한가.</b> 랭킹 표의 확인율은 {@code OrderRepository.sawAggregateAll()}에서
 * 오는데, 그 쿼리는 {@code orders} 전량을 {@code wallet}과 조인해 {@code group by} 한다
 * (009 FR-024가 플레이 지갑을 거르려고 조인을 더했다). {@code orders}의 인덱스는
 * {@code (user_id, executed_at)}뿐이라 전량 스캔이다.
 *
 * <p>그리고 이 경로를 타는 빈도가 셋 겹쳐 늘었다 — 랭킹 화면이 30초 폴링이고
 * ({@code frontend/src/lib/ranking.ts}), 무한 스크롤이라 <b>페이지를 넘길 때마다 같은 집계가
 * 한 번씩 더 돌며</b>({@code RankingService.board()} 주석), 비로그인에도 열려 있다(AU-06).
 * 비용이 사용자 수가 아니라 <b>누적 주문 건수</b>에 비례해서, 서비스가 오래 살수록 나빠지는
 * 모양이다 — 008 FR-021의 `랭킹 p95 100ms`가 그래서 깨진다.
 *
 * <p><b>TTL만 쓰고 명시적 무효화를 두지 않는다.</b> 체결할 때마다 지우는 쪽이 더 정확해 보이지만,
 * 이 값이 쓰이는 화면은 랭킹 표 하나이고 그 화면 자체가 30초 폴링이다 — 30초 늦게 반영되는 것과
 * 폴링 주기가 같아서 사용자가 구분할 수 없다. 포트폴리오의 내 확인율은 이 경로가 아니라
 * {@code sawAggregate(userId)} 단건 쿼리라 즉시 반영된다.
 *
 * <p><b>Redis 실패를 삼킨다</b> — {@code RedisFxGate}와 같은 이유다. 캐시는 성능을 위한 것이지
 * 정확성의 원천이 아니므로, 못 읽거나 못 쓰면 DB가 답한다. 캐시 장애로 랭킹이 죽으면 안 된다.
 *
 * <p>직렬화는 {@code userId:sawSum:orderCount} 줄을 개행으로 이은 문자열이다. JSON을 쓰지 않는
 * 이유는 소비자가 이 클래스 하나이고, 형식이 단순할수록 {@code redis-cli}로 눈에 보이기 때문이다.
 * 깨진 줄은 건너뛴다 — 한 줄 때문에 전체를 버리면 캐시가 없는 것만 못하다.
 */
@Component
public class CheckRateBoard {

    public static final String KEY = "saw:agg";

    /** 랭킹 폴링 주기와 같다 — 이보다 길면 체결이 표에 늦게 뜨고, 짧으면 캐시가 일을 덜 한다. */
    static final Duration TTL = Duration.ofSeconds(30);

    private static final Logger log = LoggerFactory.getLogger(CheckRateBoard.class);

    private final OrderRepository orderRepository;
    private final StringRedisTemplate redis;

    public CheckRateBoard(OrderRepository orderRepository, StringRedisTemplate redis) {
        this.orderRepository = orderRepository;
        this.redis = redis;
    }

    /** userId → 확인율(0~1). 주문이 없는 사용자는 키가 없다 — 호출부가 화면 {@code —}로 읽는다. */
    public Map<Long, BigDecimal> allCheckRates() {
        Map<Long, BigDecimal> cached = readCache();
        if (cached != null) {
            return cached;
        }
        Map<Long, BigDecimal> fresh = new LinkedHashMap<>();
        StringBuilder encoded = new StringBuilder();
        for (SawAggregate agg : orderRepository.sawAggregateAll()) {
            fresh.put(agg.userId(), CheckRate.of(agg.sawSum(), agg.orderCount()));
            encoded.append(agg.userId()).append(':')
                    .append(agg.sawSum()).append(':')
                    .append(agg.orderCount()).append('\n');
        }
        writeCache(encoded.toString());
        return fresh;
    }

    private Map<Long, BigDecimal> readCache() {
        String raw;
        try {
            raw = redis.opsForValue().get(KEY);
        } catch (DataAccessException e) {
            log.warn("확인율 캐시를 읽지 못했다 — DB로 내려간다: {}", e.toString());
            return null;
        }
        if (raw == null) {
            return null;
        }
        Map<Long, BigDecimal> out = new LinkedHashMap<>();
        for (String line : raw.split("\n")) {
            if (line.isBlank()) {
                continue;
            }
            String[] parts = line.split(":");
            try {
                out.put(Long.parseLong(parts[0]),
                        CheckRate.of(Long.parseLong(parts[1]), Long.parseLong(parts[2])));
            } catch (RuntimeException e) {
                log.warn("확인율 캐시에 읽을 수 없는 줄이 있다 — 건너뛴다: {}", line);
            }
        }
        return out;
    }

    private void writeCache(String encoded) {
        try {
            redis.opsForValue().set(KEY, encoded, TTL);
        } catch (DataAccessException e) {
            log.warn("확인율 캐시를 쓰지 못했다 — 다음 조회도 DB를 본다: {}", e.toString());
        }
    }
}
```

- [ ] **Step 4: 통과를 확인한다**

```bash
cd backend && ./gradlew test --tests 'CheckRateBoardIT'
```

Expected: PASS 4건

- [ ] **Step 5: 커밋**

```bash
git add backend/src/main/java/com/penguinmilk/backend/ranking/CheckRateBoard.java \
        backend/src/test/java/com/penguinmilk/backend/ranking/CheckRateBoardIT.java
git commit -m "feat(012): 확인율 집계 캐시를 추가한다"
```

---

### Task 2-2: `RankingService`를 캐시 경유로 바꾼다

**Files:**
- Modify: `backend/src/main/java/com/penguinmilk/backend/ranking/RankingService.java`

**Interfaces:**
- Consumes: `CheckRateBoard.allCheckRates()` (Task 2-1)

- [ ] **Step 1: 생성자와 필드를 바꾼다**

`OrderRepository orderRepository` 필드·생성자 인자를 `CheckRateBoard checkRateBoard`로 교체한다. `RankingService`가 `OrderRepository`를 쓰는 곳은 `rankedAll()` 하나인지 먼저 확인한다.

```bash
grep -n "orderRepository" backend/src/main/java/com/penguinmilk/backend/ranking/RankingService.java
```

한 곳이 아니면 필드를 남기고 집계 호출만 바꾼다.

- [ ] **Step 2: `rankedAll()`의 집계 호출을 바꾼다**

```java
        // 확인율은 캐시를 경유한다 — 예전에는 요청(그리고 페이지)마다 orders 전량을 조인해
        // group by 했다(012).
        Map<Long, BigDecimal> checkRates = checkRateBoard.allCheckRates();
```

기존 4줄(`Map<Long, BigDecimal> checkRates = new HashMap<>(); for (SawAggregate agg : …) …`)을 이 한 줄로 바꾼다. 아래 `checkRates.get(entry.userId())`는 그대로다.

- [ ] **Step 3: 랭킹 테스트 전체를 돌린다**

```bash
cd backend && ./gradlew test --tests 'Ranking*' --tests 'Portfolio*'
```

Expected: PASS 전부. **`RankingConsistencyIT`가 특히 중요하다** — 확인율 값이 캐시 전후로 같아야 한다.

- [ ] **Step 4: 전체 테스트**

```bash
cd backend && ./gradlew test
```

Expected: PASS 전부. `ConstitutionArchTest`도 초록이어야 한다(`CheckRateBoard`가 `ranking` 패키지라 허용된다).

- [ ] **Step 5: 커밋**

```bash
git add backend/src/main/java/com/penguinmilk/backend/ranking/RankingService.java
git commit -m "perf(012): 랭킹 조회의 확인율 집계를 캐시 경유로 바꾼다"
```

---

### Task 2-3: Phase 2 재측정

- [ ] **Step 1: 다시 빌드하고 랭킹 시나리오를 돌린다** (`-phase2`)
- [ ] **Step 2: 누적 주문 4점을 다시 찍는다**

Task 0-3 Step 2와 같은 절차. **이 네 점이 before 네 점과 겹쳐 그려지는 것이 이 작업의 결과물이다.**

- [ ] **Step 3: 스탬피드를 확인한다**

k6 결과의 p99를 본다. TTL 30초가 만료되는 순간 200 RPS가 전부 DB로 몰리면 **p95는 좋아졌는데 p99에 30초 주기의 봉우리**가 남는다.

```bash
docker compose exec -T postgres psql -U penguinmilk -d penguinmilk -c "
select calls, mean_exec_time, max_exec_time from pg_stat_statements
 where query like '%group by%user_id%' order by calls desc limit 5;"
```

`pg_stat_statements`가 없으면 k6 p99만으로 판단한다. 봉우리가 보이면 Task 2-4로 간다. **안 보이면 Task 2-4를 하지 않는다** — 없는 문제를 고치는 코드가 남는다.

- [ ] **Step 4: 기록하고 커밋한다**

```bash
git add bench/README.md bench/results/
git commit -m "docs(012): Phase 2 측정값과 주문 건수별 곡선을 기록한다"
```

---

### Task 2-4 (조건부): 캐시 스탬피드 차단

> **Task 2-3 Step 3에서 p99 봉우리가 실제로 관측될 때만 한다.**

**Files:**
- Modify: `backend/src/main/java/com/penguinmilk/backend/ranking/CheckRateBoard.java`

만료 순간 한 스레드만 DB를 보게 하고 나머지는 **직전 값을 그대로 쓴다**. `RedisFxGate`의 2단 구조(`fx:usdkrw` + TTL 없는 `fx:usdkrw:last`)와 같은 모양이다.

- [ ] **Step 1: 실패하는 테스트를 쓴다**

```java
    @Test
    void concurrentMissesIssueOneAggregateOnly() throws Exception {
        board.allCheckRates();                 // KEY_LAST를 채워 둔다
        redis.delete(CheckRateBoard.KEY);      // 만료 순간을 만든다
        redis.delete(CheckRateBoard.KEY_LOCK);

        int threads = 20;
        var pool = java.util.concurrent.Executors.newFixedThreadPool(threads);
        var latch = new java.util.concurrent.CountDownLatch(1);
        var results = new java.util.concurrent.CopyOnWriteArrayList<Map<Long, BigDecimal>>();
        for (int i = 0; i < threads; i++) {
            pool.submit(() -> {
                latch.await();
                results.add(board.allCheckRates());
                return null;
            });
        }
        latch.countDown();
        pool.shutdown();
        assertThat(pool.awaitTermination(30, java.util.concurrent.TimeUnit.SECONDS)).isTrue();

        assertThat(results).hasSize(threads);
        assertThat(results).allSatisfy(r -> assertThat(r).isNotEmpty());
        // 락을 잡은 하나만 갱신한다 — 나머지는 직전 값 경로를 탄다.
        assertThat(calls("setnx") + calls("set")).isLessThan(threads);
    }
```

- [ ] **Step 2: 실패를 확인한다**

```bash
cd backend && ./gradlew test --tests 'CheckRateBoardIT.concurrentMissesIssueOneAggregateOnly'
```

- [ ] **Step 3: 2단 키와 락을 넣는다**

```java
    /** TTL 없는 직전 값 — 만료 순간 DB로 몰리지 않게 한다. RedisFxGate의 fx:usdkrw:last와 같은 역할. */
    public static final String KEY_LAST = "saw:agg:last";

    /** 갱신 권한. 짧은 TTL로 자동 해제 — 갱신 중 죽어도 다음 요청이 다시 잡는다. */
    public static final String KEY_LOCK = "saw:agg:lock";

    static final Duration LOCK_TTL = Duration.ofSeconds(10);

    public Map<Long, BigDecimal> allCheckRates() {
        Map<Long, BigDecimal> cached = readCache(KEY);
        if (cached != null) {
            return cached;
        }
        // 만료됐다. 한 스레드만 DB로 보내고 나머지는 직전 값을 쓴다.
        if (!acquireLock()) {
            Map<Long, BigDecimal> last = readCache(KEY_LAST);
            if (last != null) {
                return last;
            }
            // 직전 값도 없다(최초 기동). 이때는 다 같이 DB로 간다 — 한 번뿐이다.
        }
        Map<Long, BigDecimal> fresh = new LinkedHashMap<>();
        StringBuilder encoded = new StringBuilder();
        for (SawAggregate agg : orderRepository.sawAggregateAll()) {
            fresh.put(agg.userId(), CheckRate.of(agg.sawSum(), agg.orderCount()));
            encoded.append(agg.userId()).append(':')
                    .append(agg.sawSum()).append(':')
                    .append(agg.orderCount()).append('\n');
        }
        writeCache(encoded.toString());
        return fresh;
    }

    private boolean acquireLock() {
        try {
            return Boolean.TRUE.equals(redis.opsForValue().setIfAbsent(KEY_LOCK, "1", LOCK_TTL));
        } catch (DataAccessException e) {
            log.warn("확인율 갱신 락을 잡지 못했다 — 그냥 갱신한다: {}", e.toString());
            return true;
        }
    }
```

`writeCache`가 두 키를 모두 쓰게 고친다 — `KEY`는 TTL 30초, `KEY_LAST`는 TTL 없음. `readCache`는 키를 인자로 받게 바꾼다.

> **`saw:agg:last`에 TTL이 없다는 것은 `noeviction` 정책에서 메모리를 영구 점유한다는 뜻이다.** 사용자 500명이면 줄당 ~20바이트 × 500 = 10KB 남짓이라 `maxmemory 384mb`에 무해하다. 사용자가 수만 명이 되면 다시 본다.

- [ ] **Step 4: 통과를 확인하고 재측정한다**

```bash
cd backend && ./gradlew test --tests 'CheckRateBoardIT'
docker compose --profile core up -d --build backend-blue
# 랭킹 시나리오 재실행 → p99 봉우리가 사라졌는지 확인
```

- [ ] **Step 5: 커밋**

```bash
git add backend/src/main/java/com/penguinmilk/backend/ranking/CheckRateBoard.java \
        backend/src/test/java/com/penguinmilk/backend/ranking/CheckRateBoardIT.java
git commit -m "perf(012): 확인율 캐시 만료 순간의 동시 갱신을 하나로 줄인다"
```

---

# Phase 3 — 정리

### Task 3-1: Grafana 패널

**Files:**
- Modify: `infra/grafana/dashboards/service-fx.json` (서비스·통화 대시보드)

008 FR-019가 대시보드 4장을 **파일 프로비저닝**으로 관리하고 UI 편집을 막아 두었다(`allowUiUpdates: false`). 측정 결과를 상시로 보려면 파일을 고쳐야 한다.

- [ ] **Step 1: 어느 대시보드가 서비스 지연을 담는지 확인한다**

```bash
grep -l "http_server_requests" infra/grafana/dashboards/*.json
```

- [ ] **Step 2: 랭킹·종목 경로의 p95 패널을 추가한다**

```promql
histogram_quantile(0.95, sum by (le) (
  rate(http_server_requests_seconds_bucket{uri="/api/ranking"}[5m])))
```

임계선은 FR-021의 값(랭킹 0.1, 종목 0.2)을 그대로 쓴다.

- [ ] **Step 3: 대시보드가 뜨는지 확인한다**

```bash
docker compose --profile full up -d grafana prometheus
```

- [ ] **Step 4: 커밋**

```bash
git add infra/grafana/dashboards/
git commit -m "feat(012): 랭킹·종목 조회 p95 패널을 대시보드에 추가한다"
```

---

### Task 3-2: MR

- [ ] **Step 1: `mr` 스킬을 읽고 커밋 본문을 작성한다**

`.gitlab/merge_request_templates/Default.md`의 칸 다섯 개를 모두 채운다. 해당 없는 칸에는 "없음"을 적고 칸을 지우지 않는다.

- [ ] **Step 2: push하고 MR을 만든다**

```bash
git push -o merge_request.create -o merge_request.target=dev \
         -o merge_request.title="perf(012): 랭킹·종목 조회를 Redis로 개선한다"
```

- [ ] **Step 3: 설명칸을 API로 채운다**

AGENTS.md가 갱신됐다 — **사람이 붙여 넣지 않아도 된다.** 저장된 git 자격 증명을 OAuth 토큰으로 바꿔 GitLab API로 직접 넣는다. 절차는 `mr` 스킬에 있다.

---

### Task 3-3 (사람 확인 필요): 벤치 데이터 정리

> ⚠️ **`DELETE`를 쓴다. AGENTS.md「데이터를 지우거나 고칩니다」에 따라 실행 전에 사람의 확인을 받는다.**

대상은 **로컬 docker 볼륨의 개발 DB**이고 pm 서버가 아니다. 그래도 규칙은 규칙이다 — 무엇을 몇 건 지우는지 먼저 알리고 답을 기다린다.

- [ ] **Step 1: 영향 범위를 먼저 세어 사람에게 알린다**

```bash
docker compose exec -T postgres psql -U penguinmilk -d penguinmilk -c "
select (select count(*) from users where nickname like 'bench%')      as 사용자,
       (select count(*) from wallet w join users u on u.id = w.user_id
         where u.nickname like 'bench%')                              as 지갑,
       (select count(*) from orders o join users u on u.id = o.user_id
         where u.nickname like 'bench%')                              as 주문;"
```

- [ ] **Step 2: 확인을 받은 뒤에만 지운다**

`users` 삭제는 `CASCADE`로 지갑·포지션·주문까지 번진다 — 그 사실을 Step 1에서 함께 알린다. 확인이 없으면 **지우지 않고 그대로 둔다.** 로컬 개발 DB라 남아 있어도 해가 없고, 다음 측정에 오히려 쓸모 있다.

---

## Self-Review

**배경 절 대비 커버리지**

| 항목 | 담당 |
|---|---|
| 008 FR-021 랭킹 p95 100ms 측정 | Task 0-2·0-3 (before), 2-3 (after) |
| 008 FR-021 종목 p95 200ms 측정 | Task 0-2·0-3, 1-4 |
| SC-005 시나리오 4 (초당 200건) | `bench/ranking.js` `rate: 200` |
| 무한 스크롤 페이지 부하 재현 | `bench/ranking.js`의 `cursor` 재요청 |
| 원인 ① 시세 N+1 (호출부 4곳) | Task 1-1 ~ 1-3 |
| 원인 ② orders 전량 조인 집계 | Task 2-1 ~ 2-2 |
| 스탬피드 | Task 2-4 (조건부) |
| 대시보드 상시 관측 | Task 3-1 |
| 응답 계약 불변 | 각 Phase의 기존 `*ContractTest` 회귀 실행 |
| AGENTS.md 데이터 규칙 | 시드는 `INSERT`만, 정리는 Task 3-3에서 확인 후 |

**타입 일관성**

- `QuoteService.getQuotes(List<Company>) → Map<Long, Quote>` — 1-1 정의, 1-2·1-3 소비. 키는 `company.getId()`.
- `CheckRateBoard.allCheckRates() → Map<Long, BigDecimal>` — 2-1 정의, 2-2 소비. 기존 `RankingService`의 `checkRates` 지역 변수와 같은 타입이라 `RankingOrder.Row` 생성부는 안 바뀐다.
- `CheckRateBoard.KEY` / `KEY_LAST` / `KEY_LOCK` — 2-1에서 `KEY`, 2-4에서 나머지 둘. 테스트가 상수를 참조하므로 이름이 갈리면 컴파일이 깨진다.

**남은 위험**

1. **Task 0-3 게이트가 열리지 않을 수 있다** — 누적 50만 건에서도 p95가 목표 안이면 Phase 2의 근거가 없다. 그때는 Phase 1만 가져간다.
2. **`bestSoldSurgePct`의 동작이 한 군데 바뀐다**(Task 1-3 Step 4의 인용 참고). 시세 결측 시 전체 실패 → 해당 종목만 제외. FR-018 취지에 더 맞지만 **행동 변화이므로 MR 본문에 적는다.**
3. **`RankingService`가 `OrderRepository`를 다른 곳에서도 쓸 수 있다** — Task 2-2 Step 1에서 먼저 확인하고, 한 곳이 아니면 필드를 남긴다.
4. **dev가 또 움직인다.** 이 계획은 `1748391` 기준이다. 착수 전 `git fetch && git log origin/dev -1`로 확인하고, 크게 움직였으면 `RankingService`·`QuoteService`·`ScreenerService` 세 파일의 diff를 먼저 본다.
