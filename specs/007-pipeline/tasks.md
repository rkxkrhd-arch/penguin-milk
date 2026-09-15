# Tasks: 펭귄밀크 데이터 파이프라인 (007-pipeline)

**Input**: `/specs/007-pipeline/` — [spec.md](spec.md) · [plan.md](plan.md) · [research.md](research.md) · [data-model.md](data-model.md) · [contracts/](contracts/) · [quickstart.md](quickstart.md)

**Tests**: 포함 — 헌법 IX가 규칙 로직(매핑·확신식·멱등·오염 제외)의 테스트 선행을 요구한다. 각 스토리에서 테스트 태스크가 구현 태스크보다 앞이며, **먼저 실패하는 것을 확인한 뒤** 구현한다.

**Organization**: 스펙의 US1~US5 우선순위(P1·P1·P2·P2·P2) 그대로. 전제 — 실행 자원(컨테이너·Kafka·스케줄러)은 008 tasks가 만든다. 여기의 모든 실행은 `data` 프로파일 위에서다.

> **진행 상태** (2026-09-15): **80/83 완료.** 분모가 78에서 83으로 늘었다 — 후속 T079~T083이 등록됐다. 미완 3건(T053·T058·T060)은 전부 실데이터로 닫는 일이다. T060의 오픈 판정이 남은 것 중 유일한 ★이고, 무인 새벽 완주 한 번이 그 조건이다(T057 참조).
> 구현이 끝난 것 — Phase 1~5(US1·US2·US3) · US4 백필 · US5 품질 루프 · T059 사전 · T062 GDELT 아카이브 · T063 매크로 · **T048 커버리지 1차 실측 · T054 임베딩 모델 · T064 국가 판정 · T065 유가·금값 원천 · T067 GMS 전환 · T069 은행 매출 태그 · T070 기간 라벨 · T073 FR-027 정정 · T075 빈 파티션 · T076 레이트리밋 백오프**.
> dev 머지: `c9d5a20`(US1) · `9ad3408`(US2) · `61670fe`(US3) · !72(US4) · !73·!81(US5·사전·컨테이너) · !92·!93(T062·T063) · !95(고아 행 정리, S15P21E103-130) · !97(사전 검증) · !103(GDELT 실데이터 결함 4건 + T048) · !107(관련성 게이트) · **이미지 다이어트(S15P21E103-133, 인프라)** · !126(ECOS·T064·T065) · T067 GMS·gemini(dev 선반영) · **!177(T069·T070·T073) · !182(SC 대조표·T057 절차 초안) · !183(검수 시트) · !184(`quality.measure`) · !185(US5 로컬 리허설) · 2026-09-06 실경로 결함 5건(S15P21E103-15, 아래)**.
>
> **실데이터가 계획을 두 번 바꿨다.**
> ① T048 — 라벨 없음 93.8%의 원인이 매핑 실패가 아니라 무관한 입력이어서 **수집 관련성
> 게이트**(결정 A)를 넣고 3순위 폴백은 미채택 확정. FR-030의 행동 기준이 커버리지에서
> `pipeline_ingest_relevance_ratio`로 옮겨왔다.
> ② T063·T065 — 매크로 통계코드 3종 중 2종이 실재하지 않았고, 유가·금값에는 ECOS 일별
> 계열이 아예 없었다. `rate`도 기준금리로는 2σ 식이 이진값이 된다(400일 중 변동 2일).
> 지금은 rate=국고채3년(ECOS) · oil·gold=KIS ETF 일봉 · fx=수출입은행으로 **4변수 전부 일별**.
> 근거: [t048-coverage-measurement.md](t048-coverage-measurement.md).
>
> **실데이터 유입 (2026-09-06~07, 008 담당 pm 실측 — [`../008-platform/HANDOFF.md`](../008-platform/HANDOFF.md) §3·§8).**
> 수집기 4종(`collector-news-gdelt`·`collector-news-rss`·`collector-price`·`collector-fx`)이 서비스로 갈려 상주한다(008 T054). Kafka 오프셋 합 `ingest.news` 44,402 · `ingest.price.kr` 75,168 · `ingest.price.us` 75,009. **Phase 0 관통** — `gdelt_archive` → `etl_news` → `batch.run` 3일×5국(2026-08-26~28) → `report.run`. 이 경로는 그전까지 한 번도 실제로 돈 적이 없었고, 도달하자 결함 5건이 연달아 드러나 008 담당이 고쳤다: ETL 거래일 UDF가 date를 문자열로 못 넘김 · `spark-client`가 HDFS에 spark uid로 접속 · 이미지에 없는 `hdfs` CLI로 rename · pyarrow 쪽(`batch`·`report`)이 HDFS `raw/news`를 못 읽어 토픽 0건(`webhdfs://` 분기 추가, pm `WAREHOUSE_ROOT=webhdfs://…`) · LLM 제목이 40자 CHECK를 넘겨 국가 단위 롤백(`clamp_title`).
> 2026-09-07 체인(`pipeline-daily.sh`): ①②③ 통과(③은 `spark-client`에 psycopg가 없어 이틀 죽었다가 !197로 이미지 신설) · ④ `batch.run` kr 13토픽/10라벨 · us 140/92 · cn 5/4 · jp 0/0 · de 2/2 · ⑤ `report.run` 108요청 → LLM 성공 101·실패 7, titled kr 10·us 88·cn 3·de 2, 40자 초과 0. PG 누적 `topic` 1,291 · `topic_article` 8,632 · `keyword` 85 → 7,556(008 T060의 "키워드가 안 찬다" 의문 해소). 남은 008 결함 하나 — `pipeline-daily.sh`의 `COUNTRIES` 기본값이 대문자라 ④⑤가 파티션을 못 찾는다(MR !205, 머지 후 통짜 관통 1회로 008 T050 마감).
> **008이 발견해 007에 넘긴 후속(T075~T078로 등록, ⓐⓑ는 2026-09-07 수정 완료):** ⓐ `report.run`이 빈 파티션에 `FileNotFoundError` — 뉴스 없는 날 새벽 cron이 깨진다, `batch.run`처럼 "입력 없음"으로 넘겨야 · ⓑ GMS 레이트리밋 — 3일치 재실행에서 titled 72~96%, `LLM_CONCURRENCY` 인하/백오프 · ⓒ 노이즈 48%(3일치 실측, T068 입력) · ⓓ 90일 실발행 백필은 아직 안 함(007 범위) · ⓔ 외국어 제목·`summary` 길이는 T055 검수에서 · ⓕ ETL UDF 반환 타입 회귀 테스트를 `ai/tests`에 · ⓖ `collector-price` KIS `EGW00201` 초당 한도 백오프 — 주기·종목 수는 007 판단.
> 백필 규모는 하루치 드라이런으로 실측했다(2026-09-04) — **90일 ≈ 126GB 다운로드, 20Mbit/s 기준 ≈ 14시간**, 파일은 파싱 직후 삭제라 디스크는 동시에 ≤15MB. 상태 파일 재개는 강제 종료 후 재실행이 완주 값(5,568건)과 일치했다.
>
> | 태스크 | 준비된 것 | 남은 것 |
> | --- | --- | --- |
> | **T060 커버리지 2차·오픈 게이트 ★** | `python -m quality.measure --from --to` (!184) — PG 토픽 테이블에서 기간 지표 표 출력 | **90일 백필**(ⓓ). 3일치로는 게이트 판정 안 한다 |
> | T068 노이즈 목표치 재검토 | 같은 표에 `min_cluster_size` 2~5 노이즈(T054 수치 인용). 3일치 실측 48% | T060과 함께 판정 |
> | T055 실토픽 검수 · T066 국가 표본 검수 | 검수 시트 `review-guide.md §8` (!183) — 층화 추출 SQL 4문·판정 항목 4개·기록 양식 | **지금 시작 가능** — pm `topic` 1,291행. SQL 첫 실행이 곧 검증 |
> | T053 US5 통합 검증 | 로컬 리허설 **5/5 통과** (!185, `tests/test_us5_local.py`) | pm에서만 되는 것 2: Grafana 표시 · report-generate 사용량 지표 — 지금 확인 가능 |
> | T057 성능 실측 | 읽는 절차 `quickstart.md` "성능 실측 절차" (!182) | !205 머지 후 통짜 관통 1회의 로그·`pipeline_daily_duration_seconds` |
> | T058 SC 대조표 | `quickstart.md` "SC 대조표" (!182) — 12건 중 5건 값 채움 | 백필 후 7건 값 갱신 → MR 본문 |
> | T071 keyword_blacklist 시드 | `ai/filters/keyword_blacklist_seed.csv` 35행 | pm PostgreSQL 1회 적재 — 지금 가능 |
>
> 사전 6종 현황 — alias 161 · foreign_industry 128 · keyword_normalize 79 · sensitivity 14 ·
> **macro_keywords 69**(4변수 × ko·en·zh·ja·de — T048에서 한국어 전용의 대가가 드러났다) ·
> ticker_industry 48. T014 검증 통과로 마감(`pytest tests/test_dictionaries.py` 15 passed,
> 실물 파일을 읽는 5건 포함).
>
> 검증 상태: `pytest` **324 passed** + `-m integration` **14 passed**(로컬 `postgres:16.15`, 2026-09-04 !185 병합 시점) · `ruff` 0. 2026-09-06 결함 5건의 검증은 각 MR 본문(S15P21E103-15)에 있다.
> `data` 프로파일 컨테이너는 pm에서 빌드·상주하며 체인 ①~⑤를 실데이터로 돌았다(008 T050·T054, 2026-09-07) — "첫 이미지 빌드 미검증"은 닫혔다.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 병렬 가능(다른 파일·미완 태스크 의존 없음) / **[Story]**: US1~US5
- 경로 규약: Python 소스 `ai/`, Spark 잡 `jobs/`, 목 데이터 생성 `seed/pipeline/` (plan Project Structure)

## Phase 1: Setup

