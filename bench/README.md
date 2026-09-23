# 012 성능 측정

008 FR-021이 정한 성능 목표 가운데 아직 측정된 적이 없는 두 항목을 잽니다.

- 랭킹 조회 **p95 100ms**, 초당 200건 (SC-005 시나리오 4)
- 종목 조회 **p95 200ms**

## 준비

```bash
docker compose --profile core up -d
PSQL="docker compose exec -T postgres psql -U penguinmilk -d penguinmilk"

$PSQL -v ON_ERROR_STOP=1 < bench/01_bench_users.sql      # 사용자 500 · 지갑 500 · 포지션 1500
$PSQL -v ON_ERROR_STOP=1 -v per_user=20 < bench/02_bench_orders.sql   # 주문 +1만 (누적 1만)
bash bench/03_bench_ranking.sh                            # ranking:live ZSET에 500명 등재
```

`03_bench_ranking.sh`가 필요한 이유는 그 파일 머리말에 있습니다. 요약하면, `/api/ranking`은
ZSET에 있는 사람만 보여 주므로 벤치 사용자가 DB에만 있으면 순위표가 3행으로 남아 무한
스크롤이 재현되지 않습니다.

## 실행

```bash
mkdir -p bench/results
MSYS_NO_PATHCONV=1 docker run --rm -i --network host -v "$(pwd -W)/bench:/b" grafana/k6 run \
  --summary-export=/b/results/$(date +%F)-ranking-before.json /b/ranking.js

MSYS_NO_PATHCONV=1 docker run --rm -i --network host -v "$(pwd -W)/bench:/b" grafana/k6 run \
  --summary-export=/b/results/$(date +%F)-screener-before.json /b/screener.js
```

### ⚠️ 컨테이너를 재시작했으면 한 번 버리고 두 번째를 쓰십시오

JVM이 예열되기 전에 재면 JIT 컴파일이 섞입니다. 2026-09-22에 백엔드를 다시 올린 직후 잰
스크리너가 p95 6.83ms·max 295ms였는데, 같은 코드로 한 번 더 돌리니 p95 4.00ms·max 7.82ms
였습니다. **개선했는데 숫자가 나빠졌다면 이것부터 의심하십시오.**

### ⚠️ `--duration`을 붙이지 마십시오

`k6 run --duration 25s`처럼 기간을 명령줄로 주면 **스크립트의 `scenarios` 설정이 통째로
무시되고 VU 한 개짜리 기본 실행으로 바뀝니다.** 출력 머리에 `1 scenario, 1 max VUs`가 찍히고,
초당 200건이 아니라 40건쯤 나갑니다.

2026-09-22에 이것 때문에 10만 건 구간을 33ms로 잘못 읽었습니다. 실제로는 1.9초였습니다.
**요약의 `iterations`가 `200/s`에 가까운지 먼저 확인하십시오.** 기간을 바꾸려면 명령줄이 아니라
스크립트의 `duration`을 고칩니다.

## 부하 곡선 — 주문을 쌓아 가며 잰다

지우지 않습니다(AGENTS.md 「데이터를 지우거나 고칩니다」). 누적 상한까지 더해 가며 같은
시나리오를 돌립니다. **적재 직후에는 재지 말고 `VACUUM ANALYZE orders`를 먼저 돌립니다.**

```bash
$PSQL -v per_user=80  < bench/02_bench_orders.sql    # 누적 5만
$PSQL -v per_user=100 < bench/02_bench_orders.sql    # 누적 10만
$PSQL -v per_user=800 < bench/02_bench_orders.sql    # 누적 50만
$PSQL -c "VACUUM ANALYZE orders;"
```

---

# 측정 결과

## 개선 전 (2026-09-22, `origin/dev` `1748391`)

측정 환경은 로컬 도커(`--profile core`)이고 호스트는 22코어입니다. postgres·backend 모두
`mem_limit: 1g`입니다.

### 랭킹 조회 `/api/ranking` — 목표 p95 100ms, 초당 200건

| 누적 `orders` | p95 | 평균 | 달성 RPS | 버린 요청 | 목표 |
| --- | --- | --- | --- | --- | --- |
| 1만 | **11.26ms** | 7.76ms | 200.0 | 0 | ✅ |
| 5만 | **32.29ms** | 24.35ms | 200.0 | 0 | ✅ |
| 10만 | **1.95s** | 1.48s | 135.9 | 3,591 | ❌ |

**5만과 10만 사이에서 무너집니다.** 선형으로 늘어나다가 절벽을 만납니다. 10만 건 구간에서는
목표를 못 지키는 정도가 아니라 **초당 200건을 받아내지 못해** k6가 요청을 3,591건 버렸습니다.

