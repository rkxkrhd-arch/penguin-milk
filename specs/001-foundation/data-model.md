# Data Model: 펭귄밀크 1차 MVP (001-foundation)

**Branch**: `001-foundation` | **Date**: 2026-08-28 | **Spec**: [spec.md](spec.md) FR-027 · Key Entities

**물리 스키마의 진실은 [`schema.sql`](schema.sql)이다.** 이 문서는 그 스키마를 읽는 법과 결정 근거다. 둘이 어긋나면 `schema.sql`이 맞고 이 문서를 고친다.

원천: 001 Key Entities(23개 — TopicCompany 포함) + 003 Order 비용 컬럼 + 004 Order 채점 컬럼 + Cushion `arch/architecture.md §6`(TS 의사코드) + `arch/infra.md §4`(인덱스 12개). 002·005·006·007이 요구하되 001에 명시되지 않은 것은 **§6 정정 후보**에 모았다.

## 1. 규약

| 항목 | 규약 |
| --- | --- |
| 테이블명 | 단수 snake_case. 예약어 충돌 둘만 복수 — `users`, `orders` |
| PK | 단일 엔티티 `BIGINT IDENTITY`. 관계·시계열은 자연키 복합 PK |
| 원화 금액 | `BIGINT` 원 단위 정수. 사사오입은 쓰는 쪽(003 FR-025)이 하고 저장은 정수만 |
| 종목 통화 가격 | `NUMERIC(18,4)` — 평단·평균 환율은 소수 유지, 표시만 반올림(003 Assumptions) |
| 환율 | `NUMERIC(12,4)`. 국내 종목은 `1` |
| 비율·수익률 | 소수(`0.0412` = 4.12%). API에서는 `*Pct` 필드가 % 단위로 변환 |
| 시각·날짜 | `TIMESTAMPTZ` / `DATE`. 서머타임은 타입이 흡수 — 별도 오프셋 컬럼 없음 |
| 열거값 | `TEXT + CHECK`. `CREATE TYPE` 없음(값 추가가 `ALTER` 한 줄) |
| 삭제 | 사용자 귀속 데이터는 `ON DELETE CASCADE`(001 FR-009). 참조 데이터(`company`, `keyword`)는 RESTRICT |
| 파생 값 | 저장하지 않는다. 유일한 예외는 뷰 `industry_metric_avg` |

## 2. ERD

