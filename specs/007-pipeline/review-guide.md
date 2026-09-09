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

Redis 계약: `price:{mkt}:{code}` = `"price|prevClose|asOfEpochSeconds"`, TTL 300s (001 공유 계약 ③, `test_price_redis_value_format`·`test_price_key_and_ttl`·`test_price_ttl_outlives_one_poll_cycle`).

> TTL은 2026-09-09에 60s → 300s로 올렸다. 수집기가 48종목을 돈 **뒤에** 60초를 쉬므로 한 종목의
> 갱신 간격이 `루프 + 60초`가 되고, TTL이 60초면 매 주기마다 루프 시간만큼 키가 빈다. 그 구간의
> 요청이 `QUOTE_UNAVAILABLE`로 막혀 운영에서 503이 주기적으로 떴다. **001 오너 확인 대상.**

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

---

## 8. T055·T066 검수 시트 (2026-09-04 추가)

T055(실토픽 20건 사람 검수)와 T066(국가 판정 표본 검수)은 같은 표본 20건으로 한 번에 처리한다. 주간 검수의 원칙과 한 건당 3분 판정 절차는 Cushion 런북 `runbook/pipeline-review.md`에 이미 있으므로, 이 절에는 그 런북에 없는 세 가지만 둔다. 국가와 업종으로 층화한 추출 SQL, 두 태스크가 각각 노리는 사각지대를 판정하는 항목, 그리고 조치 열이 있는 기록 양식이다. 백필 데이터가 들어오면 8.1의 SQL을 실행하고 8.3의 표를 채우는 것만으로 검수를 시작할 수 있다.

### 8.1 표본 20건 추출 SQL

런북 §1은 확신 임계와 매핑 경로로 층화한다. 여기서는 국가 5개와 업종 6개로 층화한다. T066은 국가마다 표본이 있어야 오배정 빈도를 말할 수 있고, T055는 업종이 한쪽에 몰리면 제목 품질을 한 업종에 대해서만 재게 되기 때문이다.

방식은 다음과 같다. 국가마다 업종별로 한 건씩 먼저 뽑고(업종 없음도 한 칸으로 센다), 국가당 4건까지 채운다. 어느 국가에 4건이 안 되면(cn·jp·de는 열람 전용국이어서 토픽이 적을 수 있다) 나머지 국가에서 무작위로 채워 20건을 맞춘다. `setseed`로 시드를 고정했으므로 같은 기간을 다시 실행하면 같은 20건이 나온다. 다중 업종 토픽은 같은 `cluster_id`가 업종별 행으로 들어오므로 두 행이 함께 뽑힐 수 있는데, 그때는 둘 다 판정한다.

컬럼명은 `specs/001-foundation/schema.sql` 그대로다. `topic`의 `country_code`·`industry`·`impact`·`confidence`·`title`, `topic_article`의 `title`·`source`·`source_country`·`url`, `topic_company`를 거친 `company`의 `market`·`name`을 쓴다.

```sql
-- 한 세션에서 순서대로 실행한다. setseed는 같은 세션의 random()에만 적용된다.
SELECT setseed(0.007);

CREATE TEMP TABLE review_sample AS
WITH pool AS (
    SELECT t.id, t.cluster_id, t.country_code, t.industry, t.impact, t.confidence,
           t.occurred_on, t.title,
           row_number() OVER (PARTITION BY t.country_code, t.industry ORDER BY random()) AS rn_cell
    FROM topic t
    WHERE t.occurred_on BETWEEN DATE '2026-06-01' AND DATE '2026-08-31'  -- 백필 기간으로 바꾼다
      AND t.title IS NOT NULL   -- T055는 정식 제목이 있는 토픽만 본다 (NULL = 폴백)
),
ranked AS (
    SELECT p.*,
           row_number() OVER (PARTITION BY country_code ORDER BY rn_cell, random()) AS rn_country
    FROM pool p
)
SELECT id, cluster_id, country_code, industry, impact, confidence, occurred_on, title
FROM ranked
ORDER BY (rn_country <= 4) DESC, random()   -- 국가당 4건을 먼저, 부족분은 전체에서 무작위로
LIMIT 20;

-- 시트 1: 표본 분포. 국가 5개에 고루 들어왔는지 여기서 확인한다.
SELECT country_code, industry, count(*) FROM review_sample GROUP BY 1, 2 ORDER BY 1, 2;

-- 시트 2: 토픽마다 근거 기사와 직접 매핑 종목. 판정은 이 결과를 보고 한다.
SELECT s.id AS topic_id, s.country_code, s.industry, s.impact, s.confidence,
       s.title AS topic_title,
       a.title AS article_title, a.source, a.source_country, a.published_at, a.url,
       (SELECT string_agg(c.market || ':' || c.name, ', ' ORDER BY c.market, c.name)
          FROM topic_company tc JOIN company c ON c.id = tc.company_id
         WHERE tc.topic_id = s.id) AS companies,
       -- 직접 매핑인데 기사 제목에 매핑 종목 이름이 하나도 없다 = 본문 개체명으로 통과한 기사 후보 (8.2 항목 4)
       s.impact = 'direct'
       AND NOT EXISTS (SELECT 1 FROM topic_company tc JOIN company c ON c.id = tc.company_id
                        WHERE tc.topic_id = s.id AND a.title ILIKE '%' || c.name || '%')
           AS name_not_in_title
FROM review_sample s
JOIN topic_article a ON a.topic_id = s.id
ORDER BY s.country_code, s.industry, s.id, a.published_at;
```

