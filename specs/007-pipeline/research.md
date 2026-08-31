# Research: 펭귄밀크 데이터 파이프라인 (007-pipeline)

**Date**: 2026-08-31 | **Spec**: [spec.md](spec.md) | **Plan**: [plan.md](plan.md)

Technical Context의 미확정 항목과 스펙 Assumptions가 plan 단계로 위임한 결정을 여기서 닫는다.
형식: 결정 / 근거 / 기각 대안. "2주차·3주차 확정"으로 스펙이 명시한 항목은 **기본값 + 비교 절차**까지가 이 문서의 결정 범위다.

## R1. 임베딩 모델 — 기본값 `intfloat/multilingual-e5-small`, 2주차 실데이터 비교로 확정

- **결정**: 기본값 `multilingual-e5-small`(118M, 384차원). 비교군 `paraphrase-multilingual-MiniLM-L12-v2`(동급 크기). 비교 절차 — 같은 하루치 실데이터로 두 모델 군집을 돌려 노이즈 비율·군집당 문서 수·사람 검수(군집 20개 일관성)를 대조, 2주차에 확정(`arch/ai-pipeline.md §3`·§11).
- **근거**: 한·영·중·독 커버(§4-5 실측상 일본은 개체명이 이미 무의미해 임베딩 품질 논외), 제목+요약 ≤512토큰에 충분, CPU 배치로 하루치(200~600건 × 5국) 수 분. "작은 모델 우선"(§7)에 부합.
- **기각**: `bge-m3`(568M) — 4~5배 크기 대비 이 문서 길이(제목+요약)에서 이득 불확실, `ai-batch` 메모리 상한(2~4G, 008)에 부담. GPU 전제 모델 — 개발 노트북·EC2에 GPU 없음.

## R2. 군집화 — scikit-learn 내장 `HDBSCAN`, 정규화 임베딩 + 유클리드

- **결정**: `sklearn.cluster.HDBSCAN`(sklearn ≥1.3), `min_cluster_size=5`(FR-007 초기값). 임베딩을 L2 정규화한 뒤 유클리드 거리(코사인과 단조 동치). 후병합 — 군집 중심 코사인 유사도가 임계(초기 0.95, 튜닝 가능) 이상이면 병합, 파티션 안에서만.
- **근거**: 군집 수 사전 지정 불필요 + 노이즈 명시 분리(arch §3 1순위). sentence-transformers가 이미 sklearn을 끌고 오므로 **의존성 +0**. 파티션당 200~600건이라 성능 논외.
- **기각**: `hdbscan` 별도 패키지 — 같은 알고리즘, 의존성 하나 추가(빌드 이슈 이력). sklearn 내장이 기능 부족하면 그때 폴백. K-Means — 군집 수 강제(arch §3 기각과 동일).

## R3. 한국어 형태소 분석기 — `kiwipiepy`

- **결정**: `kiwipiepy`(Kiwi). 명사·복합명사 추출(FR-006), 사용자 사전에 종목 별칭 헤드 추가 가능.
- **근거**: pip 순수 휠 제공 — **Windows 16GB 개발 노트북에서 네이티브 빌드 없이 설치**(mecab-ko의 최대 마찰 지점 제거). 뉴스 도메인 명사 추출 품질 양호, 유지보수 활발.
- **기각**: Mecab(mecab-ko) — 품질 동급이나 Windows 설치·사전 빌드 마찰. Nori — Lucene(Java) 분석기라 Python 배치에서 못 쓴다(§11의 "Nori vs Mecab"은 이 결정으로 닫음). Okt/konlpy — JVM 의존.

## R4. 간접 매핑 확신식 — ✅ 확정 완료 (007 오너, 2026-08-28)

- **결정**: `conf = |민감도| × min(|Δ| / (2·σ₂₀), 1)` — 2σ 변동성 정규화. 전문은 `arch/ai-pipeline.md §4-2`(sha 15600ae), 개인 기록 `dev-journal ADR-0002`.
- **근거**: 변수 자신의 σ로 나눠 단위 소거(상수표 불필요), 롤링 윈도우라 as-of 자동(2차 10년 백필), 조용한 국면 민감·변동 장세 둔감이 "이례적인 날만 신호"와 일치.
- **기각**: 변수별 고정 스케일(상수 유지보수·국면 불일치), 퍼센타일 랭크(중간값 날 conf 0.5). σ₂₀ 산출은 `macro_daily`에서 관측일 기준 직전 20영업일 — 미니 백필이 워밍업 제공.

## R5. LLM — Claude Opus 5 + Message Batches + 구조화 출력, 3주차 하위 티어 A/B

