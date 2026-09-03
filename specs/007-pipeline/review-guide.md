# 리뷰 가이드: 007 파이프라인 US1·US2·US3

**Date**: 2026-09-01 | **대상 MR**: !55(US1, `c9d5a20`) · !44(US2, `9ad3408`) · !45(US3, `61670fe`) — 전부 dev 머지 완료

세 MR이 설명 없이 머지됐다. 합쳐 4,110줄(구현 2,910줄)이라 나중에 "왜 이렇게 됐지"를 되짚을 근거가 필요하고, 후속 작업자(US4·US5)와 다른 스펙 오너(006 등)가 참조할 곳도 필요해 이 문서를 남긴다.

**이 문서는 판단 근거와 미검증 항목의 목록이다.** 각 결정의 상세는 [`research.md`](research.md)(R1~R13), 형식 계약은 [`contracts/`](contracts/), 실행 절차는 [`quickstart.md`](quickstart.md)에 있다.

---

## 1. 세 스토리가 어떻게 맞물리나

```
                     ┌──────────────── US1: 토픽 공장 ────────────────┐
GDELT · RSS  →  Kafka  →  Spark ETL  →  ai-batch  →  report-generate  →  PostgreSQL
                          (raw/news)    ①~④ 규칙      ⑤ LLM             topic 계열

                     ┌──────────── US2: 시세·환율 ────────────┐
KIS · 수출입은행  →  Kafka  →  Spark 스트림  →  Redis(price·ranking) + fx_rate
                                    └─ 총 평가자산 재계산 → ranking:live

                     ┌──────── US3: 재무 ────────┐
EDGAR · DART  →  financial_fact  →  정규화  →  financial_snapshot → 뷰 industry_metric_avg
```

**접점은 저장소뿐이다.** 세 스토리는 서로의 코드를 부르지 않고, PostgreSQL·Redis·Kafka를 통해서만 만난다. 그래서 병렬 개발이 가능했고 파일 충돌이 0이었다.

| 스토리 | 소비자 | 실제 접점 |
| --- | --- | --- |
| US1 | 005 지구본 · 002 마커·관련 뉴스 · 006 검색 | `topic`·`topic_article`·`topic_company`·`keyword*` 테이블 |
| US2 | 002 차트 · 004 랭킹 · 001 환율 게이트 | Redis `price:*`·`ranking:live`, `fx_rate`·`daily_price`·`macro_daily` 테이블 |
| US3 | 002 참고 지표 스트립·스크리너 | `financial_snapshot`, 뷰 `industry_metric_avg` |

**새로 만든 테이블·Kafka 채널·인프라는 0개다.** 001 스키마와 008 채널 5개를 그대로 쓴다(헌법 V).

---

## 2. US1 — 토픽 공장 (MR !55, 2,302줄)

### 봐야 할 곳 4개

**① 매체 단위 오염 제외 — `ai/batch/keywords.py:33`**

GDELT는 기사 본문이 아니라 웹페이지 전체에서 개체명을 뽑는다. 광고·위젯의 회사명이 그 매체 모든 기사에 붙는다(실측 2026-08-24: 뉴스핌 320건 중 229건 = 72%에 `badminton world federation`).

```python
if total < config.CONTAM_MIN_ARTICLES:
    continue  # 소량 매체 오탐 방지 — 하한 미달은 판정하지 않는다
hit = {e for e, n in per_media_entity[source].items()
       if n / total >= config.CONTAM_DF_THRESHOLD}
```

**상태를 갖지 않는 것이 요점이다.** 매일 그 배치의 기사만으로 재계산하므로 다음 날 0회면 자동 복귀한다. 전역 블랙리스트(FR-013)에 올리면 진짜 배드민턴 뉴스도 같이 죽는다.

**② 간접 매핑 확신식 — `ai/batch/mapping.py:118`**

```python
z = abs(move) / max(config.CONF_K * sigma.get(variable, 0.0), _EPS)
conf = abs(coef) * min(z, 1.0)
```