- [x] T001 plan 구조대로 디렉터리 생성 — `ai/{collector,batch,report,quality,backfill,common,dictionaries,filters,prompts,tests}`, `jobs/`, `seed/pipeline/`. requirements 분리: `ai/requirements.txt`(공통 — sentence-transformers·scikit-learn≥1.3·kiwipiepy·feedparser·pandas·pyarrow·kafka 클라이언트·prometheus-client)와 `ai/report/requirements.txt`(당시 +`anthropic` — 헌법 IV 빌드 강제. GMS 전환으로 SDK 불필요, T067)
- [x] T002 [P] `ai/pyproject.toml` — pytest·ruff 설정, `cd ai && pytest`가 인프라 없이 도는 마커 구분(unit / integration)
- [x] T003 [P] 설정 단일 지점 `ai/common/config.py` — 튜닝 파라미터 전부(직접 매핑 0.3 · min_conf 0.4 · 최소 군집 3(T054 실측 후 5→3) · 오염 70%/20건 · 확신식 k=2/N=20 · 후병합 임계 초기 0.95 · 대표 키워드 8) + 환경 변수 오버라이드. 코드 다른 곳에 리터럴 금지(헌법 추가 제약 준용)
- [x] T004 [P] 구조화 로깅 + Prometheus 메트릭 상수 `ai/common/metrics.py` — data-model.md §4의 메트릭 이름을 상수로 고정(현재 14종)

---

## Phase 2: Foundational (모든 스토리 선행)

**⚠️ 이 페이즈 완료 전에는 어떤 US도 시작하지 않는다.** 순수 함수는 테스트 → 구현 순서.

- [x] T005 [P] URL 정규화 테스트 `ai/tests/test_urlnorm.py` — 쿼리스트링·프래그먼트 제거, 스킴·호스트 소문자, 트레일링 슬래시 (FR-005 엣지: GDELT·RSS 중복 병합 케이스)
- [x] T006 URL 정규화 구현 `ai/common/urlnorm.py` (T005 통과)
- [x] T007 [P] 군집 식별자 테스트 `ai/tests/test_cluster_id.py` — 정렬 불변·구성 민감·재실행 동일 (research R7, SC-012)
- [x] T008 군집 식별자 구현 `ai/common/cluster_id.py` — `sha256(sorted article_keys)[:16]` (T007 통과)
- [x] T009 [P] 자모 분해 테스트 `ai/tests/test_jamo.py` — `specs/001-foundation/contracts/jamo-decomposition.md`의 테스트 벡터 그대로 (R10)
- [x] T010 자모 분해 구현 `ai/common/jamo.py` (T009 통과)
- [x] T011 [P] 파티션 IO 테스트 `ai/tests/test_partition_io.py` — `_SUCCESS` 스킵·임시경로+rename·overwrite·미완료 재처리 (contracts/parquet-layout.md)
- [x] T012 파티션 IO 구현 `ai/common/partition_io.py` (T011 통과)
- [x] T013 [P] 사전 로더·검증 테스트 `ai/tests/test_dictionaries.py` — 중복 별칭 거절·금지 그룹명(`sk`·`현대`·`삼성`·`gm`) 거절·정규화 순환 거절·coef 범위·위반 시 이전 버전 유지 (contracts/dictionaries.md)
- [x] T014 사전 로더·검증 구현 `ai/common/dictionaries.py` (T013 통과)
- [x] T015 사전·필터 초기 파일 — `ai/dictionaries/ticker_industry.csv`(48종목) · `macro_keywords.csv`(4변수 초기어) · `alias.csv`/`foreign_industry.csv`/`sensitivity.csv`/`keyword_normalize.csv`(헤더+시드 몇 행 — **완전 채움은 사람 조사 2~2.5일, 별도 진행**) · `ai/filters/rss_feeds.csv`(확정 6피드) · `gdelt_domain_blacklist.txt`
- [x] T016 [P] PG 쓰기 유틸 + 테스트 `ai/common/pg.py` · `ai/tests/test_pg_upsert.py` — data-model.md §2 규약: `topic` upsert 키·`title IS NOT NULL` 불변·라벨 4필드 전부-NULL/전부-NOT NULL·`keyword_related` 전량 교체 (로컬 PG 컨테이너, integration 마커)
- [x] T017 [P] Kafka 유틸 `ai/common/kafka.py` — 처리 완료 후 수동 오프셋 커밋(FR-027), 채널 이름 상수(`ingest.news` 등 — 항상 풀어쓰기, 헌법 VIII)
- [x] T018 [P] 목 데이터 생성기 `seed/pipeline/generate_mock.py` — 90일 × 5국 × 200~600건 기사(**시나리오 내장**: 오염 매체 72%·정규화 사전 대상 `semiconductor`·다중 업종 군집·엔비디아 19/42건) + 목 시세 + 목 공시 + 목 매크로(σ 워밍업용 20일 포함) + **목 `market_calendar`**(주말·공휴일 포함 90일+ — T026 거래일 귀속 엣지가 목으로 돌게, analyze M1)

**Checkpoint**: ✅ 달성 (dev 머지, MR !39) — 공통 유틸 pytest 통과

---

## Phase 3: User Story 1 — 매일 아침 오늘의 토픽 (P1) 🎯 MVP

**Goal**: 하루치 뉴스 → 필터·중복 제거 → 키워드 → 군집 → 대표 키워드 → 업종 매핑 → LLM 제목·요약 → `topic` 계열 테이블. 09:00 전 화면(005)에 최대 30건.

**Independent Test**: quickstart US1 — 하루치 목 기사로 1시간 내 완료, 토픽 ≤30, 라벨 토픽 전부 근거 기사 ≥1, 노이즈 ≤30%, 통과율 ≥95%, 재실행 멱등.

### Tests (선행 — 실패 확인 후 구현)

- [x] T019 [P] [US1] 매체 오염 제외 테스트 `ai/tests/test_contamination.py` — 72%/320건 검출·70%/20건 임계·하한 미달 매체 통과·다음 날 0회 복귀(전역 등록 없음) (FR-006, US1 시나리오 8)
- [x] T020 [P] [US1] 직접 매핑 테스트 `ai/tests/test_map_direct.py` — arch §4-4: NVDA/엔비디아/TSMC → 반도체·BYD(티커 없음)·Toyota 영문 키·비율 19/42=0.45 채택·0.3 미달 버림·판정은 군집 원문 기준(대표 키워드 무관, FR-009)
- [x] T021 [P] [US1] 간접 매핑 2σ 테스트 `ai/tests/test_map_indirect.py` — arch §4-4 전부: 3σ→cap 1.0·무변동→0건·키워드 1개+10%→매핑(사각지대 해소)·0.5σ 평범한 날→0건·σ≈0 동결 후 첫 변경→cap·방향 = 변동 부호×민감도 부호 (FR-010)
- [x] T022 [P] [US1] c-TF-IDF·후병합 테스트 `ai/tests/test_ctfidf.py` — 파티션 내 IDF·상위 8·가까운 중심 병합·다른 날짜/국가 비병합 (FR-007·008)
- [x] T023 [P] [US1] 근거 ID 검증·폴백 테스트 `ai/tests/test_evidence.py` — 부분집합 검증·재시도 1회·폴백 제목·폴백→정식 1회만 교체·custom_id 멱등 매칭 (FR-017·018, contracts/llm-batch.md)

### Implementation

- [x] T024 [P] [US1] GDELT 수집기 `ai/collector/news_gdelt.py` — GKG 2.1 15분 파일 폴링·주제 태그 1차 + 도메인 블랙리스트·마지막 파일명 오프셋(누락 자동 회수)·`ingest.news` 발행 (FR-001·003, R8)
- [x] T025 [P] [US1] RSS 수집기 `ai/collector/news_rss.py` — feedparser·조건부 GET·6피드 화이트리스트·제목/요약/시각만(본문·기자명 저장 금지) (FR-001)
- [x] T026 [US1] Spark ETL `jobs/etl_news.py` — `ingest.news` → 소스별 필터 → URL 정규화 병합(T006) → 거래일 귀속(`market_calendar`, FR-004) → 국가별 분기(T064 `country` 컬럼) → `raw/news` Parquet + `_SUCCESS` (contracts/parquet-layout.md 스키마, `entities` 원본 보존). **2026-09-03 정정** — `spark.read.jdbc(url=None, ...)` placeholder가 남아 있어 그대로 실행하면 첫 파티션에서 죽었다. `jdbc_options()`로 `PG_DSN`을 Spark JDBC 옵션으로 변환하고(접속 정보를 두 벌로 두지 않는다), `market_calendar`를 국가 루프 밖에서 한 번만 읽도록 고쳤다(왕복 5배 방지). ⚠️ **PySpark 잡은 여전히 한 번도 실행된 적이 없다** — 순수 로직만 `--selfcheck`로 검증된 상태다
- [x] T027 [US1] 키워드 후보 `ai/batch/keywords.py` — kiwipiepy 명사(한) + 불용어 제거(영) + 언어별 분절(중·일·독) + TF-IDF n-gram + 오염 제외 통과 개체명(T019 로직) + 블랙리스트 제외(FR-013) + 정규화 사전 경유(FR-011) **2026-09-03 실데이터 검증** — 대표 키워드에 잡음이 새던 근본 원인 셋을 고쳤다. (1) `_WORD_RE`가 ASCII 전용이라 라틴 확장 문자가 든 단어가 통째로 조각났다 (`Grünheide`→`gr`+`nheide`, `Europäischer`→`europ`+`ischer`, `Straße`→`stra`) — 독일어 파티션이 사실상 무의미했다. (2) 불용어를 n-gram 생성 **뒤에** 걸러서 원문에 붙어 있지도 않은 조합이 만들어졌다(`what we know about` → `what know`) — 이제 원문 인접 바이그램만 만들고 불용어가 낀 조합은 버린다. (3) 관측된 닫힌 품사만 `_STOPWORDS`에 보강(en 약 60 · de 약 30). 열린 품사(`know`·`stay`)는 코드가 아니라 블랙리스트의 일이다. 51군집 중 18개의 상위 키워드가 바뀌었다
- [x] T028 [US1] 임베딩 `ai/batch/embed.py` — `multilingual-e5-small`(R1 기본값)·시드 고정·`emb` Parquet(재계산 금지, FR-028)
- [x] T029 [US1] 군집 `ai/batch/cluster.py` — L2 정규화 + sklearn HDBSCAN(min 3 — T054 실측 후 5→3)·노이즈 버림·후병합·cluster_id(T008) (FR-007·014)
- [x] T030 [US1] 대표 키워드 `ai/batch/rep_keywords.py` — 자체 c-TF-IDF 상위 8(T022 통과). **입력 어휘 = T027 통과분(정규화·블랙리스트·오염 제외 후)** — 원문 토큰으로 계산하면 US1 시나리오 9(`semiconductor`→`반도체` 저장)가 깨진다 (FR-008, analyze M4)
- [x] T031 [US1] 업종 매핑 `ai/batch/mapping.py` — 직접(비율 0.3·군집 원문 기준) + 간접(2σ 확신식·`macro_daily` σ₂₀ as-of 산출)·다중 라벨·확신 미달 = 라벨 없음 (FR-009·010, T020·T021 통과)
- [x] T032 [US1] PG 적재 `ai/batch/persist.py` — `topic`(다중 업종 행 복수)·`topic_article`·`topic_company`·`keyword`(+`term_jamo` T010)·`keyword_alias`·`topic_keyword`·`keyword_daily`(기사 단위)·`keyword_related`(배치 재계산·상위 20·5건 미만 제외) — 전부 T016 규약 (FR-012·014)
- [x] T033 [US1] ai-batch 오케스트레이션 `ai/batch/run.py` — 파티션 루프(`--date`·`--country`)·`_SUCCESS` 스킵·`params_hash` 기록·단계 메트릭 (FR-026·027)
- [x] T034 [P] [US1] 프롬프트 v1 `ai/prompts/topic_report_v1.md` — 고정 프리픽스(지침·업종 6·국가 5·금지 사항 FR-016·출력 형식) ≥1,024토큰, 가변 요소 삽입 금지 (contracts/llm-batch.md)
- [x] T035 [US1] report-generate `ai/report/run.py` — Message Batches·`custom_id=report:{CC}:{date}:{cluster_id}`·구조화 출력 강제·4상태 처리·근거 ID 검증(T023)·폴백·`prompt_version` 기록·`cache_read_input_tokens` 검증(FR-019)·**목 LLM 모드**(quickstart·백필 검증용) (FR-015~020)
- [x] T036 [US1] US1 통합 검증 — quickstart US1 전체 실행: 목 하루치 → 지표 확인 → **같은 명령 재실행 → 토픽 수·cluster_id·기존 title 불변·LLM 재호출 0** (SC-001·002·003·008·012)