- **결정**: 기본 `claude-opus-5`, Batches API(비용 50%), `output_config.format` 스키마 강제(title ≤40자·summary·evidence_article_ids). 캐시 breakpoint 앞 = 지침·업종/국가 목록·금지 사항·출력 형식(≥1,024토큰 고정 프리픽스), 배치마다 `usage.cache_read_input_tokens > 0` 검증(FR-019). 3주차에 하위 티어와 A/B(주 20건 검수 절차 재사용)로 티어 확정.
- **근거**: `arch/ai-pipeline.md §5` 그대로. 야간 배치라 지연 무관, 처음부터 깎지 않고 품질 기준으로 내린다(§5-3).
- **기각**: 온디맨드 호출(헌법 IV), 시각 서술·톤 요약 생성(§5-2 — 데이터로 대체).

## R6. LLM Batch `custom_id` — `report:{country}:{date}:{cluster_id}` (arch §5-4 정정 필요)

- **결정**: custom_id를 **군집 식별자 기준**으로 한다. 제목·요약은 군집당 1회 생성이고(업종 무관), FR-014·FR-018의 보존 키가 `cluster_id`이기 때문. 다중 업종 토픽(같은 `cluster_id` 행 복수)은 같은 생성물을 공유한다.
- **근거**: arch §5-4의 `topic:{countryId}:{industry}:{date}`는 다중 업종 라벨(001 data-model `topic` 결정)과 충돌 — 업종이 키에 들어가면 같은 군집을 업종 수만큼 중복 생성한다. **arch §5-4 갱신은 후속 docs 반영 목록에 올린다.**
- **기각**: 업종 포함 키 — 위 중복 생성. DB `topic.id` — 배치 시점에 아직 없는 행이 있을 수 있고 재실행 간 불변이 아니다.

## R7. 군집 식별자 — 정렬된 기사 키의 SHA-256 앞 16자

- **결정**: `cluster_id = sha256("\n".join(sorted(article_keys)))[:16]`. **후병합 이후의 최종 구성**으로 계산. `topic.cluster_id`(TEXT)에 저장.
- **근거**: FR-014 "군집 구성(기사 집합)에서 결정적으로 도출" 문자 그대로. 같은 입력·시드 → 같은 구성 → 같은 식별자(SC-012). 구성이 조금이라도 다르면 다른 식별자가 되는 것도 의도 — 제목 보존(FR-018)은 "같은 군집"에만 적용돼야 한다.
- **기각**: HDBSCAN 내부 라벨 번호 — 실행 간 순서 비결정. 대표 키워드 해시 — 키워드는 튜닝에 따라 변한다.

## R8. 수집기 구현 방식 (FR-001·002)

- **GDELT**: GKG 2.1 15분 파일(번역 스트림 포함) HTTP 폴링. 주제 태그 1차 거름 + 도메인 블랙리스트(FR-003). 마지막 처리 파일명을 오프셋으로 기록(FR-027) — 다음 폴링이 누락분 자동 회수(엣지 1).
- **국내 RSS**: `feedparser` + 조건부 GET(ETag/Last-Modified). 확정 6피드 화이트리스트. 제목·요약·시각·기자명만 파싱, 본문 미수집(Out of Scope).
- **KIS 시세**: REST. 토큰 24h 자동 재발급, 초당 한도 초과 시 지수 백오프 후 재시도(엣지). 미국은 15분 지연 시세. 발급 전 목 시세(Assumptions, D0 결정 8).
- **수출입은행 환율**: 영업일 11시 고시 1회 + 재시도. `fx_rate` 테이블 적재만 — Redis `fx:*`는 001 FxGate 소관(헌법 III 경계).
- **EDGAR**: `companyfacts` JSON API(태그는 R9), User-Agent 필수·10req/s 준수. **DART**: OpenDART 재무제표 API.
- **매크로 4변수·시장 캘린더·일봉 1~2년**: collector-batch 일별. 캘린더는 다음 1년분(US2-6).

## R9. 재무 태그 → 지표 7종 — 우선순위 태그 목록을 사전 파일로

- **결정**: 지표별 후보 태그의 **우선순위 목록**(EDGAR us-gaap: `Revenues → RevenueFromContractWithCustomerExcludingAssessedTax → …`, DART: 계정과목명)을 사전 파일(버전 관리, FR-011과 같은 규약)로 두고 첫 매칭을 쓴다. 매칭 실패 지표는 NULL(FR-021, 0 금지). PER·PBR은 스냅샷 시점 현재가 × 최신 공시 주식수·자본으로 계산, 회계기간·공시일을 `financial_fact`에 기록.
- **근거**: 기업마다 쓰는 태그가 달라 단일 태그 매핑은 결손을 과대 생산. 우선순위 목록은 사람이 보강 가능(검수 루프와 일치).
- **기각**: LLM 태그 매핑(헌법 IV), 전 태그 스캔 휴리스틱(오매핑 위험 — 잘못된 숫자는 결손보다 나쁘다, SC-010 정신).