매크로 키워드는 **어느 변수를 볼지 정하는 게이트**일 뿐이고, 확신은 그날 변동이 평소(σ₂₀)의 몇 배인가와 민감도에서만 나온다. 키워드 개수·빈도는 확신에 들어가지 않는다(FR-010).

`_EPS`는 0나눗셈만 막는다. σ≈0(기준금리 장기 동결 후 첫 변경)이면 cap 1.0이 되는데, **동결 끝의 변경은 최대 확신이 맞다**는 의미론이라 의도된 동작이다.

**③ 환각 통제 — `ai/report/run.py:44`**

```python
def validate_evidence(evidence_ids: list[str], input_keys: list[str]) -> bool:
    if not evidence_ids:
        return False
    return set(evidence_ids) <= set(input_keys)
```

근거 기사 ID를 반드시 출력시키고, 입력에 없던 ID가 하나라도 있으면 결과를 버린다. 재시도 1회 → 실패 시 대표 키워드 나열 제목으로 폴백. **언어 모델이 하나도 안 돌아도 서비스는 동작한다** — 토픽은 ①~④에서 이미 완성되고 LLM은 표현만 얹는다.

**④ 멱등 — 재실행이 무해해야 한다**

파티션은 임시 경로 → rename → `_SUCCESS` 순서로 쓰고, 마커가 있으면 건너뛴다. PostgreSQL은 `UNIQUE NULLS NOT DISTINCT (cluster_id, industry)`에 upsert하되 **정식 제목이 있으면 제목·요약·prompt_version을 건드리지 않는다**(FR-018·SC-012). 이게 성립하려면 `cluster_id`가 실행 간 불변이어야 하므로 후병합까지 끝난 최종 기사 집합에서 결정적으로 도출한다.

### 뒤집어도 되는 결정

| 지점 | 고른 것 | 기각한 것 |
| --- | --- | --- |
| 군집 라이브러리 (R2) | scikit-learn 내장 `HDBSCAN` | `hdbscan` 별도 패키지 — 같은 알고리즘, 의존성 +1, 빌드 이슈 이력 |
| 한국어 형태소 (R3) | `kiwipiepy` | Mecab(Windows 설치 마찰) · Nori(Lucene=Java라 Python 배치에서 못 씀) |
| 토픽 스택 (R11) | 구성요소 직접 조합 | BERTopic — 파티션 독립 실행·결정적 `cluster_id`·키워드 3소스 병합을 전부 내부 우회해야 함 |
| LLM `custom_id` (R6) | `report:{CC}:{date}:{cluster_id}` — 군집 단위 | arch §5-4의 `{industry}` 포함 형식 — 다중 업종 토픽을 업종 수만큼 중복 생성함 |
| 군집 식별자 (R7) | `sha256(정렬된 기사 키)[:16]` | HDBSCAN 내부 라벨(실행 간 비결정) · 대표 키워드 해시(튜닝에 따라 변함) |

> ⚠️ **R6은 `arch/ai-pipeline.md §5-4`와 의도적으로 어긋난 상태다.** arch 정정은 T056에 남아 있다.

---

## 3. US2 — 시세·환율 (MR !44, 934줄) ⚠️ 돈 경로

### 봐야 할 곳 3개

**① 총 평가자산 산식 — 합산 후 1회 반올림**

```
total = 현금 + Σ(수량 × 현재가 × 환율)
```

001 Money 규약대로 **포지션별로 반올림하지 않고 합산 후 1회 HALF_UP**이다. `test_sum_then_round_once`가 이걸 고정한다 — 100.4 + 100.4 → **201**이며, 포지션별 반올림이면 100 + 100 = 200이 되어 실패한다. `test_half_up_rounding`은 x.5가 올림임을 backend `BigDecimal HALF_UP`과 맞춘다.

**② 틀린 값보다 계산 안 하기**

