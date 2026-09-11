# Data Model: 펭귄밀크 데이터 파이프라인 (007-pipeline)

**Date**: 2026-08-31 | **Spec**: [spec.md](spec.md) Key Entities

**새 테이블은 없다.** 007은 001 스키마([`../001-foundation/schema.sql`](../001-foundation/schema.sql))의 **생산자**다(스펙 Key Entities). 이 문서는 (1) 어느 단계가 어느 테이블·키를 쓰는가, (2) DB 밖 자산(Parquet·파일·메트릭)의 형태를 정한다. 새 컬럼이 필요해지면 001 spec → data-model → schema.sql 순서의 정정 MR이 먼저다(헌법 V·I).

## 1. 단계 → 저장소 쓰기 매핑

| 단계 (실행 주체) | 입력 | 쓰기 | 멱등 키 (R13) |
| --- | --- | --- | --- |
| 상시 수집기 4종 — `collector-news-gdelt`·`collector-news-rss`·`collector-price`·`collector-fx` (데몬별 컨테이너, 008 T054) | GDELT·RSS·KIS·수출입은행 | Kafka `ingest.news`·`ingest.price.us/kr`·`ingest.fx` | 오프셋 기록(FR-027 — GDELT는 처리한 파일명, RSS는 피드별 ETag. 둘 다 공유 `./data/collector-state`에 남아 배포를 넘어 이어진다), URL·시각 자연키는 하류에서 |
| collector-batch | EDGAR·DART·매크로·캘린더·일봉 | `financial_fact`(insert) · `macro_daily`·`market_calendar`·`daily_price`(upsert) | 자연키 PK |
| 스트림 잡 stream-realtime (`jobs/`, spark-client → YARN 제출) | `ingest.price.*`·`ingest.fx` + `wallet`·`position`(읽기) | Redis `price:{mkt}:{code}`(300s — 갱신 주기 `루프+60초`보다 길어야 한다, 2026-09-09 정정) · `fx_rate`(insert, `as_of` PK) · **총 평가자산 재계산 → `ranking:live` ZSET**(산식 001 FR-026, 환율은 `fx:usdkrw:last` 읽기 전용 — 헌법 III, 008 담당 합의 2026-08-31) | `as_of`·최신값 덮어쓰기 |
| Spark ETL (`jobs/`) | `ingest.news` 누적 + 필터 파일 | HDFS `raw/news` Parquet — 매체 필터·URL 정규화 병합(FR-003·005)·거래일 귀속(FR-004) | 파티션 overwrite + `_SUCCESS` |
| Spark 재무 정규화 (`jobs/`) | `financial_fact` + 태그 사전 | `financial_snapshot`(upsert, 결손 NULL) — 뷰 `industry_metric_avg`는 자동 | `company_id` PK |
| ai-batch ①~④ | `raw/news` + 사전 6종 + `macro_daily` | HDFS `emb`·`topics` Parquet → PostgreSQL `topic`·`topic_article`·`topic_company`·`keyword`·`keyword_alias`·`topic_keyword`·`keyword_related`·`keyword_daily` | `cluster_id` 기반 upsert(아래 §2) |
| report-generate ⑤ | `topics` Parquet(라벨 있는 군집) + 프롬프트 | `topic.title`·`summary`·`prompt_version`·`generated_at` UPDATE | `title IS NOT NULL`이면 불변(FR-018) |
| quality | 배치 산출물 전체 | Prometheus 메트릭(§4) — DB 쓰기 없음 | — |

읽기 전용 소비: `keyword_blacklist`(FR-013, 사람이 쓴다) · `company`(사전 검증·매핑) · `wallet`·`position`(스트림 잡 재계산 입력 — 007은 이 두 테이블에 쓰지 않는다).

## 2. PostgreSQL 쓰기 규약 (001 스키마 위에서)

- **`topic`** — upsert 키 `(cluster_id, industry)` — 001 스키마의 실제 유니크 제약 `UNIQUE NULLS NOT DISTINCT (cluster_id, industry)`와 일치(cluster_id가 국가·날짜를 함축하므로 4컬럼 키 불필요, NULLS NOT DISTINCT라 라벨 없는 행도 중복 불가). 다중 업종 = 같은 `cluster_id` 행 복수(001 결정). 라벨 4필드(`industry`·`direction`·`impact`·`confidence`)는 전부 NULL(라벨 없음, 미노출) 또는 전부 NOT NULL. `impact` = `직접`/`간접`. `title NULL` = 폴백 표시(화면 파생). 정식 제목이 있으면 재실행이 건드리지 않는다(SC-012). 재적재 시 같은 `(country_code, occurred_on)`에서 이번 실행의 `cluster_id` 집합에 없는 행은 적재 트랜잭션 안에서 삭제(자식은 FK CASCADE) — 동일 입력 재실행은 집합이 같아 삭제 0건(S15P21E103-130).
- **`topic_article`** — `article_key` = 정규화 URL(FR-005). `tone`은 GDELT 톤(RSS 기사는 NULL — 섞지 않는다, FR-001). `source_country` = 발행국.
- **`keyword`** — `(term, lang)` 유니크 upsert. `term_jamo`는 001 자모 계약(R10)으로 채움. `doc_freq` 누적.
- **`keyword_alias`** — 정규화 사전·별칭 사전에서 적재. `alias` PK(하나의 별칭 → 하나의 대상, FR-011). `company_id`는 종목 별칭만.
- **`topic_keyword`** — 군집당 상위 8개(FR-008), `weight` = c-TF-IDF 점수.
- **`keyword_related`** — 배치마다 **전량 재계산 후 교체**(FR-012 — 누적 아님). `rank 1..20`, 토픽 5건 미만 키워드 제외.
- **`keyword_daily`** — `(keyword_id, obs_date)` upsert. `doc_count` = 후보로 뽑힌 **기사 수**(clarify — 토픽 수 아님). `spike_ratio`는 006 급증 제안용.
- **`financial_snapshot`** — 결손 지표 NULL, 0 금지(SC-010). `financial_fact`는 insert-only(이전 공시 보존, 2차 as-of). `fiscal_period` 라벨은 **달력 기준**이다 — 규약은 [contracts/dictionaries.md](contracts/dictionaries.md) "회계기간 라벨" 절(T070).
- **`fx_rate`** — insert-only. stale 판정·캐시는 001 FxGate — 007은 행만 추가한다.