`name_not_in_title`은 `company.name`과 제목을 단순 비교한 힌트일 뿐이다. 영문 기사에 한국어 회사명은 잡히지 않으므로, 이 열이 참인 행을 먼저 열어 보는 순서 정도로만 쓴다.

### 8.2 판정 항목

런북 §2의 세 가지(업종이 맞나, 방향이 맞나, 제목이 기사에 있는 내용인가)는 그대로 본다. 이 표본에서는 다음 네 가지를 추가로 판정한다. "보는 곳"은 시트 2의 열이다.

| # | 항목 | 무엇을 잡는가 | 보는 곳 | 판정 값 |
| --- | --- | --- | --- | --- |
| 1 | 제목 적절성 (T055) | 40자 제목이 근거 기사 묶음 전체를 대표하는가. 목표는 20건 중 16건 이상(4/5)이다 | `topic_title`과 그 토픽의 `article_title` 전부 | 적절 / 부적절 |
| 2 | 근거 기사가 실제로 관련이 있는가 (T055 사각지대) | `validate_evidence`(`ai/report/run.py:44`)는 `evidence_article_ids`가 입력의 부분집합인지만 본다. 입력에 있으나 토픽과 무관한 기사를 근거로 삼아도 통과한다. 예비 A/B에서 `gpt-4.1-nano`가 감미료 기사로 반도체 시황을 지어내고도 이 검증을 통과했다 | `topic_title`과 각 `article_title` | 관련 / 무관(어느 기사인지 적는다) |
| 3 | 국가 오배정 (T066) | 국가는 ① 매핑 종목의 시장 → ② GKG V1Locations 첫 위치 → ③ 매체 국적 순으로 정한다(`ai/batch/relevance.py` `decide_country`). ②가 첫 위치 하나만 보기 때문에 `rttnews.com`의 "Japanese Market Modestly Lower"가 `de`로 갔다. `country_code`가 기사가 다루는 시장·지역과 다른 건수를 센다 | `country_code`와 `article_title`·`source`·`source_country`·`companies` | 일치 / 오배정(맞는 국가를 적는다) |
| 4 | 본문 개체명 게이트 오탐 | GDELT는 웹페이지 전체에서 개체명을 뽑으므로, 제목만 보면 무관한 기사가 직접 매핑으로 게이트를 통과한다(`minyu-net.com` 지역 라멘 기사). `topic_article`에 본문이 없어 `url`을 열어 그 회사가 실제로 언급되는지 확인한다 | `name_not_in_title`이 참인 행의 `url` | 실제 언급 / 오탐 |

항목 3에서 V1Locations 값 자체는 DB에 남지 않는다(`topic_article`에 지역 컬럼이 없다). 어느 단계가 국가를 정했는지는 다음과 같이 추정한다. `companies`에 시장이 하나뿐이면 ①이 정한 것이다. `companies`가 비어 있거나 시장이 KR·US 둘 다이면 ②로 내려간 것이고, 이때 `source_country`와 `country_code`가 다르면 ②(첫 위치)가 정한 것이 확실하다. 둘이 같으면 ②와 ③을 구분할 수 없으므로 사유에 "②/③ 불명"이라고 적는다.

### 8.3 기록 양식

한 표에 20행을 채운다. 판정 열 네 개는 8.2의 번호 순서이고, 문제가 없으면 ○, 있으면 ×를 적고 사유 열에 근거를 남긴다.

| 토픽 ID | 국가 / 업종 | ① 제목 | ② 근거 | ③ 국가 | ④ 게이트 | 사유 | 조치 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| (예시) 4821 | de / semiconductor | ○ | ○ | × | ○ | rttnews.com 일본 시황 기사인데 V1Locations 첫 위치가 독일이어서 de로 감. 맞는 국가는 jp | 없음 |
|  |  |  |  |  |  |  |  |

조치 열에는 다음 셋 중 하나만 쓴다.

- **사전 수정**: `alias.csv`·`foreign_industry.csv`·`ticker_industry.csv` 등 `ai/dictionaries/`를 고쳐 해결되는 오매핑이다. 형식과 금지 규칙은 `contracts/dictionaries.md`에 있다.
- **블랙리스트**: 특정 키워드가 토픽을 계속 오염시켜 `keyword_blacklist`(FR-013)에 올려야 하는 경우다. 매체 하나에만 붙는 개체명은 §2 ①의 매체 단위 제외가 이미 걸러내므로 여기에 올리지 않는다.
- **없음**: 기록만 남긴다. 국가 오배정(③)과 게이트 오탐(④)은 개별 건을 고칠 수단이 없고 건수를 모아 규칙을 바꿀지 판단하는 재료이므로 언제나 "없음"이다. 근거 무관(②)이 프롬프트 문제이면 역시 "없음"으로 두고 집계에서 본다.

표 아래에 집계 다섯 줄을 남긴다. 제목 적절 n/20, 근거 무관 n건, 국가 오배정 n건(국가별 내역과 ②가 정한 것으로 확인된 건수), 게이트 오탐 n건, 그리고 T066 판단(개선 여지가 있는 후보는 상위 N개 위치 다수결과 매체 국적 가중이다. 20건 중 오배정이 몇 건 이상이면 손볼지는 첫 검수 결과를 보고 정한다). 기록은 런북 §5 방식대로 `runbook/pipeline-review.md` 아래에 누적한다.