```mermaid
erDiagram
    users ||--o{ wallet : "소유"
    users ||--o{ rival : "등록한"
    users ||--o{ rival : "등록된"
    users ||--o{ orders : ""
    users ||--o{ ranking_snapshot : ""
    wallet ||--o{ position : ""
    wallet ||--o{ orders : ""
    company ||--o{ position : ""
    company ||--o{ orders : ""
    company ||--o{ daily_price : ""
    company ||--o{ topic_company : ""
    company ||--o| financial_snapshot : ""
    company ||--o{ financial_fact : ""
    company ||--o{ keyword_alias : "종목 별칭"
    topic ||--o{ topic_company : ""
    topic ||--o{ topic_article : ""
    topic ||--o{ topic_keyword : ""
    keyword ||--o{ topic_keyword : ""
    keyword ||--o{ keyword_alias : "정규화"
    keyword ||--o{ keyword_related : ""
    keyword ||--o{ keyword_related : "related"
    keyword ||--o{ keyword_daily : ""

    users {
        bigint id PK
        text google_sub UK
        text nickname UK
        timestamptz created_at
    }
    rival {
        bigint user_id PK,FK
        bigint rival_user_id PK,FK
        timestamptz added_at
    }
    wallet {
        bigint id PK
        bigint user_id FK
        text kind
        text run_id
        bigint cash_krw
        timestamptz seeded_at
    }
    position {
        bigint wallet_id PK,FK
        bigint company_id PK,FK
        int qty
        numeric avg_price_local
        numeric avg_fx_rate
    }
    orders {
        bigint id PK
        uuid client_order_id UK
        bigint user_id FK
        bigint wallet_id FK
        bigint company_id FK
        text side
        int qty
        numeric price_local
        numeric fx_rate
        bigint amount_krw
        bigint fee_krw
        bigint tax_krw
        timestamptz executed_at
        bool saw_news
        bool saw_chart
        bool saw_volume
        bool saw_fin
        timestamptz scored_at
        numeric score_close_local
        numeric score_return
    }
    company {
        bigint id PK
        text market
        text code
        text name
        text industry
        text currency
    }
    daily_price {
        bigint company_id PK,FK
        date trade_date PK
        numeric close_local
        bigint volume
    }
    fx_rate {
        timestamptz as_of PK
        numeric rate
        text source
    }
    market_calendar {
        text market PK
        date cal_date PK
        bool is_trading_day
        timestamptz open_at
        timestamptz close_at
    }
    macro_daily {
        text variable PK
        date obs_date PK
        numeric value
        numeric change_pct
    }
    topic {
        bigint id PK
        text cluster_id
        char country_code
        date occurred_on
        text industry
        text direction
        text impact
        numeric confidence
        text title
        text summary
        text prompt_version
        timestamptz generated_at
    }
    topic_company {
        bigint topic_id PK,FK
        bigint company_id PK,FK
        date occurred_on
    }
    topic_article {
        bigint id PK
        bigint topic_id FK
        text article_key
        text title
        text source
        char source_country
        timestamptz published_at
        numeric tone
        text url
    }
    keyword {
        bigint id PK
        text term
        text lang
        text term_jamo
        date first_seen_on
        int doc_freq
    }
    keyword_alias {
        text alias PK
        bigint keyword_id FK
        bigint company_id FK
    }
    topic_keyword {
        bigint topic_id PK,FK
        bigint keyword_id PK,FK
        numeric weight
    }
    keyword_related {
        bigint keyword_id PK,FK
        bigint related_keyword_id PK,FK
        numeric score
        smallint rank
    }
    keyword_daily {
        bigint keyword_id PK,FK
        date obs_date PK
        int doc_count
        numeric spike_ratio
    }
    keyword_blacklist {
        text term PK
        text reason
        timestamptz created_at
    }
    financial_fact {
        bigint id PK
        bigint company_id FK
        text metric
        text fiscal_period
        numeric value
        date disclosed_on
    }
    financial_snapshot {
        bigint company_id PK,FK
        numeric per
        numeric pbr
        numeric revenue_yoy
        numeric op_yoy
        numeric op_margin
        numeric debt_ratio
        smallint ocf_sign
        timestamptz updated_at
    }
    metric_help {
        text metric PK
        text what_is
        text what_to_look
        text caveat
    }
    ranking_snapshot {
        bigint id PK
        bigint user_id FK
        int rank
        bigint total_asset_krw
        numeric check_rate
        timestamptz captured_at
    }
```

## 3. 엔티티 → 테이블 대응과 결정

컬럼 정의·타입·제약은 `schema.sql`에 있다. 여기는 001 이름 ↔ 물리명과 **왜 그렇게 했는지**만.

### 유저 · 지갑 · 주문

| 001 | 테이블 | 결정 |
| --- | --- | --- |
| User | `users` | 행은 **닉네임 확정 시점**에 생긴다. 구글 인증만 마친 상태는 세션에만 있다(001 엣지 "닉네임 안 정하고 떠남" → 다음 로그인에 닉네임 화면부터). 닉네임 중복은 `lower()` 유니크 인덱스(FR-004 대소문자 무시) |
| Rival | `rival` | 양쪽 FK `CASCADE` — B 탈퇴 시 "A→B"도 지워진다(FR-009). 최대 20명은 앱 검사 |
| Wallet | `wallet` | `kind`·`run_id`를 1차부터(헌법 VI). `UNIQUE NULLS NOT DISTINCT (user_id, kind, run_id)` — PG15+ 문법으로 live 1개/사용자를 DB가 보장. `cash_krw >= 0` CHECK가 003 SC-007 |
| Position | `position` | 전량 매도 시 **행 삭제**(003 FR-014) → `qty > 0`. 평단·평균 환율은 비용 미포함(003 FR-013) |
| Order | `orders` | 001 기본 + 003 `fee_krw`·`tax_krw`(국내 증권거래세와 미국 SEC 수수료는 시장으로 구분되므로 한 컬럼) + 003 FR-008 `client_order_id UUID UNIQUE`(중복 체결 방지) + 004 `scored_at`·`score_close_local`·`score_return`(NULL = `채점 대기`). 총 출금액/총 입금액은 저장 안 함 — 항목별 사사오입 값에서 정확히 재계산된다 |

### 종목 · 시세 · 시장