**Checkpoint**: ✅ 달성 (dev 머지 `c9d5a20`, MR !55) — 목 데이터 기준. 실모델·Spark·실 LLM은 `data` 프로파일 대기

---

## Phase 4: User Story 2 — 시세·환율 스트림 (P1)

**Goal**: 현재가(미 15분 지연·국내)·환율 고시가 Redis/DB로 들어오고, 갱신이 재계산 신호로 이어진다.

**Independent Test**: quickstart US2 — 목 시세 변경 → 30초 내 `price:*`·랭킹 반영, 수집기 재시작 시 유실·중복 0.

- [x] T061 [P] [US2] 재계산 산식 테스트 `ai/tests/test_valuation.py` — 총 평가자산 = 현금 + Σ(수량 × 현재가 × 환율)(001 FR-026 대조 벡터)·국내 환율 1·미국은 `fx:usdkrw:last` 값 사용(자체 환율 조회 없음)·현재가 갱신 = 보유자만/환율 갱신 = 전체 선별·랭킹 점수 = 지갑 총 평가자산 동일 환율(NF-01 대조 벡터) — **T040 선행**(헌법 IX 테스트 먼저, 돈 경로)
- [x] T037 [P] [US2] KIS 시세 수집기 `ai/collector/price_kis.py` — 토큰 24h 자동 재발급·초당 한도 지수 백오프·미국 15분 지연·**목 모드**(앱키 발급 전, D0 결정 8 — quickstart US2의 `collector.mock_price` 진입점 포함) → `ingest.price.us/kr` (FR-001·024) **실키 검증 완료 2026-09-03** (국내장 개장 중·미국장 마감 후). KR 005930 `price=253500`, US NVDA `224.41`(NAS), JPM `356.22`(NYS 폴스루) 정상. 고친 것 4건 — (1) **토큰 발급 한도(1분당 1회)로 실제 크래시했다**: 403을 토큰 만료로 오인해 폐기 후 0.5초 백오프로 즉시 재발급 → 무조건 또 403 → 예외가 그대로 튄다. 403은 백오프만, 토큰 폐기는 401만, 발급은 65초 대기 재시도. (2) `prdy_vrss`는 부호를 별도 필드로 주는 규약이라 `현재가 - 전일대비`가 **하락일에 뒤집힌다** → `stck_sdpr`(기준가)을 직접 쓴다. (3) `KIS_US_EXCHANGES` 환경변수를 `fetch_quote`(NAS 우선)와 `_overseas_exchanges`(AMS 우선)가 **같이 읽어** 설정 시 한쪽이 반드시 틀린 순서로 돌았다(T065 회귀) → 기본값 인자를 받는 한 함수로 통합. (4) 거래소 탐색 결과를 종목별로 캐시(폴링마다 3콜씩 태우던 것). **운영 주의**: 미국장 마감 후에도 `last`는 비지 않고 직전 종가가 온다 — `None`이 오면 장 시간이 아니라 종목·거래소 불일치다
- [x] T038 [P] [US2] 환율 수집기 `ai/collector/fx_koreaexim.py` — 영업일 11시 고시 + 실패 재시도 → `ingest.fx`. **환산 코드 금지 — 값 전달만**(헌법 III) (FR-001)
- [x] T039 [P] [US2] 배치 수집기 `ai/collector/batch_daily.py` — `market_calendar` 다음 1년(서머타임 반영 TIMESTAMPTZ)·`daily_price` 1~2년 일봉·`macro_daily` 4변수 upsert (FR-002, US2 시나리오 5·6)
- [x] T040 [US2] 스트림 잡 `jobs/stream_realtime.py` — `ingest.price.*` → Redis `price:{mkt}:{code}`(60s, **값 형식은 001 현재가 공유 계약 준수 — 가격 + 기준 시각(asOf)**, FR-024 "기준 시각이 드러난다") / `ingest.fx` → `fx_rate` insert / **총 평가자산 재계산 수행**(008 FR-008, 008 담당 합의 2026-08-31): 현재가 갱신 → 그 종목 보유자만, 환율 갱신 → 전체 — `wallet`·`position` 읽기, 산식 001 FR-026, **환율은 `fx:usdkrw:last` 읽기 전용(자체 조회·계산·캐시 금지 — 헌법 III, plan Constitution Check 해석 참조)** → `ranking:live` ZSET 갱신(004 소비). 5초 마이크로배치, 체크포인트는 **HDFS 경로**(008 Clarifications 2026-08-31 — Docker 볼륨 `streamckpt` 폐기). ⚠️ **돈 경로** — NF-01 게이트 대상, MR 리뷰어 2명(헌법 IX·워크플로), **T061 테스트 선행** (FR-023·024, analyze M2)
- [x] T041 [US2] US2 통합 검증 — quickstart US2: 목 시세 30초 반영·환율 행 추가·강제 재시작 후 오프셋 재개·중복 0 (SC-006, FR-027)

**Checkpoint**: ✅ 달성 (dev 머지 `9ad3408`, MR !44) — 산식·선별은 단위 검증. Kafka·Redis·Spark 실행은 미검증

---

## Phase 5: User Story 3 — 재무 지표 7종 (P2)

**Goal**: EDGAR·DART 공시 → 지표 7종 정규화 → 업종 평균. 결손은 NULL.

**Independent Test**: quickstart US3 — 목 공시 48종목 → 스냅샷 48행·0 채움 0건·업종 평균 6행.

- [x] T042 [P] [US3] 재무 태그 사전 채움 `ai/dictionaries/financial_tags.csv` — 지표 7종 × EDGAR us-gaap 우선순위 태그 + DART 계정과목 (R9, **조사 작업** — 48종목 실공시로 커버리지 확인)
- [x] T043 [P] [US3] 재무 수집기 `ai/collector/financial.py` — EDGAR companyfacts(UA 필수·10req/s)·OpenDART → `financial_fact` insert(회계기간·공시일 기록, 혼동 금지 — as-of 필터는 공시일) (FR-002·021). **DART 실키 검증 완료 2026-09-03** — 삼성전자(`00126380`) 2025FY 실호출: `extract_dart_facts`가 매출액 333.6조·영업이익 43.6조·당기순이익 45.2조·자산총계 566.9조를 정상 추출, `stockTotqySttus`의 `istc_totqy`(5,919,637,922)도 확인. "미검증 초안" 딱지를 뗀다. **남은 검증 항목**: 반기·3분기 보고서의 누적치 대 분기 단독치(`thstrm_add_amount` 대조), EDGAR 경로(`EDGAR_USER_AGENT`가 아직 `contact@example.com`) **EDGAR 실호출 검증 완료 2026-09-03** — SEC는 UA **문자열의 존재 여부만** 본다(`contact@example.com`도 `.invalid` 도메인도 200, 빈 UA·기본 urllib UA는 403). **치명적 버그 발견**: 기간 라벨을 `(month-1)//3+1` 달력 월 절단으로 만들어 52/53주 회계력 기업에서 깨졌다. 엔비디아(1월 결산)는 2026-01-25 마감 연간이 `2026FY`가 되어 **8월 공시 분기를 2월 공시가 이겼고, 스냅샷이 반년 묵은 값을 썼다**(`revenue_yoy` 0.6547 → 1.0585). 애플은 회계 3분기말 7/1과 연도말 9/30이 같은 `2023Q3`로 뭉쳐 **한 값이 조용히 버려졌다**. → 기간 말일을 가장 가까운 달력 분기말로 반올림(SEC가 일부 행에 주는 `frame` 필드와 정확히 일치: 7/1→`CY2023Q2I`, 2026-01-25→`CY2025`). 라벨 충돌 7건 → 0건. **원래 옳았던 것**: 서류의 `fy`를 안 믿고 `end` 기준으로 라벨한 판단 — 같은 2025-07-27 마감 분기가 `fy:2026`·`fy:2027` 두 서류에 실려 있어 `fy`를 믿었으면 1년 밀렸다
- [x] T044 [US3] 정규화 잡 `jobs/financial_normalize.py` — 태그 우선순위 첫 매칭·PER/PBR은 현재가 결합·**결손 NULL(0 금지)**·`financial_snapshot` upsert·이전 팩트 보존 (FR-021·022, SC-010)
- [x] T045 [US3] US3 통합 검증 — quickstart US3: 48행·`WHERE per=0 ...` 0건·`industry_metric_avg` 자료 있는 종목만·OCF 양수 비율

**Checkpoint**: ✅ 달성 (dev 머지 `61670fe`, MR !45) — EDGAR 태그 실 API 커버리지는 미확인

---

