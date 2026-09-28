# 3. DB 덤프 파일 최신본

| 항목 | 값 |
| --- | --- |
| 파일 | `exec/db/penguinmilk-20260928.sql.gz` (61.6 MB, 풀면 245 MB) |
| SHA-256 | `431785c872485b7744aede5f1fe98ef2ec033b471ea39595f87705affba6ef99` |
| 원본 | pm 운영 DB (`j15e103.p.ssafy.io`), 2026-09-28 14:05 KST `pg_dump` |
| 형식 | 평문 SQL (`pg_dump --no-owner --no-privileges`), gzip -9 |
| 서버 버전 | PostgreSQL 16.15 |
| 스키마 버전 | Flyway V10 (`flyway_schema_history` 포함) |
| 테이블 | 30개 (스키마 29 + `flyway_schema_history`) |

## 담긴 데이터 규모

| 표 | 행 수 | 내용 |
| --- | --- | --- |
| `topic` | 70,469 | 뉴스 토픽 (LLM 생성 제목·요약 포함) |
| `topic_article` | 392,784 | 토픽별 기사 |
| `topic_keyword` | 560,584 | 토픽 대표 키워드 |
| `keyword` / `keyword_daily` / `keyword_bigram` | 184,519 / 2,034,151 / 2,104,608 | 키워드 검색·급증 키워드 |
| `daily_price` | 116,083 | 종목 48개 일봉 |
| `fx_rate` / `macro_daily` / `market_calendar` | 2,499 / 4,189 / 8,148 | 환율·매크로·시장 캘린더 |
| `financial_fact` / `financial_snapshot` | 18,133 / 48 | 재무 |
| `company` | 48 | 종목 |
| `users` / `wallet` / `position` / `orders` | 15 / 61 / 60 / 723 | 사용자·지갑·포지션·주문 |
| `ranking_snapshot` | 7,177 | 랭킹 스냅샷 |
| `scenario_preset` / `replay_session` / `replay_week_metric` | 3 / 46 / 576 | 과거 모의투자 |

**개인정보 처리**: `users.google_sub`(Google 계정 식별자)는 `anon-<id>`로 바꿔 두었습니다. 닉네임과 주문·지갑은 그대로입니다.
그 밖의 표에는 개인 식별 정보가 없습니다. 복원한 DB에서 Google로 로그인하면 기존 사용자와 매칭되지 않고 새 사용자가 만들어집니다.

## 복원 절차

### A. docker compose로 새로 띄우는 경우 (권장)

```bash
git clone https://lab.ssafy.com/s15-bigdata-dist-sub1/S15P21E103.git && cd S15P21E103
cp .env.example .env

# 1) postgres만 먼저 띄웁니다
docker compose --profile core up -d postgres
until docker compose exec postgres pg_isready -U penguinmilk; do sleep 1; done

# 2) 덤프를 넣습니다 (약 1~2분)
gunzip -c exec/db/penguinmilk-20260928.sql.gz | docker compose exec -T postgres psql -q -v ON_ERROR_STOP=1 -U penguinmilk -d penguinmilk

# 3) 확인
docker compose exec postgres psql -U penguinmilk -d penguinmilk -c "select count(*) from topic"       # 70469
docker compose exec postgres psql -U penguinmilk -d penguinmilk -c "select version from flyway_schema_history order by installed_rank desc limit 1"   # 10

# 4) 나머지를 띄웁니다 — **반드시 seed 프로파일을 끕니다**
SPRING_PROFILES_ACTIVE=core docker compose --profile core up -d --build
```

⚠️ **4)에서 `SPRING_PROFILES_ACTIVE`를 `core`로 넘겨야 합니다.** `docker-compose.yml`의 로컬 기본값은 `core,seed`이고,
`seed`가 켜지면 Flyway가 `seed/R__*.sql`을 함께 적용하는데 이 여섯 파일은 모두 `TRUNCATE ... CASCADE`로 시작합니다.
복원한 토픽 7만 건이 목 30건으로 바뀝니다. `.env`에 `SPRING_PROFILES_ACTIVE=core`를 적어 두는 방법도 있지만
`docker-compose.yml`의 `environment`가 `.env`보다 우선하므로 위처럼 셸 변수로 넘기거나 `deploy/compose.pm.yml`을 겹쳐 씁니다:

```bash
docker compose -f docker-compose.yml -f deploy/compose.pm.yml --profile core up -d --build   # pm 오버레이가 core로 덮어씁니다
```

덤프에 `flyway_schema_history`가 들어 있으므로 백엔드가 뜰 때 Flyway는 V1~V10을 이미 적용된 것으로 보고 건너뜁니다.
`ddl-auto: validate`가 스키마를 대조하므로 덤프 버전과 코드 버전이 맞지 않으면 기동 시점에 바로 실패합니다(이 덤프는 `origin/main` `be08520`과 맞습니다).

### B. 이미 있는 PostgreSQL에 넣는 경우

```bash
createdb -U postgres penguinmilk
psql -U postgres -c "create role penguinmilk login password 'changeme'"
psql -U postgres -c "alter database penguinmilk owner to penguinmilk"
gunzip -c exec/db/penguinmilk-20260928.sql.gz | psql -v ON_ERROR_STOP=1 -U penguinmilk -d penguinmilk
```

`pg_trgm` 확장을 만드는 문장이 덤프에 들어 있으므로 복원 계정에 확장 생성 권한이 있어야 합니다(PostgreSQL 13+에서 `pg_trgm`은 trusted라 일반 소유자로도 됩니다).

### 복원 검증 기록

2026-09-28, pma 서버의 일회용 `postgres:16.15` 컨테이너에 위 절차 A의 2)로 넣었습니다.

- `ON_ERROR_STOP=1`로 끝까지 오류 0
- `topic` 70,469행, `users` 15행(`google_sub`는 `anon-1`…), `flyway_schema_history` 최신 버전 10

## Redis는 덤프하지 않았습니다

Redis에는 세션, 현재가 캐시(`price:*`), 환율 캐시(`fx:usdkrw`), 랭킹 ZSET(`ranking:live`)만 있고 전부 PostgreSQL이나 수집기에서 다시 만들어집니다.
`seed` 프로파일 없이 띄우면 `ranking:live`는 첫 채점 주기(10분)에 채워지고, 현재가는 `collector-price`가 없으면 비어 있어 주문 화면이 "시세 없음"을 보입니다.

## 운영 백업과의 관계

pm은 매일 03:30 KST에 `infra/backup/pg_backup.sh`로 custom 형식(`-Fc`) 백업을 `shared/data/backups/`에 7일 보관합니다.
이 문서의 덤프는 그 백업과 별개로 제출용으로 평문 SQL로 뽑은 것입니다. 운영 복구에는 `pg_restore`로 되돌리는 03:30 백업을 씁니다.