### 종목 조회 `/api/companies` — 목표 p95 200ms, 초당 100건

| 누적 `orders` | p95 | 평균 | 달성 RPS | 목표 |
| --- | --- | --- | --- | --- |
| 1만 | **4.82ms** | 3.31ms | 100.0 | ✅ |

종목 조회는 `orders`와 무관하므로 한 번만 쟀습니다. 여유가 큽니다 — Phase 1(시세 MGET)은
목표 달성이 아니라 **왕복 횟수를 줄이는 것** 자체가 목적입니다.

## 왜 무너지는가

`RankingService.rankedAll()`이 요청마다 부르는 확인율 집계입니다.

```sql
select o.user_id, count(*), sum((o.saw_news)::int + (o.saw_chart)::int
     + (o.saw_volume)::int + (o.saw_fin)::int)
  from orders o join wallet w on w.id = o.wallet_id
 where w.kind = 'live'
 group by o.user_id;
```

`orders`의 인덱스는 `(user_id, executed_at DESC)`뿐이라 **전량 스캔**입니다.

### 1만 건 — 3.24ms

```
HashAggregate  (actual time=3.133..3.166 rows=501 loops=1)
  Buffers: shared hit=187
  ->  Hash Join  (actual time=0.156..2.196 rows=10003 loops=1)
        ->  Seq Scan on orders o  (actual time=0.006..1.120 rows=10003 loops=1)
        ->  Hash  ->  Seq Scan on wallet w  (Filter: kind = 'live')
Execution Time: 3.237 ms
```

### 10만 건 — 19.55ms (병렬 2워커)

```
Partial HashAggregate  (actual time=14.981..15.015 rows=500 loops=2)
  ->  Hash Join  (actual time=0.159..10.248 rows=50002 loops=2)
        ->  Parallel Seq Scan on orders o  (actual time=0.013..5.739 rows=50002 loops=2)
Execution Time: 19.550 ms
```

**쿼리 하나는 19.55ms밖에 안 걸립니다.** 문제는 그것을 초당 200번 돌린다는 데 있습니다.
부하 중 `docker stats`를 보면 postgres가 **CPU 1390%**(22코어 중 약 14개)를 씁니다.

```
t+09s  backend-blue 133.35%  postgres 1391.90%
t+18s  backend-blue 121.24%  postgres 1380.04%
t+27s  backend-blue 118.20%  postgres 1378.86%
t+36s  backend-blue 123.34%  postgres 1399.52%
```

즉 **DB가 느린 것이 아니라 같은 전량 스캔을 초당 200번 반복하는 구조**가 한계입니다.
20ms × 200회 = 초당 4 CPU-초이고, 버퍼 경합까지 더해 14코어를 먹습니다.

### 병렬 플랜은 원인이 아닙니다 (기각한 가설)

10만 건에서 플래너가 `Parallel Seq Scan`으로 바꾸는 것이 동시성에서 역효과일 것이라고 보고
`max_parallel_workers_per_gather = 0`으로 끄고 같은 부하를 다시 넣었습니다.

| | p95 | 달성 RPS |
| --- | --- | --- |
| 병렬 켬(기본, 2워커) | 1.95s | 135.9 |
| 병렬 끔 | 1.69s | 146.1 |

조금 나아질 뿐 여전히 무너집니다. 플랜의 문제가 아니라 **반복 자체**가 문제입니다.
확인 뒤에 설정은 되돌렸습니다(`ALTER SYSTEM RESET`).

## 이 부하가 실제로 일어나는가

랭킹 조회는 세 가지가 겹쳐 실제보다 자주 일어납니다.

1. **30초 폴링** — `frontend/src/lib/ranking.ts`의 `refetchInterval: 30_000`
2. **무한 스크롤** — `useInfiniteQuery`이고, `RankingService.board()` 주석이 *"페이지를 넘길
   때마다 그 한 벌이 다시 돈다"*고 적어 두었습니다
3. **비로그인 개방** — `SecurityConfig.PERMIT_ALL_GET`에 `/api/ranking`이 있습니다(AU-06)

그래서 비용이 `요청마다`가 아니라 **`페이지마다 × 방문자 전체`**이고, 그 비용은 사용자 수가
아니라 **누적 주문 건수**에 비례합니다. 서비스가 오래 살수록 나빠지는 모양입니다.

---

## Phase 1 — 시세를 MGET 한 번으로 (2026-09-22)

`QuoteService.getQuotes()`를 더하고 호출부 네 곳을 옮겼습니다.

### 왕복 횟수 (실측)

떠 있는 컨테이너에서 `CONFIG RESETSTAT` 후 한 번 호출하고 `INFO commandstats`를 읽었습니다.