## Phase 6: User Story 4 — 미니 백필 3개월 (P2)

**Goal**: 직전 3개월 소급 생성, 중단 후 재개 가능, 1시간·$40 이내.

**Independent Test**: quickstart US4 — 90일 목 데이터, 강제 중단 → 재실행 → 완료 파티션 스킵·최종 결과 동일·중복 0.

- [x] T059 [P] [US4] **사전 6종 초안 (사람 조사 — 007 오너 주도)** ✅ 2026-09-02 — 별칭 7→148행(48종목 전부 커버)·해외기업 13→128행(6업종)·민감도 4→14칸(보수적, 10칸은 근거 없어 의도적 공백). GDELT 하루치(117,698건) 대조 검증 완료. T014 검증 통과로 마감(2026-09-02): `pytest tests/test_dictionaries.py` 15 passed — 실제 사전 파일을 읽는 테스트 5건 포함(48종목 별칭 커버·해외기업 6업종·계수 범위·소문자 정규화). **정밀화는 T048 실측 결과를 보고 한다** — 지금 감으로 더 채우면 실제와 다른 걸 튜닝하게 된다. 원 서술: — `alias.csv` 300~500엔트리 · `foreign_industry.csv` 50~100 · `sensitivity.csv` 24칸(근거 조사 포함) · `keyword_normalize.csv` 헤드 키워드 — 약 2~2.5일, **US1 코딩과 병행 가능·T048의 선행 조건**(크리티컬 패스). T014 검증 배치 통과가 완료 기준 (spec Assumptions, arch §4-5, analyze C2)
- [x] T046 [US4] 백필 진입점 `ai/backfill/run.py` — `--from/--to` 파티션 루프로 T033 재사용(새 로직 금지)·`_SUCCESS` 스킵·LLM 비용 카운터($40 가드·초과 시 중단) (FR-025·031 — 2차 10년 백필이 이 코드를 그대로 쓴다)
- [x] T047 [US4] 백필 검증 — quickstart US4: 90일 실행 중 강제 중단 → 재실행 → 토픽 수 동일·`cluster_id` 중복 0·1시간 이내 (SC-007)
- [x] T062 [P] [US4] GDELT 아카이브 다운로더 `ai/backfill/gdelt_archive.py` — 백필 **선행 수집 단계**(1시간 게이트 밖): masterfilelist 기반 90일 15분 파일(gkg+번역, ≈170GB) 스트리밍 다운로드 → 주제 태그·도메인 필터 후 `ingest.news` 경로로 — 마지막 파일명 오프셋 재개(T024 패턴 재사용), 필터 후 원본 폐기. **KR은 GDELT-only** — RSS 소급 불가 실측(피드 보관 120건 < 일 발행 151건), 주요 경제지 공백은 T048·T060 KR path=none으로 관찰 후 네이버 API 투입(FR-001 정정) 재논의 (S15P21E103-129 결정 1, FR-025)
- [x] T063 [P] [US2] 매크로 실데이터 연결 `ai/collector/batch_daily.py` — **ECOS**(한국은행) + **fx는 수출입은행 searchdate 소급 재사용**(일 1,000회 제한). `--days` 소급 upsert로 σ₂₀ 워밍업 자동. ✅ **2026-09-03 키 발급 후 실호출로 통계코드 확정** — 발급 전 추정값은 3종 중 2종이 존재하지 않는 코드였고 조용히 0건이었다: `rate`는 **기준금리가 아니라 국고채(3년) 817Y002/D/010200000**(기준금리는 400일 중 2일만 움직여 ADR-0002의 2σ 식이 이진값이 된다 — 임계 통과 0.5% vs 국고채 17.4%), `oil`·`gold`는 **월별**(902Y003/M/010102·040101 — ECOS 통계표 839개 중 일별은 7개뿐이고 국제상품가격은 월별이 최소 단위). 실측 확인: 간접 매핑이 2026-08-27 Δ−1.599%·σ1.016에서 반도체 확신 0.472로 발동 (S15P21E103-129 결정 2, FR-002)
- [x] T065 [US2] ★ **유가·금값 일별 원천 (007 오너)** ✅ 2026-09-03 — **KIS 해외 ETF 일봉 채택**(USO·GLD, 거래소 `AMS`). ECOS 국제상품가격은 월별이 최소 단위에 관측도 2개월 지연이라 `sensitivity.csv` 최대 계수인 `oil,oil=0.8`이 월 1회만 발동했다. EIA 무료 키는 금이 없고, stooq는 JS 챌린지로 서버 배치 불가(실측). ETF는 현물이 아니지만 우리가 쓰는 값은 절대가가 아니라 `change_pct`와 σ₂₀ 대비 크기(ADR-0002)라 추종 오차가 판정에 들어오지 않는다. `price_kis.fetch_overseas_daily`(1콜 100행 → `BYMD` 과거 페이징) 신설. **실측 200일**: 4변수 전부 일별 확보(rate 133 · oil 138 · gold 138 · fx 133행, 변동일 98~99%), 간접 매핑이 최근 8거래일 중 5일 발동(9/1 유가 Δ+5.46% → `oil` 확신 0.80, 8/24 금리 Δ−0.47% → 반도체·자동차 down 0.50)
- [x] T048 [US4] ★ **커버리지 1차 실측 (007 오너)** ✅ 2026-09-02 — 2026-09-01 GDELT 하루치(16슬롯 × 2스트림, 59,826행)를 Kafka·Spark·PG 없이 관통. **라벨 없음 93.8%**(kr 93.9 · us 93.2 · cn 94.2 · jp 93.8 · de 96.1). 행동 기준상 >50%지만 원인이 매핑 실패가 아니라 **입력이 6업종과 무관**(경제 필터 통과분 중 제목에 업종 단서 3.2%)이어서 **결정 A 채택 — 수집 관련성 게이트**, 3순위 폴백은 미채택 확정(오매핑 0 위반). 함께 발견한 수집 결함 4건(csv 한도·tone 컬럼·제목 미추출·`TAX_` 필터 무력화)도 수정. 측정·판정·검증 전문은 [t048-coverage-measurement.md](t048-coverage-measurement.md), 결정 기록은 spec Assumptions·Cushion `arch/ai-pipeline.md §8`. **남은 절반: 국가 판정 규칙 확정**(`source_country`가 아직 None, ETL 국가별 루프 미구현) (FR-030, US4 시나리오 5 전반)
- [x] T064 [US4] ★ **국가 판정 규칙 확정 (007 오너)** ✅ 2026-09-03 — **3단 폴백 채택**: ① 매핑된 종목의 시장 → ② 기사가 다루는 지역(GKG V1Locations 첫 위치, **FIPS** 코드) → ③ 매체 국적(원문 언어 → 도메인 TLD). 판정은 **수집 단계**(`batch/relevance.decide_country`)에서 한다 — 1순위인 시장은 매핑 결과라 ETL 시점에는 아직 없고, 게이트가 이미 `map_direct`를 부르므로 추가 비용이 0이다. 국가를 못 정한 기사는 지구본에 놓을 자리가 없어 `nocountry`로 거절한다. `jobs/etl_news.py`는 이제 `country` 컬럼으로 나누기만 한다(판정 규칙이 두 군데 있으면 반드시 어긋난다). `raw/news`에 `country` 컬럼 추가 — `source_country`(매체 국적)와 **다른 것**이다. **실측**(2026-09-01 8슬롯 × 2스트림, 30,429행): kr 6.4% · us 68.1% · cn 13.7% · jp 3.5% · de 8.3%, `nocountry` 0.1%. 판정 순위별로는 시장 58% · 지역 24% · 매체 18%
  <br>**2026-09-10 실측 — 이 규칙이 실제로 무엇을 결정하는지 처음 쟀다**([t064-country-measure-2026-09-10.md](t064-country-measure-2026-09-10.md), S15P21E103-206). Kafka 30,000건 중 통과 28,968건 기준: **③ 매체 국적이 53.3%를 결정**하고, kr 18,442건의 75%가 ③에서 나온다. ①은 48종목이 KR·US뿐이라 cn·jp·de를 **구조적으로 0건** 만들고, 그 셋을 채우는 유일한 경로인 ②는 7.7%뿐이다(GKG 위치 보유율 18%). jp는 182건(0.6%)으로 파티션이 사실상 비어 있다.
  <br>①과 ②가 둘 다 있는 2,610건에서 30.1%가 어긋난다. **그 30%를 오배정으로 읽지 않는다** — 미국 상장사의 중국 현지 뉴스는 ①(us)과 ②(cn)이 둘 다 말이 되고, 어느 쪽인지는 T064가 정한 적이 없다. 규칙을 고치기 전에 그 답을 먼저 정해야 한다. 실측이 짚은 가장 큰 지렛대는 **GKG 위치 보유율을 올리는 것**이다(첫 위치 하나만 보는 `parse_region`).