| 001 | 테이블 | 결정 |
| --- | --- | --- |
| Company | `company` | `UNIQUE (market, code)`. 통화는 시장에서 파생되지만 001이 속성으로 명시해 컬럼 유지 + 일치 CHECK |
| PriceBar | `daily_price` | infra §4 이름 채택. `PK (company_id, trade_date)`가 `idx_price_date`를 대신한다(같은 컬럼·순서) |
| FxRate | `fx_rate` | 001은 "값 객체"라 했지만 초기 적재(001 Assumptions)·2차 `getUsdKrwRate(at?)`(헌법 VI)에 이력이 필요해 테이블로. **`stale`은 컬럼이 아니다** — 읽는 시점에 `as_of` 나이로 판정. 서빙은 Redis `fx:usdkrw:last`가 앞단 |
| MarketCalendar | `market_calendar` | `open_at`·`close_at`은 `TIMESTAMPTZ` — 서머타임 반영 시각을 007이 그대로 넣는다 |
| MacroDaily | `macro_daily` | 변수 4종 CHECK |

### 토픽 · 키워드

| 001 | 테이블 | 결정 |
| --- | --- | --- |
| Topic | `topic` | `cluster_id`가 재실행 시 제목 보존 키(007 FR-014·018). 라벨 4필드(`industry`·`direction`·`impact`·`confidence`)는 **전부 NULL 또는 전부 NOT NULL** — 라벨 없는 군집은 저장되되 미노출(007 FR-014). `title NULL` = 폴백(005 FR-015 대표 키워드 나열은 화면 파생). **다중 업종 라벨**(007 엣지)은 같은 `cluster_id`로 행 복수 — 005 "업종당 카드 1장"과 자연히 맞는다. `topic_keyword`·`topic_article`이 복제되지만 일 30건 규모에서 문제 없음 |
| — | `topic_company` | **001에 없음**(§6-1). infra §4 `idx_topic_company`, 002 FR-017 "직접 영향 대상", 005 FR-016 영향 종목 칩이 요구. `occurred_on` 비정규화는 infra 인덱스와 글자 그대로 맞추기 위함 |
| TopicArticle | `topic_article` | 본문 컬럼 없음(005 FR-013). `article_key` = 정규화 URL(007 FR-005). `source_country`는 **001에 없음**(§6-2) — 005 FR-012 발행국별 그룹이 요구 |
| Keyword | `keyword` | `UNIQUE (term, lang)`. `term_jamo`는 **001에 없음**(§6-3) — 006 FR-002 ① 자모 단위 유사 매칭은 분해 표기 없이는 `pg_trgm`으로 못 한다. 007 배치가 채운다 |
| KeywordAlias | `keyword_alias` | `alias`가 PK(별칭 하나 → 대상 하나, 007 FR-011). `company_id`는 **001에 없음**(§6-4) — 006 FR-016 종목 바로가기가 별칭→종목 조회를 요구. 소문자 정규화 저장은 앱 규약 |
| TopicKeyword | `topic_keyword` | 상위 8개만(007 FR-008) |
| KeywordRelated | `keyword_related` | `rank 1..20`(007 FR-012) |
| KeywordDaily | `keyword_daily` | 기사 단위(007 clarify). `obs_date` 인덱스는 006 FR-009 급증 제안 스캔용 |
| KeywordBlacklist | `keyword_blacklist` | 사람이 쓴다 |

### 재무

| 001 | 테이블 | 결정 |
| --- | --- | --- |
| FinancialFact | `financial_fact` | `idx_fact_disclosed` — 1차 미사용, 2차 as-of용(infra §4) |
| Snapshot | `financial_snapshot` | 결손 = `NULL`, 0 금지(007 FR-021·SC-010). `ocf_sign ∈ {-1, 1}` |
| (업종 평균) | 뷰 `industry_metric_avg` | 유일하게 "저장"되는 파생 값이지만 뷰라 저장이 아니다. 자료 있는 종목만·OCF는 양수 비율(007 FR-022). **PER은 흑자만 평균** — 002가 음수 PER을 `적자`·판단 불가로 다루므로 평균에 넣으면 의미가 깨진다(문서에 없어 정한 값, 오너 확인) |
| MetricHelp | `metric_help` | `caveat`("다만") `NOT NULL` + 비어있음 금지 — 헌법 II를 DB가 지킨다. 7행 시드는 사람이 쓴다(이 MR에 없음) |

### 랭킹

| 001 | 테이블 | 결정 |
| --- | --- | --- |
| RankingSnap | `ranking_snapshot` | infra §4 이름 채택. `check_rate NULL` = 주문 0건 `—`. `(user_id, captured_at)` 인덱스는 004 FR-022 MDD("일별 스냅샷 기준")와 FR-009 복원용 |

## 4. 인덱스 — infra §4 대조

