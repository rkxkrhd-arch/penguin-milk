# Implementation Plan: 펭귄밀크 데이터 파이프라인 (007-pipeline)

**Branch**: `docs-S15P21E103-108-007-plan` (스펙 디렉터리 `007-pipeline`, gitlab-convention) | **Date**: 2026-08-31 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/007-pipeline/spec.md` (Clarifications Session 2026-08-28 반영, `arch/ai-pipeline.md` 동기화 sha 15600ae 기준)

## Summary

뉴스·시세·환율·재무·매크로를 수집해 (1) 국가×날짜 파티션별 토픽 생성 — 키워드 추출 → HDBSCAN 군집 → c-TF-IDF 대표 키워드 → 규칙 기반 업종 매핑(직접·간접), LLM은 제목·요약에만(헌법 IV), (2) 현재가·환율 갱신 → 총 평가자산 재계산 → 랭킹 점수(004 소비), (3) 재무 지표 7종 정규화 + 업종 평균, (4) 3개월 미니 백필(재개 가능), (5) 배치마다 품질 지표 기록을 만든다.

기술 접근: `arch/ai-pipeline.md §1`의 3잡 구조 — **Spark ETL**(필터·정규화·URL 중복 제거·재무 정규화) → Parquet → **ai-batch**(Python 단일 잡: 임베딩 `multilingual-e5-small` 기본 + sklearn HDBSCAN + 자체 c-TF-IDF + 사전·2σ 확신식 매핑, 시드 고정) → Parquet·PostgreSQL → **report-generate**(GMS 경유 동기 호출 + 구조화 출력 + 근거 ID 검증, `GMS_KEY` 유일 보유 — Batch API는 GMS가 프록시하지 못한다, T067). 수집은 collector-stream(15분 폴링 → Kafka `ingest.*`)·collector-batch(일별). 모든 단계는 파티션 `_SUCCESS` 마커로 멱등·재개 가능(백필과 일일 배치가 같은 코드). 실행 자원(컨테이너·Kafka·스케줄)은 008이 제공하며 이 plan은 그 이름·경계를 그대로 쓴다.

## Technical Context

**Language/Version**: Pipeline **Python 3.12** (이 스펙의 전부. Backend Java 21 / Spring Boot 3.3.x·Frontend TS 5 / Next.js 15는 001·008이 고정 — 007은 backend 코드를 만들지 않는다. **총 평가자산 재계산은 007 스트림 잡(stream-realtime)이 수행**(008 FR-008, 008 담당 합의 2026-08-31) — 산식은 001 FR-026, 환율은 FxGate가 유지하는 `fx:usdkrw:last` 읽기 전용)

**Primary Dependencies**: `sentence-transformers`(임베딩, R1) · scikit-learn ≥1.3(`HDBSCAN`, R2 — `hdbscan` 패키지 대신 내장) · `kiwipiepy`(한국어 형태소, R3) · `pyspark` 3.5.7(ETL·스트림, 008 이미지와 버전 일치) · `feedparser`(RSS) · `anthropic` SDK(**report-generate만**, 헌법 IV) · `pandas`·`pyarrow`(Parquet)

**Storage**: HDFS — raw·중간 산출물 Parquet(`contracts/parquet-layout.md`, `_SUCCESS` 마커) · PostgreSQL 16 — 최종 산출물, **새 테이블 없음**(001 `schema.sql`이 진실, 007은 생산자) · Redis 7 — `price:{mkt}:{code}`(001 현재가 계약)·`ranking:live` ZSET(재계산 결과, 004 소비) 쓰기, `fx:*`는 **읽기만**(쓰기·stale 판정은 FxGate 소관, 헌법 III)

**Messaging**: Kafka 3.9.2 KRaft — `ingest.news`·`ingest.price.us`·`ingest.price.kr`·`ingest.fx`(008 FR-006 채널 정의 그대로). 소비는 Spark만 한다 — 배치 ETL은 커밋 없이 보존 기간 안 전량을 읽고 파티션 덮어쓰기로 멱등, 상시 스트림은 체크포인트(FR-027, T073)

**Testing**: `pytest` — 사전·매핑·확신식·URL 정규화·cluster_id·자모 분해(001 계약 벡터)는 **순수 함수 단위 테스트**, 군집·키워드는 목 기사 90일치 픽스처로 파티션 단위 검증, 멱등·재개는 quickstart 시나리오. **돈 경로 — 총 평가자산 재계산이 007 스트림 잡(stream-realtime)에 있으므로**(008 담당 합의 2026-08-31) 산식 테스트(001 FR-026 대조·NF-01 동일 환율)는 007이 선행 작성(T061), 해당 MR은 리뷰어 2명(헌법 IX·워크플로)

**Target Platform**: Docker Compose `data` 프로파일(kafka·spark-client·ai-batch·report-generate·수집기·컨슈머·스케줄러, 008 FR-001) — **HDFS+YARN은 컨테이너가 아니라 `pm`·`pma` 네이티브 상시 설치, Spark 잡은 `spark-client`가 `spark-submit --master yarn`으로 제출**(008 Clarifications 2026-08-31, 008 R7 — 舊 spark-master/worker/stream 3종 폐기). Windows 16GB 노트북 / 서버 A·B. `ai-batch` 메모리 상한 2~4G

**Project Type**: web application의 파이프라인 파트 — `ai/`(Python 컨테이너 소스) + `jobs/`(Spark 잡, compose `./jobs` 마운트 그대로)

**Performance Goals**: 일일 배치 1시간 이내·09:00 KST 전 완료(FR-026) · 스트림 반영 30초(SC-006) · 환율 고시 → 전체 재계산 1시간(캐시 만료) · 미니 백필 1시간·LLM $40 이내(SC-007) · 임베딩 CPU 하루치 수 분(§7)

**Constraints**: LLM은 report-generate에서 배치만, 서빙 경로 0건(SC-009) · 오매핑 0 목표·누락 허용(스펙 원칙) · 텍스트에서 방향을 읽지 않음(FR-010) · 기사 본문 미수집 · 시드 고정·산출물 재계산 없음(FR-028) · `core` 프로파일 비의존(backend는 007 없이 기동)

**Scale/Scope**: 종목 48 · 국가 5 × 업종 6 = 일 최대 토픽 30 · 파티션당 기사 200~600 · 백필 토픽 ~2,700 · 사전 6종 ~500엔트리

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.* — 헌법 1.0.2 기준(1.0.1→1.0.2는 II 자구만 — 007 판정 영향 없음).

| 원칙 | 판정 | 근거 |
| --- | --- | --- |
| **I 스펙이 진실** | **예** | FR-001~031만 구현, 새 FR 없음. plan 전에 clarify 결정을 `arch/ai-pipeline.md`에 동기화(sha 15600ae)해 스펙↔arch 불일치 해소. R6이 발견한 arch §5-4 custom_id 어긋남은 후속 docs 반영 목록에 기록 |
| II 정보 위계 | N/A | 007은 화면을 만들지 않는다. 업종 평균 뷰(FR-022)가 002의 II 준수를 데이터로 지지 |
| **III 환율 단일 통과** | **예** | 수집기·ai-batch·report-generate 어디에도 USD→KRW 환산 코드 없음 — 007은 환율을 수집·적재만(`fx_rate` insert), 캐시·stale 판정은 001 FxGate. **총 평가자산 재계산은 007 스트림 잡(stream-realtime)이 수행**(008 FR-008, 008 담당 합의 2026-08-31): 환산에 쓰는 rate는 자체 조회·계산·캐시 없이 FxGate가 유지하는 `fx:usdkrw:last`(TTL 없음)를 **읽기만** 한다 — rate의 단일 원천 유지, NF-01(랭킹 = 지갑 동일 환율)이 증명(T061). ※ "게이트의 캐시 값을 읽는 것은 별도 조회가 아니다"라는 해석은 MR 리뷰에서 재확인 대상 |
| **IV LLM 격리** | **예** | 키워드·군집·매핑 전부 Python 규칙(R1~R4, R11). LLM은 report-generate의 GMS 호출 하나(FR-015), `GMS_KEY`는 그 컨테이너에만(008 FR-011이 기동검사 — 변수명 갱신 필요). SDK가 없어진 자리는 `tests/test_llm_isolation.py`가 강제. 서빙 경로 호출 0(SC-009). 키워드 한국어화도 정규화 사전으로(FR-011 — LLM 번역 기각) |
| **V 단순성** | **예** | 새 테이블·새 Kafka 채널·새 인프라 0 — 001 스키마·008 채널 5개 그대로. ES 없음(검색은 006/PG). 3순위 폴백 미채택 유지(§4-6). BERTopic 등 대형 프레임워크 기각(R11), sklearn 내장으로 의존성 -1(R2) |
| **VI 2차 확장 대비** | **예** | 백필 재개 패턴을 1차부터(FR-025·031, R12) · `financial_fact`에 회계기간·공시일 보존(2차 as-of) · 2σ 확신식이 롤링 as-of(R4) · 산출물 Parquet 보존·재계산 없음 |
| VII 인증·개인정보 | **예** | 수집 데이터에 개인 식별 정보 없음. RSS 기자명은 파싱만 하고 저장하지 않는다(`topic_article`에 컬럼 없음 — 001 스키마가 강제) |
| **VIII 용어** | **예** | Kafka 채널은 항상 `ingest.news` 꼴로 풀어쓴다. 도메인 `토픽` = `topic` 테이블 |
| **IX 테스트** | **예** | 매핑·확신식·멱등 등 규칙 로직은 테스트 선행(pytest). 총 평가자산 재계산(스트림 잡 stream-realtime)은 T061 테스트 선행 + NF-01 게이트 대상·MR 리뷰어 2명. UI 없음 — quickstart는 배치 검증 시나리오 |
| 추가 제약 — 확정 상수 | 예 | 시드·TTL 등 무관. 파이프라인 튜닝 값(0.3·0.4·5·70%·20건·k=2·N=20)은 스펙·arch가 정의, 코드에서는 설정 파일 1곳 |
| 추가 제약 — core 프로파일 | 예 | 007 전체가 `data` 프로파일. backend는 007 미기동 시에도 정상(스펙 "서비스 이용자는 결과만 본다") |

위반 없음 — Complexity Tracking 비움(Governance).

**Post-Design 재확인 (Phase 1 후)**: `data-model.md`는 001 스키마의 쓰기 매핑만 정의(새 테이블 0 — V 유지), `contracts/llm-batch.md`가 IV(근거 ID 검증·금지 프롬프트·키 격리)를 계약으로 고정, `contracts/dictionaries.md`의 별칭 충돌 거절이 "직접 매핑 오매핑 불가" 전제를 지킨다. `parquet-layout.md`의 `_SUCCESS`·overwrite는 VI(재개 가능 백필)를 계약화. **통과.**

## Project Structure

### Documentation (this feature)

```text
specs/007-pipeline/
├── spec.md              # Clarifications Session 2026-08-28
├── plan.md              # 이 파일
├── research.md          # Phase 0 — 결정 R1~R13
├── data-model.md        # Phase 1 — 001 스키마 쓰기 매핑 · 파일 자산 · 메트릭 (새 테이블 없음)
├── contracts/
│   ├── parquet-layout.md    # HDFS 경로·파티션·_SUCCESS 마커 — Spark ↔ ai-batch ↔ report-generate ↔ 2차 백필
│   ├── llm-batch.md         # report-generate 입출력 — custom_id·구조화 출력·검증·폴백·프롬프트 버전
│   └── dictionaries.md      # 사전 6종 + 재무 태그 + 매체 필터 파일 형식·검증 규칙
├── quickstart.md        # US1~US5 검증 시나리오
├── review-guide.md      # US1~US3 리뷰 가이드 — 판단 근거·미검증 항목·타 오너 인계 (S15P21E103-114)
├── checklists/requirements.md
└── tasks.md             # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
ai/                              # Python 컨테이너 소스 (008 구조 그대로 — 골격 존재)
├── collector/                   #   상시 수집기 4종 · collector-batch 진입점 (008 T054)
│   ├── news_gdelt.py            #   GDELT 15분 폴링 → ingest.news
│   ├── news_rss.py              #   RSS 6피드 → ingest.news
│   ├── price_kis.py             #   KIS 시세 → ingest.price.{us,kr}
│   ├── fx_koreaexim.py          #   환율 고시 → ingest.fx
│   └── batch_daily.py           #   EDGAR·DART·매크로·캘린더·일봉
├── common/                      #   공용 유틸 — urlnorm·cluster_id·jamo·partition_io·사전 로더·pg·kafka·config·metrics
├── batch/                       #   ai-batch: ① 키워드 ② 군집 ③ c-TF-IDF ④ 매핑 (+ 오염 제외 · 사전 · 확신식)
├── report/                      #   report-generate: LLM Batches · 근거 ID 검증 · 폴백
├── quality/                     #   배치 후 QA(FR-029) · 품질 지표(FR-030) → Prometheus
├── backfill/                    #   미니 백필 진입점 (batch/ 재사용, 파티션 루프만)
├── dictionaries/                #   사전 6종 + 재무 태그 (버전 관리, contracts/dictionaries.md 형식)
├── filters/                     #   RSS 화이트리스트 · GDELT 도메인 블랙리스트 (FR-003)
├── prompts/                     #   프롬프트 파일 (버전, FR-019)
└── tests/                       #   pytest — 순수 함수 · 파티션 픽스처
jobs/                            # Spark 잡 (compose ./jobs 마운트) — ETL·재무 정규화·스트림
```

**Structure Decision**: 008이 정의한 컨테이너·볼륨 경계를 그대로 코드 트리에 대응시킨다 — `ai/`는 자체 빌드 Python 컨테이너 4종(collector 2·ai-batch·report-generate)의 단일 소스 루트(공용 유틸·사전·테스트 공유), `jobs/`는 spark-client가 마운트하는 경로 그대로(`spark-submit --master yarn` 제출, 008 R7). 새 디렉터리 발명 없음. `anthropic` 의존성은 `report/`의 컨테이너 이미지에만 설치된다(requirements 분리) — 헌법 IV를 빌드 단계에서 강제.

## Complexity Tracking

> Constitution Check 위반 없음 — 표를 채우지 않는다.