- [x] T066 [US4] 국가 판정 정확도 표본 검수 ✅ 2026-09-09 — **표본 20건 중 9건 오배정(45%)**. 결과·원인·개선 후보는 [t055-t066-review-2026-09-09.md](t055-t066-review-2026-09-09.md) §5, 개선은 **S15P21E103-206**으로 뗐다. 핵심은 3단 폴백의 1순위가 별칭 오염을 그대로 물려받는다는 것이다 — 터키 화재가 `KR:KT` 때문에, 슬로바키아 뉴스가 `KR:기아`·`KR:KT` 때문에 kr로 갔다. **업종 오매핑과 국가 오배정이 같은 뿌리**이고, 별칭 충돌이 닫히면 9건 중 2건은 자동 해소된다. 나머지 7건은 위치(첫 값 → 상위 N 다수결)·매체 국적 가중의 문제다. 원문 — T064 실측에서 오배정이 관측됐다: `rttnews.com`의 "Japanese Market Modestly Lower"가 V1Locations 첫 위치 때문에 `de`로 갔다. "첫 위치" 휴리스틱의 오차이며, 빈도와 개선 여지(상위 N개 위치 다수결 / 매체 국적 가중)를 T060 표본 20건 검수에 포함해 판단한다. 검수 시트(추출 SQL·판정 항목 ③·기록 양식)는 `review-guide.md §8`에 있다. 함께 볼 것 — GDELT가 태깅한 **본문 개체명**으로 게이트를 통과한 기사(제목만으로는 무관해 보이는 `minyu-net.com` 지역 라멘 기사): 본문을 안 보므로 오탐인지 실제 언급인지 표본 검수로만 갈린다
- [x] T060 [US4] ★ **커버리지 2차 산출 + 오픈 게이트 (007 오너)** ✅ 2026-09-10 — **판정: 조건부 오픈.** 근거와 SC 열둘 대조는 [t060-open-gate-2026-09-10.md](t060-open-gate-2026-09-10.md)에 있다. 통과 8 · 미달 3(SC-001 노출 시각 · SC-004 오매핑 5건 · SC-011 편재 개체명) · 미측정 1(SC-006, 서빙 소관). 미달 셋은 원인이 둘이고 둘 다 수정이 들어갔으나 재측정 전이다. 조건 둘 — `!277` 배포 뒤 20건 재검수, 무인 새벽 완주 1회 — 이 채워지면 오픈으로 바꾼다. 그 전까지 노출은 팀 내부까지. **산출은 2026-09-09에 끝났고 분모 결정도 내렸다. 남은 것은 오픈 가부 판정이며 T055·T057이 닫힌 뒤로 미룬다.**
  <br>**측정**(`quality.measure --from 2026-06-17 --to 2026-07-03`, 거래일 13일·3,336군집): 노이즈 **61.1%**(T068 임계 70% 안) · 업종명 잔존율 1.9% · 제목-키워드 겹침률 4.1% · 커버리지 direct 82.3%·indirect 3.3%·none 14.4% · **국가×업종 30셀 채움률 100%**(SC-011) · 비용 2,656 크레딧 · 근거 기사 0건 노출 토픽 **0건**(SC-003 후단) · 확신 임계 미달 노출 **0건**(SC-005, 경로별 임계 direct 0.3 / indirect 0.4로 판정).
  <br>**★ 분모 결정** — 제목 요청 2,856 = 붙음 2,656 + 전송실패 61 + 검증실패 139. 분모 후보가 셋이고 판정이 갈렸다: 전체 군집 3,336 → 79.6% · 라벨 군집 2,856 → 93.0% · **검증까지 간 응답 2,795 → 95.0%**. **세 번째를 채택**한다 — SC-003이 재는 것은 모델의 환각이지 GMS 레이트리밋이 아니고, 응답이 없던 61건은 검증할 대상이 아니다. spec SC-003에 정의를 못박았다. ⚠️ **여유가 0.03%p뿐이다.** 전송실패는 백필 대량 실행에서 몰렸고(us/06-17 한 파티션에 33건) 일일 배치에서는 0건이었다 — `LLM_CONCURRENCY` 인하는 백필 실행에만 환경변수로 적용하고 일일 기본값은 두는 것이 맞다.
  <br>**FR-028 백업 확인** — `pg_backup.sh`가 매일 03:30에 돌고 덤프 3일치를 확인했다(09-07·08·09). `pg_dump` 전체라 LLM 생성물(`topic.title`·`summary`)도 포함된다. 다만 **`snapshot-pipeline-tables.sh`는 cron에 없다**(0건) — 파이프라인 표 전용 스냅샷은 만들어져 있으나 스케줄되지 않았다(008 확인 필요). ⚠️ 09-09 덤프가 336KB로 전날의 1/4인데, 03:30이 06-17~07-03 토픽 적재 전이라 그렇다 — 내일 덤프 크기로 확인한다.
  <br>**오픈 판정을 미루는 이유**: 이 측정은 **백필 13일치**다. 실제 서비스는 일일 배치로 돌고 2026-09-09에 처음 정상 실행됐다(그것도 jp에서 죽어 수동 보완). T057 완주 확인(내일 새벽)과 T055 사람 검수 없이 오픈을 판정하는 것은 이르다. 원문 — 실데이터 백필 완료 후 같은 지표를 3개월치로 산출, 노이즈 비율·업종명 잔존율·제목-키워드 겹침률·근거 ID 통과율·비용과 함께 검토 — **이 검토 전에는 오픈하지 않는다.** 결과가 임계 조정(FR-007·009·010)·3순위 폴백 논의(스펙 변경)의 입력. FR-028 "LLM 생성물 백업"이 008 백업 잡에 실제 존재하는지 이 시점에 함께 확인 (US4 시나리오 5 후반, analyze C1) — **산출 도구 준비 완료(`quality.measure`)**: `python -m quality.measure --from --to`가 PG 토픽에서 같은 지표를 표 하나로 낸다(노이즈는 Parquet `noise_count`, min_cluster_size 스윕은 T054 인용)

**Checkpoint**: 데모 무기(마커·검색 3개월치) 확보 + 임계 튜닝의 입력 확보 + 오픈 가부 판정

---

## Phase 7: User Story 5 — 품질 측정·검수 루프 (P2)

**Goal**: 배치마다 지표가 대시보드에 남고, 사람 검수가 사전 수정으로 이어진다.

**Independent Test**: quickstart US5 — 블랙리스트 등록 → 다음 배치 소멸, 같은 시드 재실행 diff 0, 프롬프트 변경 시 기존 토픽 불변.

- [x] T049 [P] [US5] QA 검사 `ai/quality/qa.py` — 스키마·null·중복·범위 위반 검사, `pipeline_qa_violations{check}` (FR-029)
- [x] T050 [P] [US5] 품질 지표 `ai/quality/metrics.py` — data-model.md §4 13종 계산(커버리지 직접/간접/없음 국가별·업종명 잔존율·제목-키워드 겹침률·매체별 제외 수) (FR-030)
- [x] T051 [US5] 배치 훅 연결 — `ai/batch/run.py`·`ai/report/run.py` 종료 시 T049·T050 실행, Grafana(008)에서 보이는지 확인 (US5 시나리오 1·6)
- [x] T052 [US5] 주간 검수 런북 — Cushion `runbook/pipeline-review.md` 신설(`doc_put`): 샘플 20건 추출 방법·오매핑 판정 기준·사전/민감도 맵 수정 절차·검수 기록 양식 (SC-004, US5 시나리오 5)
- [x] T053 [US5] US5 통합 검증 ✅ 2026-09-10 — quickstart US5 5개 시나리오 전부(SC-008, FR-013·019·028). 로컬 리허설로 넷(블랙리스트·재현성·프롬프트 버전·QA 위반 방출), pm 실환경으로 나머지를 닫았다. 캐시 FR-019는 지표 삭제로 해당 없음.
  <br>**2026-09-09 pm 확인 — 나머지 두 항목이 둘 다 막혀 있었다.** pushgateway의 `report-generate` 그룹에 `push_time_seconds`만 있고 지표가 없었고(값 없이 라벨만 밀던 호출), `ai-batch` 그룹에는 `country="de"` 하나뿐이었다 — 그룹 키가 job뿐이라 5개국이 서로를 덮었다. 둘 다 고쳤다(S15P21E103-210).
  <br>**2026-09-10 확인 — 둘 다 열렸다.** Prometheus에 5개국이 계열로 남는다: `pipeline_qa_violations` 6계열(cn·de·jp·kr·us) · `pipeline_cluster_noise_ratio` 6계열 · `pipeline_industry_coverage_ratio` 7계열. Grafana `data-quality.json`·`pipeline.json`이 그 이름들을 참조하므로 패널이 값을 그린다.
  <br>**report-generate 사용량도 처음으로 나온다** — `pipeline_llm_credits` kr 11 · us 7(09-10) · cn 5(09-09), `pipeline_llm_evidence_pass_ratio` kr 0.909 · us 1.0 · cn 1.0. 이 통과율 지표는 선언만 되고 아무도 내지 않던 것이었다(SC-003의 지표다).
  <br>**kr 09-10의 0.909는 파티션 하나의 값이다**(11건 중 1건이 근거 ID 검증 실패). SC-003은 누적으로 재고 그 값은 95.0%다 — 파티션 단위 값을 게이트로 읽지 않는다.
- [x] T072 [US5] **로컬 PG 관통 검증** ✅ 2026-09-03 — Docker로 `postgres:16.15`(pm과 동일 버전)를 띄우고 001 `schema.sql`(24테이블)·48종목을 적재한 뒤 **실 GDELT 하루치로 관통**했다. Kafka·Spark만 우회하고(ETL과 같은 스키마·파티션 경로의 Parquet을 직접 생성) 게이트·임베딩·군집·매핑·PG적재·LLM은 전부 실제 코드다. `collector-batch` 실 매크로(ECOS·KIS·수출입은행) → `ai-batch` 5개국 → `report-generate` GMS 실호출 45토픽. 결과: `topic` 66행/51군집 · `topic_article` 456 · `topic_company` 97(NVDA 18 · CVX·XOM 11) · `keyword` 385 · `topic_keyword` 528. **여기서 결함 6건이 나왔다** — 상세는 커밋 메시지. `pytest -m integration` 8건도 처음 돌았다(확장 유무 두 조건 모두).

---

## Phase 8: Polish & 확정 대기 항목