| 상황 | 동작 | 테스트 |
| --- | --- | --- |
| 보유 종목 현재가 없음(캐시 만료) | 그 지갑을 **건너뛴다** | `test_recompute_skips_wallet_with_missing_price` |
| 미국 포지션인데 환율 없음 | 계산하지 않는다(예외) | `test_fr026_usd_without_rate_raises` · `test_recompute_skips_usd_wallet_without_fx` |
| 국내 종목만 보유 | 환율 없이도 계산(환율 = 1) | `test_fr026_domestic_rate_is_one_without_fx` |

**③ 헌법 III 경계 — 환산 코드가 없다**

수집기는 고시값을 `ingest.fx`로 **전달만** 하고, 스트림 잡은 Redis `fx:usdkrw:last`를 **읽기만** 한다. `getUsdKrwRate` 유사 함수를 007 어디에도 만들지 않았다. 환율 게이트는 001 소관이다.

재계산 선별: 현재가 갱신 → **그 종목 보유자만**, 환율 갱신 → **전체**(`test_select_wallets_price_update_only_holders` · `test_select_wallets_fx_update_all`). NF-01(랭킹 점수 = 지갑 평가자산 동일 환율)은 `test_nf01_ranking_score_equals_wallet_valuation`이 지킨다.

Redis 계약: `price:{mkt}:{code}` = `"price|prevClose|asOfEpochSeconds"`, TTL 60s (001 공유 계약 ③, `test_price_redis_value_format`·`test_price_key_and_ttl`).

### 주의

- **테스트 파일은 `ai/tests/test_valuation.py`다** (T061). 산식·선별·Redis 형식을 순수 함수로 분리해 Spark 없이 검증한다
- KIS 토큰 24h 재발급·지수 백오프 코드는 **있지만 테스트가 없다** — 실 API 없이는 검증 불가
- `daily_price` 실데이터 원천이 **미계약**이다. 기본 550일(≈1.5년) 일봉은 현재 `--mock` 시드 고정 랜덤워크다(`ai/collector/batch_daily.py:7`)

---

## 4. US3 — 재무 지표 (MR !45, 874줄)

### 봐야 할 곳 2개

**① 결손은 NULL, 0을 채우지 않는다 (SC-010)**

공시 태그를 못 찾은 지표는 `NULL`로 남긴다. 0으로 채우면 002가 "PER 0"을 정상 값으로 표시하게 되고, 그건 없는 것보다 나쁘다. 테스트가 "0 채움이 일어나지 않는다"를 증명한다.

**② 회계기간 ≠ 공시일**

`financial_fact`는 insert-only로 이전 공시를 보존하고, 회계기간(`fiscal_period`)과 공시일(`disclosed_on`)을 따로 기록한다. **2차 as-of 필터는 공시일 기준**이다 — 회계기간으로 필터하면 아직 공시되지 않은 정보를 과거 시점에 쓰게 된다.

업종 평균은 DB 뷰 `industry_metric_avg`가 담당한다 — 재계산 코드를 만들지 않았다.

### 주의

> ⚠️ **EDGAR us-gaap 태그의 실 API 커버리지가 미확인이다.** `financial_tags.csv`를 실제 `companyfacts` 응답으로 검증하려 했으나 그 작업이 중단됐다. 미국 8종목 대상 커버리지 확인이 남아 있다. DART 계정과목도 키 없이 문서 기준 초안이다.

---

## 5. 검증된 것과 안 된 것

```
pytest  149 passed, 5 deselected   (세 스토리 병합 상태)
ruff    All checks passed
```

**세 브랜치를 각각 돌렸을 때는 셋 다 통과였으나, 합쳐서 돌리자 4개가 실패했다.**

1. `ModuleNotFoundError: No module named 'numpy'` — `test_run_partition`이 `batch.cluster`를 실제로 도는데 numpy·scikit-learn이 런타임 의존성에만 있고 개발 설치 목록에 없었다. 문서대로 dev 환경을 만든 사람에게는 실패했을 상태
2. ruff 결과가 실행 위치에 따라 갈림 — `jobs/etl_news.py`의 지연 임포트에서 `common`의 first-party 판정이 cwd에 따라 달랐다

