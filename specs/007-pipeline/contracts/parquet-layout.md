# Contract: HDFS Parquet 레이아웃과 완료 마커

**소비자**: Spark ETL ↔ ai-batch ↔ report-generate(1차), 10년 백필(2차 — FR-031이 이 계약의 재사용을 요구), quality QA.

## 경로 체계

```
/warehouse/
├── raw/news/country={CC}/date={YYYY-MM-DD}/     # Spark ETL 산출 — 필터·중복 제거·귀속 완료
├── emb/country={CC}/date={YYYY-MM-DD}/          # ai-batch — 기사 임베딩 (재계산 금지, FR-028)
└── topics/country={CC}/date={YYYY-MM-DD}/       # ai-batch — 군집·키워드·매핑 결과 (report-generate 입력)
```

- `{CC}` = 국가 코드(KR·US·CN·JP·DE), `{date}` = **귀속 거래일**(FR-004 — 발행일 아님).
- 파티션 = 처리 단위 = 재개 단위 = 멱등 단위. 파티션 밖을 읽고 쓰는 단계를 만들지 않는다.

## 완료 마커 · 멱등 (FR-025 · FR-027)

- 파티션 쓰기는 **임시 경로에 쓴 뒤 rename + `_SUCCESS` 생성**(Spark 기본 커미터 동작). `_SUCCESS` 없는 파티션은 미완료로 간주하고 재처리한다.
- 재개: `_SUCCESS` 있으면 스킵(백필·일일 배치 동일 — `arch/ai-pipeline.md §6` 패턴).
- 재처리: 파티션 디렉터리 삭제 후 overwrite. 부분 파일 갱신 금지.
- **`emb`는 특별히 재계산 금지**(FR-028) — 재처리가 필요한 건 상류 raw가 바뀐 경우뿐이고, 그때는 emb·topics를 함께 지운다(계보 순서).

## 스키마 (Parquet 컬럼)

| 데이터셋 | 컬럼 |
| --- | --- |
| `raw/news` | `article_key`(정규화 URL, FR-005) · `title` · `summary` · `source` · `country`(파티션 키와 같은 값) · `source_country` · `published_at` · `attributed_date` · `lang` · `tone`(GDELT만, RSS NULL) · `entities`(원천 개체명 배열 — **오염 제외 전 원본**) · `ingest_source`(gdelt\|rss) |
| `emb` | `article_key` · `embedding`(float32[]) · `model_id` · `seed` |
| `topics` | `cluster_id`(R7) · `article_keys`(배열) · `rep_keywords`(상위 8, weight 포함) · `industry_labels`(배열 — industry·direction·impact·confidence) · `noise_count` · `params_hash`(임계·시드 스냅샷) |

- **`country`와 `source_country`는 다른 것이다** (T064, 2026-09-03). `country`는 이 기사가 **어느 나라 지구본에 뜨는가**이고 수집기가 정한다 — 매핑된 종목의 시장 → 기사가 다루는 지역(GKG V1Locations) → 매체 국적 순. `source_country`는 **매체가 어디 것인가**로, 판정의 마지막 후보이자 그 자체로 별개 사실이다(로이터가 쓴 삼성 기사는 `country=kr`·`source_country=us`). 국가를 못 정한 기사는 지구본에 놓을 자리가 없어 수집 단계에서 거절한다(`nocountry`).
- 오염 제외(FR-006)는 ai-batch 입력 시점에 적용한다 — raw에는 원본 `entities`를 남겨 임계(70%/20건) 튜닝 시 재수집 없이 재실행 가능하게 한다.
- `params_hash`가 다르면 같은 날짜라도 다른 실행 조건 — 품질 지표 비교 시 함께 기록.

## 스키마 변경 규칙

컬럼 추가는 하위 호환(추가만). 삭제·의미 변경은 이 계약의 정정 MR이 먼저다(헌법 I 준용).