- [x] T054 [P] 임베딩 모델 확정 ✅ 2026-09-03 — **e5-small 유지 확정**(research R1 기본값을 실측으로 확인). 2026-09-01 us 파티션 518건(관련성 게이트 통과분)으로 MiniLM-L12-v2와 대조: 처리량 e5 15.4 vs MiniLM 59.7 건/초(MiniLM 4배 빠름), 노이즈·군집 수는 거의 동일, **적중 업종 e5 6종 전부 vs MiniLM 5종**. 결정적 차이는 **다국어 병합** — 같은 사건(미국-베네수엘라 원유 합의)을 e5는 영어·스페인어 8건 한 군집으로 묶었고 MiniLM은 스페인어 4건을 따로 떼어 냈다. 5개국 뉴스를 다루는 파이프라인에서 그게 다국어 모델을 쓰는 이유다. 속도는 문제가 아니다(하루 4,400건 약 4.8분, 1시간 게이트에 여유). 함께 **`MIN_CLUSTER_SIZE` 5→3** — 5에서는 군집이 13개로 뭉쳐 3업종만 나왔다. 근거는 `ai/common/config.py` 주석·Cushion `arch/ai-pipeline.md §3`. 부수 발견: `ai/Dockerfile`이 CUDA torch를 끌어오고 있었다 — **인프라 담당이 독립적으로 먼저 고쳤고 그쪽이 낫다**(S15P21E103-133: 버전 핀 `torch==2.14.0` + `build-essential` 통째 제거 — kiwipiepy 0.23.2가 cp39-abi3 휠이라 컴파일 불필요. 이미지 10.6GB의 원인이었다). dev 버전을 채택했다
- [x] T073 [US1] ★ **FR-027 스트림 오프셋 — `consume_forever`가 죽은 코드다 (007 오너)** ✅ 2026-09-04 **(a) 채택** — `consume_forever` 삭제, FR-027·plan·data-model 문구를 실상(Spark 배치는 커밋 없이 보존 기간 전량 읽기 + 파티션 덮어쓰기, 상시 스트림은 체크포인트, 수집기는 상태 파일)에 맞게 정정. 비용 우려는 008 FR-006이 `ingest.news` 보존을 7일로 이미 묶어 두어 하루 재파싱량이 최대 7일치로 상한이 있다 — (b) 체크포인트 관리는 그 상한 아래에서 얻는 것이 없고, (c) 수집기 컨슈머 복귀는 Spark ETL을 버리는 재설계다. 008 data-model §2의 "수동 오프셋 커밋" 한 줄은 008 파일이라 손대지 않고 MR에서 알린다. 조사 기록 — `ai/common/kafka.py`의 `consume_forever`(처리 완료 후 수동 커밋)는 **호출자가 0이다**. 실제 Kafka 읽기는 `jobs/etl_news.py`의 Spark `read.format("kafka")` + `startingOffsets: earliest`라 **오프셋 커밋이 없고 매 실행이 토픽 전량을 재파싱한다.** 데이터는 틀리지 않는다(하류 `_SUCCESS` 파티션이 멱등을 잡는다) — 문제는 비용과 스펙 불일치다. 보존 기간이 길어지면 매일 그만큼을 다시 읽는다. 선택지 — (a) `consume_forever`를 지우고 FR-027의 "스트림은 위치를 기록"을 배치 파티션 멱등으로 재해석해 스펙을 정정, (b) Spark 쪽을 `startingOffsets`를 체크포인트로 관리하도록 바꾼다, (c) 수집기를 Kafka 소비 구조로 되돌린다. **브로커 없이는 검증 불가라 손대지 않았다** (2026-09-03 조사)
- [x] T074 [US2] `collector-batch`에 `KAFKA_BOOTSTRAP` 누락 ✅ 2026-09-03 — 환율 수집기(`collector.fx_koreaexim`)가 `ingest.fx`로 발행하는데 그 컨테이너에 브로커 주소 주입이 없어 빈 문자열로 돌았다. `ai-batch`에는 주입돼 있었는데 `batch/` 자체는 Kafka를 쓰지 않는다(그 이미지가 아카이브 백필도 돌려 필요하긴 하다) — 주입 대상이 한 칸씩 어긋나 있었다. 양쪽에 왜 필요한지 주석으로 못 박았다
- [x] T069 [US3] ★ **은행 종목 매출 태그 우선순위 (007 오너)** ✅ 2026-09-04 — 업종별 태그표 대신 `resolve_facts`의 선택 규칙을 **"priority 순서로 분기 행이 있는 첫 태그"**로 바꿨다(어디에도 분기가 없으면 원래 첫 매칭). 비은행은 1순위에 분기가 있어 결과 불변, JPM만 `RevenuesNetOfInterestExpense` 분기를 얻는다. CSV 형식·R9(태그 혼합 금지)는 그대로. 계약 문구 갱신(contracts/dictionaries.md). 조사 기록 — `financial_tags.csv`의 매출 1순위가 `us-gaap:Revenues`인데 JPM은 이 태그를 10-K에만 쓴다(연간 9행). 분기 매출은 `RevenuesNetOfInterestExpense`(149행)에 있는데 첫 매칭 규칙 때문에 도달하지 못해 **JPM은 분기 신선도가 없고 연간 기준 YoY(+2.75%)만 나온다**. 은행을 유니버스에 넣을 거면 태그 우선순위를 업종별로 갈라야 한다 (2026-09-03 EDGAR 실측)
- [x] T070 [US3] **회계기간 라벨 규약 명시** ✅ 2026-09-04 — 규약은 이미 contracts/dictionaries.md "회계기간 라벨은 달력 기준" 절에 있었다(2026-09-03). data-model의 `financial_fact` 행에서 그 절을 가리키게 했다. 조사 기록 — 라벨을 달력 분기 기준으로 정규화한 결과, 엔비디아가 "fiscal 2026"이라 부르는 연간(2026-01-25 마감)이 DB에는 `2025FY`로 들어간다. YoY·최신 판정은 전부 일관되고 SEC `frame`(`CY2025`)과도 같지만 사람이 DB를 직접 읽으면 헷갈린다. data-model 또는 contracts에 "기간 라벨은 달력 기준"을 명시할지 결정 (2026-09-03 EDGAR 실측)
- [x] T071 [US5] `keyword_blacklist` 시드 적재 ✅ 2026-09-09 — `filters/load_blacklist.py`로 넣었다(pm 3행 → 38행, 재실행 시 신규 0). 사람이 화면을 보다 직접 넣은 3행(`오늘`·`속보`·`사진`)은 시드에 없지만 지우지 않는다 — 그 판단이 조용히 사라진다. 001 스키마에 `lang` 컬럼이 없어 CSV의 `lang`은 `reason` 앞에 붙여 보존했다. `ai/filters/keyword_blacklist_seed.csv`(35행, 2026-09-01 실데이터 51군집·대표 키워드 408개에서 추출)를 `data` 프로파일 기동 후 DB `keyword_blacklist`에 넣는다. 분류: 언론사·통신사 12 · 기자명 2 · 날짜/금액 표현 8 · 타 언어 기능어 6 · 일반 동사 1 · GDELT 개체명 오인식 6. **의도적으로 뺀 것도 CSV에 근거와 함께 적혀 있다**(`la`=LA · `dow jones`=지수이자 통신사 등) — 블랙리스트는 넣기보다 빼기가 어려우므로 애매하면 뺐다
- [x] T068 [US5] ★ **노이즈 목표치 재검토 (007 오너)** ✅ 2026-09-09 — **(a)+(b) 채택.** 숫자를 `≤70%`로 현실화하고 지표의 성격을 "절대 품질 바"에서 **이상 감지**로 바꿨다. 근거는 네 독립 측정의 일치 — T054 스윕 최소값 38.6% · 동결 구간 81 파티션 38.8~68.1%(중앙값 56.3%) · 일일 배치 44~71%. 도달 불가한 값을 임계로 두면 81개 파티션이 전부 위반으로 찍혀 진짜 이상이 묻힌다. 강제 배정(c)은 FR-007과 오매핑 0 비대칭을 깨므로 기각. 반영: `ai/quality/qa.py::NOISE_TARGET` · spec SC-002·FR-030·Assumptions · `arch/ai-pipeline.md §8`. 노이즈가 높다는 것은 품질이 아니라 **유입량** 문제이고 해결책은 사전 확장이다(arch §8 "사전 확장이 커버리지 확장의 유일한 경로"). 원문 — arch §8의 `노이즈 ≤30%`가 **실데이터에서 도달 불가**다. T054 스윕(518건, e5-small): `min_cluster_size` 2→38.6% · 3→51.4% · 4→61.6% · 5→66.6%. 즉 최소값에서도 38.6%다. 실뉴스는 대부분 짝이 없는 단발 기사라 파라미터로 해결되지 않는다. 선택지 — (a) 목표치를 실측 기반으로 상향(예: ≤55% @ mcs=3), (b) 노이즈 정의를 "게이트 통과분 중"으로 바꿔 분모를 정정, (c) 후병합 임계(`MERGE_SIM_THRESHOLD` 0.95) 완화로 군집을 키움. T060 2차 산출 때 3개월치로 다시 보고 판정
- [x] T067 [US1] **LLM 공급자 GMS 전환** ✅ 2026-09-03 — 팀에 Anthropic 직접 키가 없고 SSAFY GMS 키만 있다. GMS는 크레딧 정산을 위해 Body 최상위 `model`을 요구해 **Message Batches를 프록시하지 못하고**(Batch는 `model`을 `requests[].params`에 중첩 → "Model not found", 최상위에 넣으면 Anthropic이 "Extra inputs are not permitted") **프롬프트 캐싱도 통과하지 못한다**(같은 프리픽스 연속 호출에도 `cache_read_input_tokens` 0). → 동기 호출 + 스레드 동시성(기본 6)으로 재구성, `cache_control` 제거, 예산을 달러에서 **크레딧**으로 전환(`--budget-credits` 기본 60,000), `pipeline_llm_cost_usd`→`pipeline_llm_credits`, `pipeline_llm_cache_read_tokens` 삭제, `ANTHROPIC_API_KEY`→`GMS_KEY`. SDK를 안 쓰게 되어(표준 라이브러리 POST) 헌법 IV의 "패키지 부재" 장치가 사라진 자리는 `tests/test_llm_isolation.py`가 메운다. 실 GDELT 6건 군집으로 관통 검증 — 근거 ID 부분집합 통과
- [x] T055 [P] LLM 티어 A/B (3주차) ✅ 2026-09-09 — **실토픽 20건 사람 검수 완료.** 결과는 [t055-t066-review-2026-09-09.md](t055-t066-review-2026-09-09.md). **제목 적절성 19/20 — SC-004의 4/5 기준 통과**(틀린 1건은 중국어 원문이 그대로 나온 것, 008 후속 ⓔ와 같은 건). **오매핑은 5건으로 SC-004(0건) 미달**이며 원인이 둘로 갈린다 — 별칭 충돌 2건(다른 담당 진행 중)과 **파티션 전역 편재 개체명 3건(신규, S15P21E103-205)**. 후자는 `huawei`가 중국 파티션 기사의 33%에 본문 개체명으로 붙어 `DIRECT_MIN_RATIO=0.3`이 변별력을 잃은 것이고, 매체 단위 오염 제외(FR-006)로는 못 막는다. ⚠️ **1차 판정 12건 중 7건은 검수 시트 결함이었다** — 시트가 `topic_company`(거래 종목)만 보여줘 열람 전용국의 `기업 → 업종` 직행(FR-009)이 "매핑 없음"으로 보였다. 다음 검수 전에 시트에 본문 개체명·사전 근거 열을 넣어야 같은 오판이 반복되지 않는다. 예비 A/B로 정한 티어(`gemini-2.5-flash-lite`)는 이 검수에서 뒤집을 근거가 없어 유지한다. 원문 — 주 20건 검수 절차 재사용, 제목 적절성 대조 → `arch/ai-pipeline.md §5-3`·§11 갱신 (R5). **예비 A/B는 2026-09-03에 끝났다**(실 GDELT 군집 4종 × 후보 7종): `gemini-2.5-flash-lite` 채택 — 토픽당 1 크레딧, haiku(16.8)의 1/17, 품질 차이 없음. 3개월 백필이 2,700 크레딧이라 **예산이 더는 티어를 강제하지 않는다.** 남은 일은 **실토픽 20건 사람 검수** — 특히 예비 A/B에서 드러난 사각지대(근거 ID 부분집합 검증이 "입력에 있으나 무관한 기사"는 못 거른다. `gpt-4.1-nano`가 감미료 기사로 반도체 시황을 지어내고도 검증을 통과했다)를 사람이 잡는지 확인한다. 검수 시트(층화 추출 SQL·판정 항목 ①②·기록 양식)는 `review-guide.md §8`에 있고, T066과 같은 표본 20건으로 한 번에 돌린다
- [x] T056 [P] arch 문서 정정 — `arch/ai-pipeline.md §5-4` custom_id를 cluster_id 기준으로(R6 발견), 완료된 §11 항목 체크 (`doc_put`)
- [x] T057 성능 실측 ✅ 2026-09-10 — **완주 총소요 440초와 845초.** 두 파티션을 5개국 실데이터로 관통했다. SC-001의 1시간 게이트 대비 **12%와 23%**다.
  <br>**단계별** (앞이 09-09/440초, 뒤가 09-10/845초): `calendar,macro` 64 / 70초 · `daily_price` 61 / 61초 · **`etl_news` 235 / 476초** · `financial_normalize` 12 / 9초 · `batch.run` 합계 58 / 214초 · `report.run` 10 / 15초.
  <br>**두 값이 두 배 가까이 벌어지는 이유는 ETL과 군집화의 입력량이다.** 09-10은 파티션 다섯을 전부 새로 썼고(09-09는 넷이 이미 `_SUCCESS`였다) 기사도 더 많았다. `batch.run`은 기사가 있는 국가에서만 시간을 쓴다 — 09-10의 kr 96초·us 47초에 견줘 토픽 0건인 cn·jp·de는 각 24초다. **게이트에 견주면 둘 다 여유가 크므로 튜닝 대상이 아니다.**
  <br>지배 단계는 두 번 다 ETL(53%·56%)이고 이유는 `startingOffsets: earliest`로 Kafka 전량을 매번 읽기 때문이다(§7). 보존 7일로 백필분이 빠지면 줄어든다.
  <br>**단, 무인 새벽 완주는 아직 못 봤다.** 이 440초는 손으로 건 낮 재실행이다. 2026-09-10 05:30 cron은 정시에 발화했고 `calendar,macro`·`daily_price`까지 정상이었으나, 05:32:21에 제출한 ETL이 `ACCEPTED`에서 **3시간 46분** 대기하다 09:17 배포에 체인이 끊겼다.
  <br>**원인은 파이프라인이 아니라 인프라다** — pm 노드 디스크가 90%를 넘어 NodeManager가 UNHEALTHY로 빠졌고(도커 이미지 277GB 누적), 클러스터가 pma 1노드(1 vcore)로 줄었으며, 그 유일한 슬롯을 `stream-realtime`이 점유했다. 도커 정리로 디스크를 93%→21%로 내리자 노드가 스스로 복귀했고(09:19:59) 대기하던 ETL이 즉시 실행됐다.
  <br>**측정으로는 이 태스크를 닫는다.** 무인 콜드 완주 확인은 T060 오픈 판정의 조건으로 넘긴다 — 성능 수치가 아니라 운영 안정성의 문제이고, 위 사슬을 막을 세 가지(디스크 임계 알림·배포가 실행 중 체인을 끊는 것·ETL이 `ACCEPTED`로 무한 대기해도 실패로 안 잡히는 것)가 아직 없다.
