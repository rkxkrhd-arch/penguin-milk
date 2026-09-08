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

## 성능 실측 절차 (T057 초안)

일일 배치의 총 소요는 새 측정 코드 없이 스케줄러가 남기는 흔적 두 곳에서 읽는다.

1. 로그 마지막 줄 — `infra/scheduler/pipeline-daily.sh`는 어떻게 끝나든 `trap`이 마지막 줄을 쓴다. `tail -1 /data/pipeline-logs/daily-<YYYY-MM-DD>.log` 가 `=== … 완료 · <초>초 ===`이면 그 초가 SC-001의 총 소요이고, `=== … 실패 · 단계 '<svc: 명령>' · 종료코드 <n> · <초>초 ===`이면 어느 단계에서 얼마 만에 죽었는지가 그 줄에 있다. 단계별 소요는 `--- HH:MM:SS <svc>: …` 헤더 줄 사이의 시각 차로 구한다.
2. Pushgateway 지표 — 같은 사실을 `pipeline_daily_result`(0 성공/1 실패)·`pipeline_daily_duration_seconds`·`pipeline_daily_last_run_timestamp`로 `job="pipeline_daily", partition="<날짜>"` 라벨에 보낸다. Grafana `파이프라인` 대시보드의 "체인 전체 소요 시간" 패널이 이 값이고, 1시간 게이트는 `pipeline_daily_duration_seconds < 3600`으로 판정한다.
3. 임베딩 처리량은 T054 실측을 인용한다 — e5-small **15.4건/초**(2026-09-01 us 파티션 518건, MiniLM-L12-v2 59.7건/초와 대조). 하루 약 4,400건이면 약 4.8분으로 1시간 게이트 안에 여유가 있다. 재측정이 필요하면 `ai-batch` 단계의 헤더 줄 사이 시각 차를 그 파티션의 `raw/news` 행 수로 나눈다.
4. 실제 토큰 수·비용은 `pipeline_llm_credits{country,date}`(report-generate가 배치 끝에 push)로 읽는다. 단위는 달러가 아니라 GMS 크레딧이다(T067). 예비 A/B(T055)에서 `gemini-2.5-flash-lite`는 토픽당 1크레딧이었다.

## SC 대조표 (T058 초안)

측정 값의 단위는 인용한 태스크의 것을 그대로 쓴다. T048은 **기사 단위**, T054·T072는 **군집 단위**라 같은 이름의 지표라도 값이 크게 다르다 — 표에서 단위를 밝힌다. "백필 후"는 `data` 프로파일 위에서 실데이터 백필(T060 전제)이 끝나야 측정할 수 있다는 뜻이다.

