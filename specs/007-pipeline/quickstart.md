# Quickstart: 007-pipeline 검증 시나리오

**전제**: Docker Compose `data` 프로파일 기동(`docker compose --profile data up -d`, 008 quickstart) + **HDFS·YARN은 `pm`·`pma` 네이티브 상시 기동**(008 Clarifications 2026-08-31 — 컨테이너 아님), 001 `schema.sql` 적용(Flyway V1), 사전 6종·필터 파일 존재(형식은 [contracts/dictionaries.md](contracts/dictionaries.md) — 검증 배치가 거절하면 시작 안 됨), 목 데이터 `seed/`(90일 × 5개국 × 200~600건 목 기사 · 목 시세 · 목 공시).

자동 테스트: `cd ai && pytest` — 순수 함수(URL 정규화·cluster_id·확신식·오염 제외·자모 벡터·사전 검증)는 인프라 없이 돈다.

## US1 — 일일 토픽 배치 (P1)

```bash
# 하루치 목 기사로 전체 체인 실행 (ETL → ai-batch → report-generate 순차, 008 스케줄러가 하는 것을 수동으로)
docker compose exec spark-client spark-submit --master yarn /jobs/etl_news.py --date 2026-08-28
docker compose exec ai-batch python -m batch.run --date 2026-08-28
docker compose exec report-generate python -m report.run --date 2026-08-28   # 목 LLM 모드 지원
```

| 확인 | 기대 (US1 Independent Test) |
| --- | --- |
| 소요 | 전체 1시간 이내 |
| `SELECT count(*) FROM topic WHERE occurred_on='2026-08-28'` | ≤ 30 (국가5×업종6) |
| 라벨 있는 토픽의 근거 기사 | 전부 ≥ 1 (`topic_article` 조인) |
| 노이즈 비율·통과율 메트릭 | ≤ 30% · ≥ 95% (`curl ai-batch:.../metrics`) |
| 매체 오염 시나리오(목 데이터에 위젯 개체명 72% 매체 포함) | 그 매체 개체명이 직접 매핑에 미사용, `pipeline_media_excluded_entities` > 0 |
| 정규화 사전 시나리오(`semiconductor→반도체`) | `topic_keyword`가 `반도체`, `keyword_alias`에 원문 표기 |

**멱등(SC-008·012)**: 같은 명령 재실행 → `topic` 행 수·`cluster_id`·기존 `title` 전부 불변, LLM 재호출 0건(report-generate 로그).

## US2 — 시세·환율 스트림 (P1)

```bash
docker compose exec collector-price python -m collector.mock_price --code NVDA --price 130.00   # 목 시세 주입
# 舊 `collector-stream`은 2026-09-04 폐기 — 상시 수집기가 데몬별 서비스로 갈렸다(008 T054):
#   collector-news-gdelt · collector-news-rss · collector-price · collector-fx
```

- 30초 안에 Redis `price:us:NVDA` 갱신 + NVDA 보유 목 유저의 `ranking:live` 점수 변동(SC-006).
- 목 환율 주입 → `fx_rate`에 새 행, 1시간(캐시 만료) 안에 전체 재계산 → `ranking:live` 전체 갱신 — **재계산은 007 스트림 잡 stream-realtime(T040)이 수행**, rate는 FxGate의 `fx:usdkrw:last` 읽기(헌법 III). 랭킹 점수와 지갑 총 평가자산이 같은 환율인지 대조(NF-01, T061).
- 수집기 강제 중단 → 재시작 → 오프셋부터 재개, 중복 반영 0(FR-027).

## US3 — 재무 지표 7종 (P2)

```bash
docker compose exec collector-batch python -m collector.batch_daily --only financial --mock
docker compose exec spark-client spark-submit --master yarn /jobs/financial_normalize.py
```

- `financial_snapshot` 48행, 태그 매핑 불가 지표는 **NULL**(0인 행 0건 — SC-010: `WHERE per=0 OR pbr=0 ...` 결과 0).
- `SELECT * FROM industry_metric_avg` — 6업종, 자료 있는 종목만, OCF는 양수 비율.

## US4 — 미니 백필 (P2)

```bash
docker compose exec ai-batch python -m backfill.run --from 2026-05-30 --to 2026-08-28   # 90일
# 임의 시점 Ctrl+C → 재실행
```

- 재실행 시 `_SUCCESS` 있는 파티션 스킵(로그), 최종 토픽 수 = 중단 없이 돌린 것과 동일, `cluster_id` 중복 0(SC-007).
- 1시간 이내, 목 LLM 모드에서 비용 카운터 추정치 $40 이내.
- 완료 후 1차 커버리지 지표 산출 — `pipeline_industry_coverage_ratio{path=none}` 값이 Assumptions 행동 기준(≤20% 유지 / 20~50% 임계 조정 / >50% 폴백 검토)의 입력.

## US5 — 품질 루프 (P2)

| 시나리오 | 명령·확인 |
| --- | --- |
| 블랙리스트 | `INSERT INTO keyword_blacklist VALUES('연합뉴스','매체명',now())` → 다음 배치 대표 키워드에서 소멸 |
| 재현성 | 같은 입력·시드 2회 → `topics` Parquet diff 0 |
| 프롬프트 버전 | `ai/prompts/` 수정 → 새 토픽만 새 `prompt_version`, 기존 행 불변 |
| QA(FR-029) | 목 데이터에 고의 null/중복 주입 → `pipeline_qa_violations` > 0, Grafana 표시(008) |
| 캐시(FR-019) | report-generate 2회째 배치에서 `pipeline_llm_cache_read_tokens` > 0 |

## 헌법 게이트 확인

- **IV**: `docker compose exec ai-batch env | grep ANTHROPIC` → 없음(report-generate만 있음, 008 기동검사와 동일).
- **III**: `grep -rn "usd\|krw 환산" ai/collector ai/batch` 수준의 리뷰 체크 — `ai/` 전체 환산 코드 0. 예외는 `jobs/stream_realtime.py`(T040) 하나 — 환산은 허용하되 rate는 `fx:usdkrw:last` 읽기만, **환율 원천 직접 조회·자체 캐시 코드 0** (ArchUnit 상응 검사는 Python이라 리뷰·테스트(T061)로 대체).