- [x] T075 [US1] **`report.run`이 없는 파티션에 예외를 던진다** ✅ 2026-09-07 — 뉴스 없는 날(공휴일)이면 `topics` 파티션이 없고, `read_topics_parquet`이 `FileNotFoundError`로 죽어 새벽 체인 ⑤단계가 끊긴다. `batch.run`은 같은 상황을 "입력 없음"으로 넘어간다. **`batch/persist.py`의 두 읽기 함수에 `_SUCCESS` 가드**를 넣어(`batch/run.py::_read_raw_news`와 같은 규약) 없는 파티션은 빈 결과를 주고, `report.run`은 국가 루프 앞에서 `is_complete`로 걸러 **PG도 LLM도 건드리지 않는다**. 호출자가 셋(`report.run`·`quality.measure`·테스트)이라 호출부가 아니라 읽기 함수를 고쳤다. 008 발견(2026-09-07 HANDOFF §8)
- [x] T076 [US1] **GMS 레이트리밋에서 제목 생성이 새어 나간다** ✅ 2026-09-07 — 3일치 백필 재실행에서 제목이 붙은 토픽이 72~96%로 흔들렸다. 원인은 재시도 정책이다: 백오프가 선형(2·4초)이고 **지터가 없어** `LLM_CONCURRENCY`개 스레드가 같은 429를 같은 시각에 받고 같은 시각에 재시도한다. 지수 백오프 + 지터로 흩고, 서버가 `Retry-After`를 주면 그 값을 따르며, 재시도 횟수를 3→5로 올렸다(`LLM_RETRY_COUNT`·`LLM_RETRY_MAX_SECONDS` 환경 변수). 동시성 자체를 낮추는 손잡이는 `LLM_CONCURRENCY`로 이미 있다 — 90일 백필에서 실패율이 남으면 그때 쓴다. 008 발견(2026-09-07 HANDOFF §8)
- [x] T077 [US1] ETL 거래일 귀속 UDF 반환 타입 회귀 테스트 ✅ 2026-09-09 — `ai/tests/test_etl_attribution.py::test_returns_date_not_datetime`이 커버한다(S15P21E103-175에서 신설, `type(out) is date`와 `isoformat()` 문자열을 함께 본다). `jobs/etl_news.py`의 UDF가 `date`를 문자열로 넘기지 않아 `raw/news`를 한 줄도 못 쓴 결함(2026-09-06 수정)이 단위 테스트로 잡히지 않았다. CI `scripts/ci/run-ai-tests.sh`가 `jobs/`를 collect하므로 `ai/tests`에 반환 타입 회귀를 넣으면 CI가 지킨다. 수정 MR의 리뷰 포인트에서 "별도"로 남긴 항목
- [x] T078 [US2] `collector-price` KIS `EGW00201`(초당 거래건수 한도) 백오프 — `KisClient`에 호출 간 최소 간격(`MIN_CALL_INTERVAL`, 0.2초)을 두어 한도에 닿기 전에 막고, 걸렸을 때의 재시도는 지터 붙은 지수 백오프 + `Retry-After` 존중으로 바꿨다(`_retry_delay`, `report.run`과 같은 모양이되 import하지 않는다 — 헌법 IV). 폴링 주기(60초)와 종목 수는 그대로 뒀다 — 한도는 평균이 아니라 순간 속도로 걸리므로 주기를 늘려도 몰림은 그대로다. 실측 확인은 pm 배포 후 로그로 한다
- [x] T079 [US3] **재무 수집기에 진입점이 없다 — 매일 빈 값을 갱신했다** ✅ 2026-09-09 — pm `financial_snapshot` 48행이 전부 NULL이고 `financial_fact`에는 목 96행(2026Q2, 공시일 전부 2026-07-18)만 있었다. 계산이 틀린 것이 아니라 **아무도 수집을 부르지 않았다**: 다른 수집기 여섯 개(`news_gdelt`·`news_rss`·`price_kis`·`fx_koreaexim`·`batch_daily`·`mock_price`)는 `python -m collector.xxx`로 도는데 재무만 `collect_edgar`·`collect_dart` 함수뿐이라 새벽 체인에 넣을 대상이 없었다. 그동안 체인 ③ `financial_normalize`는 매일 목 96행을 다시 정규화해 같은 NULL을 덮어써 왔다. `financial.py`에 `main()`을 넣었다 — `--source edgar|dart|both`(기본 both) · `--dictionaries` · `--dry-run` · `--codes`(PG 없이 실호출 점검, `company_id`를 모르므로 `--dry-run` 전용) · `--year`·`--reprt-code`. 종목은 PG `company`에서 읽고 컬럼은 `code`다(`ticker`가 아니다 — 001 schema.sql) · `market='US'`→EDGAR · `market='KR'`→DART. `--dry-run`은 `collect_*`를 분기시키지 않고 insert만 먹는 커서를 넣는다 — 수집 경로가 실행과 달라지면 드라이런이 검증이 아니게 된다. **실호출**: `--source edgar --codes NVDA,AMD --dry-run` 팩트 298행
- [x] T080 [US3] **DART 기업코드 변환 + 실검증** ✅ 2026-09-09 — `collect_dart`는 8자리 DART 고유번호를 받는데 `company.code`는 6자리 종목코드라 그대로 넣으면 DART가 오류가 아니라 **빈 목록**을 준다(조용히 0행 적재). `collect_dart` docstring이 "corp_code 해석은 호출자 몫(corpCode.xml — 진입점에서)"으로 지정해 둔 그 자리에 변환을 넣었다: `parse_corp_code_zip`(zip→XML, 비상장은 `stock_code`가 공백이라 버린다, 종목코드 재사용은 `modify_date` 늦은 쪽이 이긴다) · `dart_corp_code_map` · `dart_companies`(사전에 없으면 경고 후 건너뛴다). **실호출 검증** — corpCode 사전 3,989개 상장종목, `005930 → 00126380`, 삼성전자 2025 사업보고서에서 매출액 333,605,938,000,000 · 영업이익 43,601,051,000,000 · 당기순이익 45,206,805,000,000 · 부채총계 130,621,773,000,000 · 자본총계 436,320,337,000,000(합 = 자산총계 566.9조) · `istc_totqy` 5,919,637,922, 공시일 2026-03-10. **T043의 2026-09-03 기록과 값이 같다.** 그래서 코드에 남아 있던 "미검증 초안" 딱지 세 곳을 뗐다(T043이 떼기로 한 것인데 코드에는 남아 있었다). **기본 조회 기간은 연간 2년 + 최신 분기 2년**(`default_dart_periods`) — T080에서 연간 한 기간으로 정했던 것을 T082에서 고쳤다. 근거는 T082에 있다
- [x] T081 [US3] **새벽 체인에 재무 수집 단계 추가 — 008 협의 필요** — `infra/scheduler/pipeline-daily.sh`는 ③에서 `financial_normalize`를 돌리는데 그 앞에 수집 단계가 없다. T079·T080이 머지되면 ② 뒤·③ 앞에 한 줄이면 된다: `run collector-batch python -m collector.financial`. 환경은 이미 갖춰져 있다 — `collector-batch`에 `PG_DSN`·`DART_API_KEY`·`EDGAR_USER_AGENT`가 모두 주입돼 있다(`docker-compose.yml` 549~550). **`infra/`는 008 소유라 직접 고치지 않았다.** 판단이 필요한 것 둘 — ㉠ EDGAR companyfacts 응답이 종목당 4~8MB·1.2~1.8초라 미국 24종목이면 1분 안쪽이지만 매일 돌 필요는 없다(공시는 분기 단위), 주 1회나 요일 지정이 낫다 · ㉡ 한 종목의 HTTP 오류가 `collect_*` 루프 전체를 끊는다(다른 수집기와 달리 종목별 try/except가 없다) — 체인에 넣기 전에 이 내구성을 007에서 먼저 넣는 편이 안전하다 ✅ 2026-09-15 — 008이 `pipeline-daily.sh` ② 뒤·③ 앞에 `②-b 재무 수집`을 넣었다(S15P21E103-246, MR 참조). **주 1회**다 — `FINANCIAL_COLLECT_DOW`(기본 수요일, `PIPELINE_FINANCIAL_COLLECT_DOW`로 바꾼다)가 `date +%u`와 맞을 때만 돈다. ㉠의 판단을 그렇게 닫았다. **실패해도 체인을 세우지 않는다** — 일봉(①-b)과 같은 방식이고, 여기서 멈추면 그날 뉴스 토픽과 제목이 통째로 사라지는데 재무는 분기에 한 번 바뀌는 값이라 무게가 다르다. 결과는 `pipeline_financial_collect_result`로 따로 낸다(0=성공·1=실패·**2=건너뜀** — 주 1회라 나머지 엿새의 0을 성공으로 읽으면 실패를 못 본다). ㉡(종목별 오류 내구성)은 `ai/tests/test_financial_resilience.py`가 생기면서 이미 닫혀 있었다. **계기**: 2026-09-15 운영 실측에서 국내 24종목의 참고 지표가 예외 없이 비어 있었다(`/api/companies/{id}/metrics`가 `value: null` 7개·`industryCount: 0`). 미국 24종목은 정상이었다 — EDGAR만 손으로 한 번 돌린 흔적이다
- [x] T082 [US3] **DART 분기 금액은 누적치가 아니라 단독치다 — T043의 주의 문구가 반대였다** ✅ 2026-09-09 — T080에서 DART 기본 조회 기간을 연간 한 기간으로 정한 근거가 "반기·3분기 `thstrm_amount`는 누적치이고 분기 단독치는 `thstrm_add_amount`로 대조해야 한다"(T043)였는데 실측해 보니 반대다. 삼성전자 2026 반기 매출액 `thstrm_amount` 171,499,470,000,000 · `thstrm_add_amount` 305,372,914,000,000이고 뒤의 값이 1분기 133,873,444,000,000과 정확히 합쳐진다. 2025년도 같다(79,140,503 + 74,566,317 = 153,706,820 = 반기 add · + 86,061,747 = 239,768,567 = 3분기 add). 영업이익은 6.69 → 4.68 → 12.17조로 단조 증가하지 않아 누적치일 수 없다. **`extract_dart_facts`는 처음부터 단독치를 읽고 있었고 T043의 "남은 검증 항목"은 이것으로 닫힌다.** 다만 **현금흐름표는 누적으로만 나온다** — 2025년 영업활동현금흐름 16.6 → 33.9 → 56.5 → 85.3조로 단조 증가한다(단독치면 앞의 셋 합 107조가 연간 85조를 넘어 모순). `ocf`를 쓰는 지표는 부호뿐이라 누적 부호로 충분하다. **그래서 기본 기간을 `default_dart_periods`(연간 2년 + 최신 분기 2년)로 바꿨다**: ㉠ `_yoy`는 최신 팩트의 `year_ago_period`를 찾으므로 전년 동기가 같이 들어와야 `revenue_yoy`·`op_yoy`가 값을 갖는다 — 연간 한 기간만 넣으면 그 둘이 조용히 빈다 · ㉡ `compute_snapshot`의 PER 분모는 `FY`로 끝나는 순이익만 쓰므로 연간을 빼면 PER이 영구히 None이다 · ㉢ `resolve_facts`는 분기 행이 있는 태그를 우선하므로(T069) 연간만 받으면 그 규칙이 발동하지 않고 지표가 연 1회만 갱신된다. **실측 — 연간 한 기간이면 지표 5/7(팩트 7행), 기본 집합이면 7/7(팩트 26행).** 어느 보고서를 쓰든 전년 같은 `reprt_code`와 짝지어 받으므로 YoY는 언제나 같은 단위끼리다. 제출기한은 분·반기 45일(1Q 5/15 · 반기 8/14 · 3Q 11/14) · 사업보고서 90일(3/31)을 따른다
- [x] T083 [US1] **PG에 없는 군집에 제목을 생성해 크레딧만 버린다** ✅ 2026-09-09 — `report.run`은 요청 목록을 HDFS Parquet에서 만들고 결과는 PostgreSQL에 쓴다. 두 곳이 어긋나면 LLM은 정상 호출되고 `UPDATE`가 0행을 갱신하는데, 로그가 "붙음 N"으로 성공처럼 보여 드러나지 않는다. **2026-09-09에 6월 10~16일 파티션의 PG 행이 지워진 상태로 돌려 992건을 호출하고 약 1,000크레딧을 결과 없이 잃었다.** `_already_titled`(제목 있는 군집 조회)를 `_pending_clusters`(**PG에 있고** 제목이 없는 군집 조회)로 바꿔 한 쿼리가 두 조건을 다 걸게 했고, 조회가 비었는데 Parquet에는 라벨 군집이 있으면 경고를 남기고 그 파티션을 건너뛴다. 목 경로도 같은 가드를 지난다
- [x] T058 quickstart 전체 재실행 + SC-001~012 대조표 ✅ 2026-09-10 — **대조표를 실측으로 채웠다**([quickstart.md](quickstart.md) "SC 대조표" 절). 통과 8 · 미달 3 · 미측정 1이고 판정 근거는 [t060-open-gate-2026-09-10.md](t060-open-gate-2026-09-10.md)에 있다.
  <br>**재실행은 목 프로파일이 아니라 pm 실환경에서 했다.** US1은 2026-09-09·09-10 일일 배치 완주(440초·845초), US4는 동결 구간 18 거래일 백필, US3는 `financial_snapshot` 48행(0채움 0건), US5는 `keyword_blacklist` 38건과 통합 테스트 4/5, US2는 Redis `price:*` 갱신 나이 42초로 확인했다. 목 데이터로 재현하는 것보다 실데이터가 이미 흐르는 환경에서 재는 편이 판정의 근거로 낫다.
  <br>**헌법 게이트도 함께 봤다** — III: `ai/`에 통화 환산 코드 0건. IV: 실제 키를 가진 컨테이너 1개(report-generate, 47자). backend에는 `GMS_KEY` 이름만 빈 값으로 선언돼 있어 이름만 보는 확인 명령은 오탐한다.
  <br>**초안의 낡은 기준 둘을 함께 고쳤다** — US1의 노이즈 `≤ 30%`(T068에서 40~70% 이상 감지 지표로 바뀌었다)와 US4의 비용 `$40`(2026-09-03 GMS 전환으로 단위가 크레딧이다).
  <br>**미측정 하나는 SC-006이다.** 현재가 30초·환율 1시간은 전파 지연이라 서빙(004·005) 소관으로 두었다. 갱신이 살아 있다는 것까지만 확인했다.