| infra §4 | 상태 |
| --- | --- |
| `idx_keyword_term_trgm` | 그대로 + `idx_keyword_jamo_trgm` 추가 |
| `idx_topic_keyword_kid` | 그대로 |
| `idx_topic_occurred` | 그대로 (`occurred_at` → `occurred_on` DATE) |
| `idx_topic_country_ind` | 그대로 |
| `idx_price_date` | **PK가 대신** — 같은 컬럼·순서라 중복 인덱스 |
| `idx_topic_company` | 그대로 |
| `idx_order_user` / `idx_order_wallet` | 그대로 (`"order"` → `orders`) |
| `idx_ranksnap_time` | 그대로 + `idx_ranksnap_user` 추가 |
| `idx_fact_disclosed` | 그대로 |
| (추가) `idx_order_unscored` | 부분 인덱스 — t1-scoring이 미채점만 스캔 |
| (추가) `idx_keyword_daily_date` | 006 FR-009 |

파티셔닝 없음(infra §4). 규모: 토픽 3~5천, 일봉 ~2만, 사용자 수백.

## 5. DB에 없는 것

이 스펙 시리즈가 "엔티티 아님"으로 명시한 것. 포인터만 둔다 — 값을 복사하지 않는다(헌법 추가 제약, Cushion README 규칙).

| 무엇 | 어디에 | 근거 |
| --- | --- | --- |
| 현재가 `price:{mkt}:{code}`, 환율 최신값 `fx:usdkrw:last`, 랭킹 `ranking:live` ZSET, 세션 | Redis — 키 10종·TTL은 `arch/infra.md §5` | 001 FR-028 ③, 004 FR-006, 008 FR-010 |
| 주문·수집 메시지 채널 5개 | Kafka — `arch/infra.md §3` | 008 FR-006 |
| 컷인 조건→이미지 8개, 수수료율·세율, 시장 기본 정보 3줄, 시드 ₩10,000,000 | 상수 — `spec/plan.md §14` | 헌법 V, 003 FR-017·027 |
| 매핑 사전 6종, 매체 필터 목록, 프롬프트 | 버전 관리 파일 | 007 FR-003·011·019 |
| 백필 파티션 완료 표시 | HDFS/Parquet 파티션 마커 | 007 FR-025 |
| 품질 지표(노이즈 비율·커버리지 등) | Prometheus/Grafana | 007 FR-030, 008 FR-018 |
| 확인 정보 열람 이벤트 | 없음 — `orders.saw_*` 4컬럼이 전부 | 헌법 V, 003 FR-007 |

## 6. 001 spec.md 정정 후보 — ✅ 반영됨 (S15P21E103-101, 2026-08-28)

FR-027: "변경은 이 스펙의 수정으로만 한다." 아래는 002~007이 요구하는데 001 Key Entities에 없어 **이 스키마가 먼저 반영**했던 것이다. `S15P21E103-101`(2026-08-28)에서 001 spec.md Key Entities에 전부 반영됐다 — 스펙 ↔ 스키마 일치.

1. **TopicCompany 엔티티 추가** — 토픽 ↔ 직접 영향 종목. infra §4·002 FR-017·005 FR-016.
2. **TopicArticle에 발행국 속성** — 005 FR-012 발행국별 기사 그룹.
3. **Keyword에 자모 표기 속성** — 006 FR-002 ① 자모 유사 매칭.
4. **KeywordAlias → 종목 연결(선택)** — 006 FR-016 종목 바로가기.
5. **Order에 중복 방지 식별자** — 003 FR-008.
6. **Topic 업종 다중 라벨 해석** — 007 엣지 "두 업종에 걸림" = 같은 군집 식별자의 토픽 행 복수. 001 문구에 한 줄.
7. **이름 정정** — `arch/architecture.md §6`·`arch/infra.md §4`: PriceBar→`daily_price`, RankingSnap→`ranking_snapshot`, Snapshot→`financial_snapshot`, `"order"`→`orders`, User→`users`.

## 7. 검증

- **문법**: `pglast`(libpg_query, PG16 문법)로 `schema.sql` 파싱 — 이 MR에서 통과 확인. 실제 적용은 `docker compose --profile core up` 후 `psql -f specs/001-foundation/schema.sql`.
- **ERDCloud**: `schema.sql`을 `가져오기`에 붙인다. 방언을 못 받으면 `IDENTITY`→`AUTO_INCREMENT`, `TIMESTAMPTZ`→`DATETIME`, `NULLS NOT DISTINCT`·부분 인덱스·뷰 제거한 MySQL 변환본을 쓴다(구조는 동일).
