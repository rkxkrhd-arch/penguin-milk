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
| 노이즈 비율·통과율 메트릭 | **40~70%** · ≥ 95% (`curl ai-batch:.../metrics`). 노이즈는 절대 품질 바가 아니라 이상 감지 지표다(T068, 2026-09-09) — 구 목표 `≤ 30%`는 실데이터에서 도달 불가로 폐기했다 |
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
- 1시간 이내, 비용은 **GMS 크레딧**으로 센다(달러가 아니다 — 2026-09-03 전환). 동결 구간 18 거래일이 약 15,000 크레딧이었고 팀 총량 10만의 15%다.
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

## 성능 실측 절차 (T057 초안)

일일 배치의 총 소요는 새 측정 코드 없이 스케줄러가 남기는 흔적 두 곳에서 읽는다.

1. 로그 마지막 줄 — `infra/scheduler/pipeline-daily.sh`는 어떻게 끝나든 `trap`이 마지막 줄을 쓴다. `tail -1 /data/pipeline-logs/daily-<YYYY-MM-DD>.log` 가 `=== … 완료 · <초>초 ===`이면 그 초가 SC-001의 총 소요이고, `=== … 실패 · 단계 '<svc: 명령>' · 종료코드 <n> · <초>초 ===`이면 어느 단계에서 얼마 만에 죽었는지가 그 줄에 있다. 단계별 소요는 `--- HH:MM:SS <svc>: …` 헤더 줄 사이의 시각 차로 구한다.
2. Pushgateway 지표 — 같은 사실을 `pipeline_daily_result`(0 성공/1 실패)·`pipeline_daily_duration_seconds`·`pipeline_daily_last_run_timestamp`로 `job="pipeline_daily", partition="<날짜>"` 라벨에 보낸다. Grafana `파이프라인` 대시보드의 "체인 전체 소요 시간" 패널이 이 값이고, 1시간 게이트는 `pipeline_daily_duration_seconds < 3600`으로 판정한다.
3. 임베딩 처리량은 T054 실측을 인용한다 — e5-small **15.4건/초**(2026-09-01 us 파티션 518건, MiniLM-L12-v2 59.7건/초와 대조). 하루 약 4,400건이면 약 4.8분으로 1시간 게이트 안에 여유가 있다. 재측정이 필요하면 `ai-batch` 단계의 헤더 줄 사이 시각 차를 그 파티션의 `raw/news` 행 수로 나눈다.
4. 실제 토큰 수·비용은 `pipeline_llm_credits{country,date}`(report-generate가 배치 끝에 push)로 읽는다. 단위는 달러가 아니라 GMS 크레딧이다(T067). 예비 A/B(T055)에서 `gemini-2.5-flash-lite`는 토픽당 1크레딧이었다.

## SC 대조표 (T058, 2026-09-10 실측)

측정 값의 단위는 인용한 태스크의 것을 그대로 쓴다. T048은 **기사 단위**, T054·T072는 **군집 단위**라 같은 이름의 지표라도 분모가 다르다. 아래 값은 백필 구간(2026-06-17~07-03, 거래일 13일·군집 3,336)과 2026-09-09·09-10 일일 배치 두 번의 완주에서 가져왔다. 판정의 근거와 조건은 [t060-open-gate-2026-09-10.md](t060-open-gate-2026-09-10.md)에 있다.

| SC | 요구 | 측정 방법 | 실측값 (2026-09-10) | 판정 |
| --- | --- | --- | --- | --- |
| SC-001 | 배치 1시간 이내 · 09:00 KST 전 노출 100% | `tail -1 daily-<날짜>.log` · `pipeline_daily_duration_seconds` | 440초 · 845초 (게이트의 12%·23%) / 노출은 09:50·10:15 | **부분 미달** |
| SC-002 | 군집당 평균 문서 5~50 · 노이즈 40~70%(T068) | `topic`⋈`topic_article`을 **군집 단위**로 · `pipeline_cluster_noise_ratio` | 평균 6.0건(2~73, 군집 3,430) · 노이즈 61.1%(백필)·44%(cn 09-09) | 통과 |
| SC-003 | 근거 ID 통과율 95% 이상 · 근거 0건 노출 토픽 0 | `report.run` 파티션 로그 · `pipeline_llm_evidence_pass_ratio` | 95.0%(2,656/2,795) · 0건 | 통과 |
| SC-004 | 주간 검수 20건 오매핑 0 · 제목 4/5 이상 | 층화 표본 20건 사람 검수 | 오매핑 5건 · 제목 19/20 | **미달** |
| SC-005 | 노출 토픽 100%가 확신 임계 이상 | `topic`에서 **경로별** 임계로 조회(direct 0.3 / indirect 0.4) | 위반 0건 | 통과 |
| SC-006 | 현재가 30초 · 환율 고시 1시간 | Redis `price:*` 갱신 나이 · `ranking:live` | 갱신은 살아 있음(나이 42초). **전파 지연 자체는 미측정** — 서빙(004·005) 소관 | 미측정 |
| SC-007 | 미니 백필 1시간 · 재개 중복 0 · 비용 한도 | `backfill.run` 로그 · `_SUCCESS` 스킵 · `pipeline_llm_credits` | 동결 구간 18 거래일 완주 · 중복 0 · 약 15,000 GMS 크레딧(팀 총량의 15%) | 통과 |
| SC-008 | 같은 날짜 재실행 산출물 차이 0 | 같은 파티션 재실행 후 행 수·`cluster_id` 대조 | 09-09·09-10을 2026-09-10 하루에만 다섯 번 재실행, 산출 동일 | 통과 |
| SC-009 | LLM 키 컨테이너 1 · 서빙 중 호출 0 | `docker inspect`로 `GMS_KEY` **값 길이** 확인 · `test_llm_isolation.py` | 실제 키를 가진 컨테이너 1개(report-generate, 47자) | 통과 |
| SC-010 | 결손을 0으로 채운 사례 0 | `WHERE per=0 OR pbr=0 OR revenue_yoy=0 OR op_yoy=0` | 0건 (48행 중 per 21·pbr 22·매출증감 23·영업이익증감 16만 값, 나머지 NULL) | 통과 |
| SC-011 | 커버리지 국가별 기록 100% · 위젯 오매핑 0 | `pipeline_industry_coverage_ratio{country}` · 검수 20건 | 국가별 기록은 2026-09-10 복구(S15P21E103-210) · 편재 개체명 오매핑 3건은 수정했으나 **재측정 전** | **미달** |
| SC-012 | 재실행 후 정식 제목 변경 0 | 재실행 전후 `id,title` 대조 | 0건 — `UPDATE … WHERE title IS NULL`이 구조로 막는다 | 통과 |

**요약**: 통과 8 · 미달 3 · 미측정 1. **오픈 판정은 조건부 오픈**이다(T060).

미달 셋은 원인이 둘이다. SC-004와 SC-011은 같은 뿌리(편재 개체명 셋 + 별칭 충돌 둘)이고 수정은 들어갔으나 재검수 전이며, SC-001의 미달은 소요가 아니라 노출 시각이고 원인은 파이프라인 밖의 인프라 사슬이다(T057).

**헌법 게이트**도 함께 확인했다 — III: `ai/`에 통화 환산 코드 0건(주석에 "환산 없음"이라 적힌 줄만 걸린다). IV: 실제 키를 가진 컨테이너 1개, `test_llm_isolation.py` 3건 통과.