---

## Dependencies & Execution Order

```
Phase 1 (T001-T004)
  └─ Phase 2 (T005-T018)  ← 모든 US 차단
       ├─ US1 (T019-T036) ← MVP. T026은 T039의 market_calendar 필요(귀속) — 목 캘린더로 대체 가능
       ├─ US2 (T037-T041·T061) ← US1과 독립. T061(산식 테스트) → T040 순서
       ├─ US3 (T042-T045) ← T044가 US2 현재가(PER/PBR) 필요 — 목 시세로 대체 가능
       ├─ US4 (T046-T048·T059-T060·T062) ← T033(US1) 재사용이라 US1 뒤. T048은 사전 6종 완성(T059, 사람 조사)도 선행. 실데이터 백필은 T062(아카이브 선행 수집)+T063(매크로 이력) 선행
       └─ US5 (T049-T053) ← T051이 US1 run.py에 연결되므로 US1 뒤 (T049·T050 자체는 병렬 선작업 가능)
Phase 8 (T054-T058) ← T054·T055·T057은 실데이터 필요(수집기 가동 후)

크리티컬 패스: T059(사전 완성, 병행 가능) → T048(1차 실측) → 임계 확정 → 실데이터 백필 → T060(2차 산출·오픈 게이트)
```

스토리 내부: 테스트(T019~T023 등) → 구현. 사람 조사 2건(T059 사전 6종·T042 태그)은 코딩과 병행 — 데이터 담당이 아니어도 된다(arch §4-5).

## Parallel Examples

```text
# Phase 2: 테스트 5건 동시 작성
T005 · T007 · T009 · T011 · T013
# US1 착수 직후: 테스트 5건 + 수집기 2건 + 프롬프트
T019 T020 T021 T022 T023 → (통과 확인 후) T024 ∥ T025 ∥ T034
# US1 완료 후 3인 분업
개발자 A: US2 (T037-T041) / 개발자 B: US3 (T042-T045) / 개발자 C: US4·US5
```

## Implementation Strategy — MVP 우선

1. **Phase 1·2 → US1 = MVP**: 목 데이터만으로 토픽이 만들어짐을 증명(005가 소비 시작 가능)
2. US2(실데이터 흐름) → US3(재무) 순차 또는 병렬
3. **T059(사전 6종 조사)를 US1 코딩과 병행 시작** — T048 실측이 이것을 기다리므로 가장 늦으면 안 되는 경로
4. US4 백필 → **T048 1차 실측** → 임계 확정 → US5 루프 가동 → **T060 2차 산출·오픈 게이트**(검토 전 오픈 금지)
