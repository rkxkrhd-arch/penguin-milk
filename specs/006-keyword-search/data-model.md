# Data Model: 펭귄밀크 뉴스 키워드 검색 (006)

**Date**: 2026-09-02 | **Plan**: [plan.md](./plan.md)

**006은 새 테이블·컬럼을 만들지 않는다.** 스키마의 진실은 `specs/001-foundation/schema.sql` 하나이고(R-09), 여기 적는 것은 **006이 그 스키마를 어떻게 읽는가**다. 데이터를 쓰는 쪽은 전부 007이다.

---

## 읽는 테이블

| 테이블 | 006이 쓰는 이유 | 쓰는 컬럼 | 채우는 쪽 |
|---|---|---|---|
| `keyword` | 매칭 대상(FR-002 ①) | `id`·`term`·`term_jamo`·`doc_freq` | 007 |
| `keyword_alias` | 별칭 → 대표 키워드 / 종목(FR-002 ②·FR-016) | `alias`·`keyword_id`·`company_id` | 007 |
| `topic` | 결과 행(FR-003), 제목 매칭(FR-002 ④) | `id`·`occurred_on`·`country_code`·`industry`·`direction`·`impact`·`title` | 007 |
| `topic_keyword` | 키워드 → 토픽 연결, 결과 행의 칩 | `topic_id`·`keyword_id`·`weight` | 007 |
| `topic_company` | 종목 스코프(FR-014) | `topic_id`·`company_id`·`occurred_on` | 007 |
| `keyword_related` | `함께 언급된` 칩(FR-015) | `keyword_id`·`related_keyword_id`·`rank` | 007 |
| `keyword_daily` | 추이 그래프(FR-007), 급증 제안(FR-009) | `keyword_id`·`obs_date`·`doc_count` | 007 |
| `topic_article` | 근거 기사 제목 강조(FR-011, SHOULD) | `topic_id`·`title` | 007 |
| `company` | 종목 바로가기(FR-016) | `company` 패키지를 통해서만 | 001/007 |

**쓰기 없음.** 006은 조회 전용이다. 검색 로그·최근 검색어는 스펙 Out of Scope(헌법 I).

---

## 006이 쓰지 않는 것

의도적으로 읽지 않는 컬럼이 있다. 나중에 "왜 안 썼지" 하지 않도록 적어 둔다.

- **`topic.summary`·`topic_article` 본문** — FR-002 ④가 제목까지만 허용한다. 요약·본문의 자유 문장 검색은 헌법 V가 막는 방향이다.
- **`topic.confidence`·`prompt_version`·`generated_at`** — 결과 행에 안 나온다.
- **`keyword_blacklist`** — 블랙리스트 단어는 애초에 `keyword`에 없다(007이 거른다). 006이 다시 거를 필요가 없다. 검색하면 자연히 0건 + 제안으로 간다(Edge Case).
- **`keyword_daily.spike_ratio`** — 007이 계산해 둔 값이지만 FR-007의 급증 판정은 **006이 조회한 90일 창의 평균 대비 2배**다. 두 값의 창이 다를 수 있어 006은 자기 창에서 다시 판정한다.
- **`topic_keyword.weight`** — 결과 행의 칩 정렬에만 쓴다(가중치 내림차순). 매칭 판정에는 쓰지 않는다.

---

## 라벨 없는 토픽은 결과에서 뺀다

`topic`의 CHECK 제약이 `industry`·`direction`·`impact`·`confidence`를 **전부 NULL이거나 전부 NOT NULL**로 묶는다. 업종 라벨이 없는 군집은 저장은 되되 화면에 나오지 않는다(007 FR-014).

계약 `TopicRow`는 `industry`·`direction`·`impact`를 **필수**로 요구한다. 따라서 모든 토픽 조회에 `WHERE t.industry IS NOT NULL`이 붙는다. 002 `CompanyTopicRepository.findRelated`가 이미 같은 조건을 쓴다 — 같은 규칙이다.

---

## 파생 값 — DB에 없고 006이 만드는 것

| 값 | 어디서 | 규칙 |
|---|---|---|
| 검색어 정규화형 | `KeywordMatcher` | 소문자 · trim · 공백 분리 ([search-matching.md](./contracts/search-matching.md)) |
| 검색어 자모형 | `Jamo.decompose` | 001 `contracts/jamo-decomposition.md` |
| 매칭 키워드 집합(≤10) | `SearchRepository` + `KeywordMatcher` | R-03 정렬 |
| 매칭 단어 수 | 토픽 쿼리 | 다중 단어 교집합 우선 정렬(R-04) |
| `total` / `hasMore` | `SearchRepository` | `COUNT(*)` / `LIMIT 21` |
| `daily[].spike` | `SearchService` | 조회한 90일 창 평균의 2배 이상 |
| 급증 제안 3개 | `SearchRepository` | 최근 7일 합 ÷ 90일 평균 내림차순(FR-009) |
| `company.priceKrw` | **`company` 패키지** | 006이 계산하지 않는다(R-08) |

---

## 목 데이터 — 001 `seed/R__004_topics.sql`

007이 오기 전까지의 사전은 001 T026이 이미 만들어 뒀다. 006이 새로 만들지 않는다(R-10).

| 채우는 것 | 006 시나리오 커버 |
|---|---|
| `keyword` 17행 + `term_jamo` 손계산 | `반도`→`반도체` 부분 일치, `반도채` 오타 |
| `keyword_alias` 8행 | `fed`·`연준`→`금리`, `semiconductor`·`칩`→`반도체`, `nvda`·`엔비디아`→NVDA(종목) |
| `topic` 30행 (라벨 24 + 무라벨 6) | 5개국 × 6업종, 최신순 정렬·필터 |
| `topic_keyword`·`topic_company`·`topic_article` | 결과 행 칩, 종목 스코프, 기사 강조 |
| `keyword_related` | 공출현 칩 — 3개 미만 숨김 케이스 포함 |
| `keyword_daily` 90일 | 추이 그래프, `관세` 급증 제안 |

**보강이 필요할 수 있는 하나**: 대표 키워드에는 없고 `topic.title`에만 있는 표현으로 검색되는 케이스(FR-002 ④ · 시나리오 9). tasks 단계에서 현재 목이 이미 만족하는지 확인하고, 아니면 seed에 한 건 더한다 — **001 소유 파일이므로 별도 MR**이다.