## 3. DB 밖 자산

| 자산 | 위치 | 형식 계약 |
| --- | --- | --- |
| raw·중간 Parquet + 완료 마커 | HDFS `/warehouse/...` | [`contracts/parquet-layout.md`](contracts/parquet-layout.md) |
| 사전 6종 + 재무 태그 목록 | `ai/dictionaries/` (git) | [`contracts/dictionaries.md`](contracts/dictionaries.md) |
| 매체 필터 (RSS 화이트리스트·GDELT 도메인 블랙리스트) | `ai/filters/` (git) | 〃 |
| 프롬프트 (버전) | `ai/prompts/` (git) | [`contracts/llm-batch.md`](contracts/llm-batch.md) |
| 스트림 위치 | collector 상태 파일(마지막 GDELT 파일명·RSS 항목) + `stream_realtime` HDFS 체크포인트. 배치 ETL은 커밋 없이 보존 기간 전량 읽기 + 파티션 덮어쓰기 | FR-027 (T073) |
| 백필 완료 표시 | Parquet `_SUCCESS` (별도 테이블 없음) | parquet-layout.md |

## 4. 품질 지표 → Prometheus 메트릭 (FR-030, 008 Grafana 소비)

배치 라벨은 공통 `{country, date}`. 이름은 도메인 `토픽`과 Kafka를 구분(헌법 VIII).

**라벨에는 값의 종류만 둔다.** 건수처럼 실행마다 달라지는 숫자를 라벨 값으로 실으면
Prometheus가 push마다 새 시계열로 세어 끝없이 쌓인다 — 2026-09-10에
`pipeline_ingest_relevance_ratio`가 7일에 1,030개까지 늘어 있었다(S15P21E103-222).
건수는 값 자리에 두고, 분해가 필요하면 `reason`처럼 값의 집합이 닫힌 라벨을 쓴다.

| 지표 | 메트릭 | 목표 |
| --- | --- | --- |
| 노이즈 비율 | `pipeline_cluster_noise_ratio` | ≤ 0.30 |
| 군집당 문서 수 | `pipeline_cluster_doc_count`(histogram) | 5~50 |
| 블랙리스트 히트율 | `pipeline_keyword_blacklist_hit_ratio` | 하락 추세 |
| 근거 ID 검증 통과율 | `pipeline_llm_evidence_pass_ratio` | ≥ 0.95 |
| 매핑 확신 분포 | `pipeline_mapping_confidence`(histogram, `{impact}`) | — |
| 수집 관련성 통과율 | `pipeline_ingest_relevance_ratio`(`{source}`) | ★ 실측 후 |
| 게이트 판정별 기사 수 | `pipeline_ingest_gate_articles`(`{source, reason=direct\|macro\|none\|nocountry\|theme}`) | 관찰 |
| 업종 커버리지 (a) | `pipeline_industry_coverage_ratio`(`{path=direct\|indirect\|none}`) | ≈ 1.0 (게이트 후 불변식) |
| 업종 커버리지 (b) | `pipeline_country_industry_cell_ratio` | ★ 실측 후 |
| 업종명 잔존율 | `pipeline_industry_term_retention_ratio` | 관찰 |
| 제목-키워드 겹침률 | `pipeline_title_keyword_overlap_ratio` | 관찰 |
| 매체별 제외 개체명 | `pipeline_media_excluded_entities`(`{source}`) | 관찰 |
| 배치 소요·비용 | `pipeline_batch_duration_seconds` · `pipeline_llm_credits` | 1h · 백필 60,000 크레딧 |
| QA 위반(FR-029) | `pipeline_qa_violations`(`{check=schema\|null\|dup\|range}`) | 0 |

오매핑 건수·주 20건 검수(SC-004)는 사람 검수 기록 — 메트릭이 아니라 검수 문서(운영 런북, tasks에서).

**아직 방출하지 않는 지표 네 개.** 2026-09-11 기준으로 아래 넷은 `ai/common/metrics.py`에 이름만
있고 레포 어디에도 `emit` 지점이 없다. Prometheus 계열이 0개이므로 **대시보드에 올리지 않는다**
(S15P21E103-227에서 `data-quality.json`에서 걷어냈다). 방출을 구현하기 전에 이 표를 먼저 고친다.

| 지표 | 상태 |
| --- | --- |
| `pipeline_mapping_confidence` | `quality/metrics.py`의 `mapping_confidence_buckets`가 값을 이미 계산하지만 `batch/run.py`가 로그로만 남긴다. 값의 모양이 0~1 비율이 아니라 다섯 구간(`0.0-0.3`…`0.9-1.0`)의 **건수**라, 방출하려면 `{bucket}` 라벨과 건수용 패널이 함께 필요하다 — 이 표의 `(histogram, {impact})`도 실제 구현과 어긋난다 |
| `pipeline_keyword_blacklist_hit_ratio` | 계산하는 코드가 없다 |
| `pipeline_cluster_doc_count` | 계산하는 코드가 없다 |
| `pipeline_title_keyword_overlap_ratio` | 계산하는 코드가 없다 |