```
# 4종목 (업종·시장 필터)
cmdstat_mget:calls=1,usec=8
# cmdstat_get 줄이 아예 없다 — GET 0회

# 48종목 (필터 없음)
cmdstat_get:calls=1,usec=6      ← 환율 fx:usdkrw, 원래 있던 것
cmdstat_mget:calls=1,usec=12
```

**48회 → 1회.** 남은 `get` 하나는 `fx` 패키지가 환율을 읽는 것이라 이 작업과 무관합니다.

### 응답 시간

| 경로 | 누적 `orders` | before p95 | Phase 1 p95 | max |
| --- | --- | --- | --- | --- |
| /api/companies | — | 4.82ms | **4.00ms** | 16.37ms → 7.82ms |
| /api/ranking | 10만 | 1.95초 | **1.83초** | 변화 없음 |

종목 조회는 원래 목표(200ms)에 여유가 커서 절대값의 이득은 작습니다. 이 단계의 성과는
**왕복 48회를 1회로 접은 것**이고 응답 시간은 그 부수 효과입니다.

**랭킹이 안 변한 것은 예상대로입니다.** 랭킹의 병목은 Redis가 아니라 `orders` 전량 집계이고,
그래서 Phase 2가 따로 있습니다. 이 차이가 "무엇이 병목인지 알고 고쳤다"의 증거이기도 합니다.

## Phase 2 — 확인율 캐시 (2026-09-22)

`CheckRateBoard`가 `saw:agg`에 TTL 30초로 집계를 담고 `RankingService`가 그것을 읽습니다.

### 응답 시간

| 누적 `orders` | before p95 | after p95 | 달성 RPS | 버린 요청 |
| --- | --- | --- | --- | --- |
| 1만 | 11.26ms | — | 200.0 | 0 |
| 5만 | 32.29ms | — | 200.0 | 0 |
| 10만 | **1.95초** | **6.67ms** | 200.0 (before 135.9) | 0 (before 3,591) |
| 50만 | 미측정 | **6.76ms** | 200.0 | 0 |

**10만 건에서 1.95초 → 6.67ms.** 초당 200건을 전부 받아내고 버리는 요청이 없습니다.

**50만 건이 10만 건과 같습니다**(6.76ms vs 6.67ms). 같은 구간에서 집계 쿼리 단독 실행은
19.55ms에서 **59.05ms로 3배** 늘었는데 엔드포인트는 그것과 무관해졌습니다. 이 작업의 목적이
"쿼리를 빠르게"가 아니라 "누적 주문 건수와 응답 시간을 떼어내기"였고, 그 표가 이것입니다.

> **before의 50만 건은 재지 않았습니다.** 10만 건에서 이미 초당 200건을 못 받아 요청을
> 3,591건 버리는 상태였습니다. 더 포화된 계를 재서 더 큰 숫자를 얻는 것은 의미가 없습니다.

### 캐시가 실제로 도는지 (실측)

```
# saw:agg를 지우고 CONFIG RESETSTAT 후 /api/ranking 5회
cmdstat_get:calls=15              ← 요청당 3회(saw:agg · fx · ranking:updated_at)
cmdstat_setex:calls=1             ← 캐시 쓰기는 5회 중 1회뿐
cmdstat_zrevrange:calls=5         ← ZSET 전량 읽기, 요청당 1회(의도된 것)

# 담긴 내용 — 확인율이 아니라 입력 두 개다(파생 값 저장 금지, 헌법 V)
1:8:3           ← userId 1, sawSum 8, orderCount 3  (seed penguin1)
4:1177:1000     ← 벤치 사용자
TTL 28
```

**요청 5회에 SQL 집계 1회.** 초당 200건이면 30초 창에 6,000요청당 1회입니다.

### 스탬피드는 나타나지 않았다 — 그래서 막지 않았다

TTL이 만료되는 순간 200 RPS가 한꺼번에 DB로 몰려 p99에 30초 주기의 봉우리가 생길 것으로
보고, 2단 키(`saw:agg:last`)와 갱신 락을 준비해 두었습니다. **측정에 나타나지 않았습니다.**

| | 값 |
| --- | --- |
| p90 | 5.83ms |
| p95 | 6.67ms |
| **max** | **37.31ms** |

최댓값이 37ms입니다. 만료 순간에 DB로 가는 요청이 몇 건 있지만 쿼리 자체가 19~59ms라
봉우리를 만들지 못합니다. **없는 문제를 고치는 코드를 남기지 않기로 하고 2단 키를
구현하지 않았습니다.** 사용자가 늘어 창당 미스가 많아지거나 쿼리가 더 느려지면 다시 봅니다.