## R10. 자모 분해 — 001 계약 준수

- **결정**: `keyword.term_jamo`는 `specs/001-foundation/contracts/jamo-decomposition.md`의 규칙·테스트 벡터를 Python으로 구현해 채운다(006 Java 구현과 벡터 공유).
- **근거**: 계약이 이미 있다. 재발명 금지(헌법 I — 계약이 스펙과 어긋나면 계약 정정 MR이 먼저).

## R11. 토픽 스택 조립 — BERTopic 미사용, 구성요소 직접 조합

- **결정**: sentence-transformers(임베딩) + sklearn HDBSCAN(군집) + 자체 c-TF-IDF(수십 줄) + 자체 매핑(§4). 파이프라인 골격은 `arch/ai-pipeline.md §1`의 3잡 구조(Spark ETL → ai-batch → report-generate) 그대로.
- **근거**: 우리 요구가 라이브러리 기본과 어긋나는 지점이 셋 — 파티션별 독립 실행(국가×날짜), 결정적 `cluster_id`(R7), 키워드 소스 3종 병합(통계+임베딩+오염 제외 통과 개체명). BERTopic을 쓰면 이 셋을 전부 내부 우회해야 한다. 필요한 부분의 자체 구현이 각각 수십 줄이다.
- **기각**: BERTopic — 위 우회 비용 + 의존성 트리(umap-learn 등) 추가.

## R12. 파티션 완료 마커 — Parquet 디렉터리 + `_SUCCESS` 파일

- **결정**: 단계별 산출물을 `국가/날짜` 파티션 디렉터리에 쓰고 Spark 표준 `_SUCCESS` 마커로 완료를 표시한다. 백필·일일 배치·재실행 전부 같은 규약 — `_SUCCESS` 있으면 스킵, 재처리는 파티션 디렉터리 삭제 후 overwrite(FR-025·027). 상세 경로는 `contracts/parquet-layout.md`.
- **근거**: arch §6 코드 패턴 그대로, Spark가 공짜로 준다. 별도 상태 테이블 불필요(001 data-model §5 "HDFS/Parquet 파티션 마커").
- **기각**: DB 백필 상태 테이블 — 진실이 두 곳(마커·테이블)이 된다.

## R13. 멱등 쓰기 경계 — PostgreSQL은 `cluster_id` upsert, Parquet은 overwrite

- **결정**: Parquet 단계는 파티션 overwrite(FR-027). PostgreSQL 쓰기는 자연키 upsert — `topic`은 `(cluster_id, industry)` 기준(001 `UNIQUE NULLS NOT DISTINCT` — cluster_id가 국가·날짜를 함축), 이미 `title IS NOT NULL`이면 제목·요약·prompt_version 불변(FR-018·SC-012), 라벨 4필드는 전부-NULL 또는 전부-NOT NULL(001 규약). `daily_price`·`macro_daily`·`market_calendar`·`keyword_daily`는 자연키 PK upsert. `fx_rate`는 `as_of` PK insert-only.
- **근거**: SC-008(재실행 차이 0)을 DB 제약으로 지지. 폴백은 `title`(=`generated_at`) NULL로 표시한다(001 CHECK, 화면이 대표 키워드로 파생 표시 — contracts/llm-batch.md). 정식 교체는 `title IS NULL` 행에만 UPDATE하므로 "1회만"(FR-018)이 `title IS NOT NULL` 불변 가드로 강제된다.
- **기각**: 날짜 파티션 delete-insert — `topic.id`가 바뀌어 002 핀·URL이 깨진다.

## 남은 미확정 (스펙이 실측 후로 위임 — plan 진행 블로커 아님)

| 항목 | 확정 시점 | 근거 |
| --- | --- | --- |
| 임베딩 모델 최종(R1) | 2주차 비교 | arch §11 |
| LLM 티어(R5) | 3주차 A/B | arch §5-3 |
| 커버리지 목표치·임계 튜닝(min_ratio·min_conf·k·N·후병합·오염 70%/20건) | §8 1차 실측 후 | spec Assumptions·FR-030 |
| `ai-batch` 실행 시각(새벽 몇 시) | 008 스케줄러 태스크에서 | 008 FR-012 |