둘 다 `35544df`로 고쳤다. **교훈: 브랜치 단독 검증은 통합을 보장하지 않는다.** 앞으로 병렬 작업을 합칠 때는 머지 전 통합 실행을 절차로 둔다.

### 미검증 목록 — 149개가 덮은 것은 규칙 로직과 배선까지다

| 항목 | 왜 못 했나 | 해소 시점 |
| --- | --- | --- |
| 실제 임베딩 모델 | 테스트는 결정적 가짜 인코더 주입 | `data` 프로파일 |
| Spark ETL·스트림 잡 실행 | PySpark 실행 환경 없음 | 〃 |
| Kafka·Redis 실전송 | 브로커 없음 | 〃 |
| 실 LLM 호출 | `--mock`만 검증 | 〃 + API 키 |
| `test_pg_upsert.py` 5개 | `integration` 마커 — PostgreSQL 필요 | `PG_DSN=... pytest -m integration` |
| 실 GDELT·RSS·KIS·EDGAR 폴링 | 외부 원천·키 | 실데이터 연결 |

**첫 관문은 노이즈 비율이다.** 가짜 인코더로 검증한 군집화가 실 임베딩에서도 같은 형태인지 모르며, SC-002의 노이즈 30% 이하를 실데이터에서 맞출 수 있는지가 US1의 진짜 시험이다.

---

## 6. 헌법 준수 근거

| 원칙 | 어떻게 지켰나 | 검사 방법 |
| --- | --- | --- |
| **IV LLM 격리** | `anthropic`을 `ai/report/requirements.txt`에만 넣어 다른 이미지엔 패키지 자체가 없다(빌드 단계 강제). 실제 임포트도 `_call_batches_api` 내 지연 임포트 1곳 | `grep -rn "import anthropic" ai jobs` → 1건 |
| **III 환율 단일 통과** | 007에 환산·캐시 코드 없음. 수집은 전달만, 스트림은 `fx:usdkrw:last` 읽기만 | 코드 리뷰 (Python이라 ArchUnit 대체) |
| **V 단순성** | 새 테이블·채널·인프라 0. sklearn 내장으로 의존성 -1 | `git diff` 대상 파일 |
| **IX 테스트** | US1·US2 모두 테스트 커밋이 구현 커밋보다 앞 | US1 `86ce01b` → `926cdf1`, US2 `7655518` → `f8fdf0a` |
| 추가 제약 — 확정 상수 | 튜닝값 리터럴 0건, 전부 `ai/common/config.py` 경유 | `grep -rn "0\.3\|0\.4\|0\.7\|0\.95" ai/batch ai/collector ai/report jobs` |

---

## 7. 다른 오너에게 넘길 항목

| 대상 | 내용 |
| --- | --- |
| **006 오너** | `keyword_daily.spike_ratio`의 생산자가 미정이라 현재 `None`으로 적재한다. 006 급증 제안이 이 값을 소비하는데, 007 배치 산출인지 006 조회 시 계산인지 결정이 필요하다 (analyze M3) |
| **008 담당** | ① `pm`에 Jenkins·`data` 프로파일 기동 시점 — 위 미검증 항목 전부가 여기 걸려 있다 ② 단명 배치(ai-batch·report-generate)의 Prometheus 수집 방법 — 현재 `PUSHGATEWAY_URL` 있으면 push, 없으면 로그 폴백으로 짜뒀으나 컨테이너 목록에 pushgateway가 없다 ③ FR-028 "LLM 생성물 백업"이 백업 잡에 실제로 있는지 |
| **007 오너(자신)** | 사전 6종 완성(T059)이 커버리지 실측(T048)의 유일한 선행 조건이다. 현재 `alias.csv` 등은 시드 몇 행뿐이다 |