| SC | 요구 | 측정 방법(명령 또는 SQL) | 근거 데이터 위치 | 현재 값 | 판정 |
| --- | --- | --- | --- | --- | --- |
| SC-001 | 일일 배치 1시간 이내, 09:00 KST 전 토픽 노출 100%(장애일 제외) | 위 절 1·2 — `tail -1 daily-<날짜>.log`, `pipeline_daily_duration_seconds < 3600`. 노출 시각은 `SELECT max(generated_at) FROM topic WHERE occurred_on='<날짜>'` | `/data/pipeline-logs/`, Pushgateway `job=pipeline_daily`, Grafana "체인 전체 소요 시간" | 미측정. 2026-09-03 첫 수동 실행은 배포 중 컨테이너 재생성으로 85분에 끊겼다(스크립트 주석) | 백필 후 — `data` 프로파일에서 체인이 한 번 완주해야 한다 |
| SC-002 | 노이즈 ≤ 30%, 군집당 문서 5~50 | `pipeline_cluster_noise_ratio{country,date}`, `pipeline_cluster_doc_count` 히스토그램. SQL 대조: `SELECT count(*)::float / count(DISTINCT cluster_id) FROM topic_article a JOIN topic t ON t.id=a.topic_id WHERE t.occurred_on='<날짜>'` | Pushgateway `job=ai-batch`, T072 커밋 `76c8469` 본문 | 노이즈 kr 25.4 · de 46.5 · us 51.4 · cn 63.6%(T072, 2026-09-01 하루치, 군집 단위). `min_cluster_size` 스윕 2→38.6% · 3→51.4%(T054). 군집당 문서 ≈ 6.9(T072 `topic_article` 456 / `topic` 66행) | **미달·목표치 재검토 중(T068)** — 최소 파라미터에서도 38.6%라 30%는 도달 불가. 3개월치로 재판정 |
| SC-003 | 근거 기사 ID 검증 통과 ≥ 95%, 노출 토픽 중 근거 0건 = 0 | `pipeline_llm_evidence_pass_ratio{country,date}`. `SELECT count(*) FROM topic t WHERE t.title IS NOT NULL AND NOT EXISTS (SELECT 1 FROM topic_article a WHERE a.topic_id=t.id)` → 0 | Pushgateway `job=report-generate`, T072 커밋 본문 "관통 결과" | 45토픽 전부 제목 생성·실패 0 = 통과율 100%(T072, GMS 실호출 1회분). 근거 0건 토픽 SQL은 미실행 | 부분 확인(하루치) — 백필 후 3개월치로 재산출. T055가 밝힌 사각지대(입력에 있으나 무관한 기사)는 사람 검수(SC-004)로만 잡힌다 |
| SC-004 | 주간 검수 20건 오매핑 0, 제목 적절성 4/5 이상 | Cushion `runbook/pipeline-review.md`(T052)의 표본 추출·판정 기준·기록 양식 | 검수 기록(Cushion 런북 하단), 메트릭 아님 | 미측정 | 백필 후 — 실토픽 20건 표본이 있어야 한다(T060·T066·T055 검수와 같은 표본으로 한 번에) |
| SC-005 | 노출 토픽 100% 확신 임계 이상, 매크로 무변동일 간접 매핑 0 | `SELECT count(*) FROM topic WHERE title IS NOT NULL AND impact='indirect' AND confidence < 0.4` → 0(`INDIRECT_MIN_CONF`, `ai/common/config.py`. 직접 매핑 임계 `DIRECT_MIN_RATIO` 0.3은 군집 내 언급 비율이라 저장된 열이 없어 사후 SQL로는 못 보고 단위 테스트로 고정한다). `SELECT occurred_on, count(*) FROM topic WHERE impact='indirect' GROUP BY 1`을 `macro_daily`의 변동일(`change_pct`가 σ₂₀ 기준 유의)과 대조 | PostgreSQL `topic`·`macro_daily`, T065 실측 기록(tasks.md) | 간접 매핑이 최근 8거래일 중 5일 발동, 전부 변동일(9/1 유가 Δ+5.46% → `oil` 0.80, 8/24 금리 Δ−0.47% → 반도체·자동차 down 0.50)(T065, 200일 실데이터). 확신 임계 SQL은 미실행 | 부분 확인 — 임계 SQL은 백필 후 실행. 무변동일 0건은 8일 관측으론 표본이 작다 |
| SC-006 | 현재가 → 화면·랭킹 30초, 환율 고시 → 전체 재계산 1시간 | quickstart US2 — 목 시세 주입 시각과 Redis `price:us:NVDA`의 `asOf`·`ranking:live` 갱신 시각 차. 환율은 `SELECT max(as_of) FROM fx_rate`와 stream-realtime 재계산 로그의 시각 차 | Redis, PostgreSQL `fx_rate`, `stream-realtime` 컨테이너 로그, T041·T061 | T041 목 스트림 통합 검증 통과(수치는 기록하지 않았다). 산식은 T061 테스트로 고정 | 목 통과 — 백필 후 실 KIS 스트림(`collector-price`)으로 재측정. 지연 수치를 이번엔 적는다 |
| SC-007 | 미니 백필 1시간 이내, 재개 시 중복 토픽 0, 비용 한도 | `backfill.run` 로그의 `skip — _SUCCESS 있음` 줄 수와 총 소요. `SELECT cluster_id, industry, count(*) FROM topic GROUP BY 1,2 HAVING count(*)>1` → 0행. 비용은 `sum(pipeline_llm_credits)` | 백필 컨테이너 로그, PostgreSQL, Pushgateway | T047 목 90일 검증 통과(중단→재실행 토픽 수 동일·중복 0). 비용 단위가 달러에서 GMS 크레딧으로 바뀌었다 — 예비 A/B 기준 3개월 ≈ 2,700 크레딧, 가드 60,000(data-model §4) | 목 통과 — 실데이터 백필 자체가 측정이다. 스펙의 "$40"은 크레딧 기준으로 문구 정정이 필요하다(T060 때 함께) |
| SC-008 | 같은 날짜 재실행 산출물 차이 0, 같은 시드 군집 동일 | quickstart US1 멱등 절 — 재실행 전후 `SELECT count(*), md5(string_agg(cluster_id \|\| coalesce(title,''), ',' ORDER BY id)) FROM topic WHERE occurred_on='<날짜>'` 동일. US5 재현성 — `topics` Parquet 2회 diff 0 | PostgreSQL, HDFS `topics/<country>/<날짜>`, `ai/tests`(cluster_id·멱등 테스트) | 단위 테스트 통과(`pytest` 319 passed, T072). T072에서 `_SUCCESS`를 PG 적재 전에 쓰던 순서를 고쳐 재실행 스킵이 데이터 유실을 덮지 않게 했다. 실배치 2회 실행·Parquet diff는 미실시 | 부분 확인 — T053(US5 5개 시나리오)에서 실행 |
| SC-009 | LLM API 키 있는 컨테이너 1, 서빙 중 LLM 호출 0 | `for s in collector-batch spark-client ai-batch report-generate; do docker compose exec $s env \| grep -c GMS_KEY; done` → report-generate만 1. `grep -rliE "anthropic\|gms" backend/src/main` → 0 | compose 환경 변수, 코드 | 코드 기준 확인 — `GMS_KEY`는 `ai/report/run.py`만 읽고 `backend/src/main`에 LLM 참조 0건(이 문서 작성 시 grep) | 코드 통과 — 컨테이너 env 검사는 `data` 프로파일 기동 후 1회 |
| SC-010 | 스냅샷 결손을 0으로 채운 사례 0 | `SELECT count(*) FROM financial_snapshot WHERE per=0 OR pbr=0 OR revenue_yoy=0 OR op_yoy=0 OR op_margin=0 OR debt_ratio=0` → 0 | PostgreSQL `financial_snapshot`, T045·T069 | T045 목 48행 검증에서 0건. T069로 JPM 분기 매출이 NULL 대신 `RevenuesNetOfInterestExpense`에서 채워진다(EDGAR 실측) | 목 통과 — 실 EDGAR·DART 48종목 적재 후 같은 SQL 재실행 |
| SC-011 | 업종 커버리지 국가별 기록일 100%, 위젯·광고 개체명 오매핑 0 | `count by (country) (pipeline_industry_coverage_ratio)`가 매 배치일 5개국 모두 존재. 오매핑은 SC-004 검수 표본에서 매체 개체명 기인 건수. `pipeline_media_excluded_entities{source}` > 0 관찰 | Pushgateway `job=ai-batch`, [t048-coverage-measurement.md](t048-coverage-measurement.md), 검수 기록 | 기사 단위 라벨 없음 93.8%(T048, 게이트 도입 전) → 게이트 후 군집 단위 라벨 94%(T054, `min_cluster_size` 3). 국가별 기록은 코드 경로 존재(T050), 연속 기록일은 미측정. 오염 제외는 `pipeline_media_excluded_entities`로 방출 | 부분 확인 — 기록일 비율과 오매핑 0건은 백필 후·검수 표본 후 |
| SC-012 | 재실행 후 정식 제목 변경 사례 0 | 재실행 전 `\copy (SELECT id, title FROM topic WHERE title IS NOT NULL ORDER BY id) TO before.csv`, 후 같은 쿼리 → `diff` 0줄. report-generate 로그의 LLM 호출 수 0 | PostgreSQL, `report-generate` 로그, `ai/tests`(cluster_id 결정성) | `cluster_id` 결정성은 단위 테스트로 고정(T008). 실배치 재실행 대조는 미실시 | 부분 확인 — SC-008과 같은 재실행에서 함께 측정 |

**요약**: 12건 중 실데이터로 값이 있는 것은 SC-002·003·005·009·011 다섯이고, 그중 SC-002는 목표치 자체가 도달 불가로 판명돼 T068에서 재검토 중이다. SC-006·007·010은 목 데이터 통합 검증만 통과했고, SC-001·004는 아직 값이 없다. 남은 측정은 전부 같은 전제 하나로 묶인다 — `data` 프로파일 위에서 실데이터 백필이 한 번 끝나는 것(T060).
