# Data Model: 펭귄밀크 뉴스 페이지 — 지구본과 오늘의 토픽 (005-news-globe)

**Phase 1** · 2026-09-02 · [plan.md](plan.md)

**005는 새 엔티티를 만들지 않는다.** spec.md Key Entities가 *"새 엔티티를 정의하지 않는다. 001 Key Entities를 참조한다"*고 이미 정했고, 헌법 I·001 FR-027이 이를 강제한다. 이 문서는 **① 005가 읽는 테이블과 읽지 않는 테이블**, **② 계약 필드가 어떤 계산에서 나오는지**, **③ 단위 테스트를 먼저 쓸 순수 함수**, **④ 아키텍처 규칙**만 적는다.

---

## §0. 005가 만지는 테이블

전부 **읽기 전용**이다. `INSERT`·`UPDATE`·`DELETE`가 하나도 없다.

| 테이블 | 쓰임 | 소유 |
| --- | --- | --- |
| `topic` | 카드·레포트의 본체. `country_code`·`occurred_on`·`industry`·`direction`·`impact`·`confidence`·`title`·`summary` | 001 스키마 / 007 적재 |
| `topic_article` | 근거 기사 카드 · 발행국별 그룹 · 톤 평균 (FR-012·FR-013) | 〃 |
| `topic_keyword` + `keyword` | 대표 키워드 칩 (FR-009·FR-012) | 〃 |
| `topic_company` | 직접 영향 종목 (FR-016) | 〃 |
| `company` | 영향 종목 정보 · 업종 평균의 모집단 | 001 |
| `daily_price` | 업종 평균 등락률 · 스파크라인 · 영향 종목 등락률 | 001 |

### 005가 **읽지 않는** 테이블 ★

| 테이블 | 왜 |
| --- | --- |
| **`fx_rate`** | 005에 원화 환산 지점이 없다. 등락률은 비율이라 통화가 약분된다([research.md R-05](research.md)) — **헌법 III 경로를 지나지 않는다**. `fx` 패키지도 부르지 않는다 |
| `wallet` · `position` · `orders` · `users` · `rival` | 비로그인 화면(FR-018). 사용자 식별 정보를 읽지 않는다(헌법 VII) |
| `financial_snapshot` · `metric_help` | 3급 재무 지표는 002 소유. 005 화면에 없다 |
| `market_calendar` | "오늘"은 `max(occurred_on)`으로 정한다 — 거래일 달력을 따로 보지 않는다([R-06](research.md)). 스파크라인의 "최근 5거래일"도 `daily_price`에 **행이 있는 날**이 곧 거래일이다 |
| `keyword_daily` · `keyword_related` | 006 소유. 급증 키워드 카드는 드리프트 D-4 — 소유 결정 전이다 |

**새 인덱스를 만들지 않는다.** `idx_topic_country_ind (country_code, industry, occurred_on DESC)`와 `idx_topic_occurred (occurred_on DESC)`가 005의 세 쿼리를 모두 덮는다.

---

## §1. 계약 필드 → 계산

001 계약(`specs/001-foundation/contracts/openapi.yaml`)의 필드가 어디서 나오는지. **스키마는 여기 복제하지 않는다** — 계약이 진실이다(헌법 I).

### 1-1. `GET /api/news/globe` — `{ date, countries[5] }`

| 필드 | 계산 |
| --- | --- |
| `date` | **`NewsDateResolver`** — `max(occurred_on) where industry is not null`. 세 엔드포인트의 유일한 날짜 원천 (FR-011) |
| `countries[].code`·`name`·`viewOnly` | `company.Countries.of(code)` — 002 소유 타입을 재사용한다([R-09](research.md)) |
| `countries[].topicCount` | `date`에 귀속된, **업종 라벨 있는** 토픽 수. 업종당 1건으로 접은 뒤의 수 — **패널에 실제로 그려지는 카드 수와 같아야 한다**(SC-007) |

**5개국은 항상 5행이다.** 토픽이 0건인 국가도 `topicCount: 0`으로 내려간다 — 계약이 `minItems: 5, maxItems: 5`다. 지구본은 5개국을 늘 칠해야 하고, 0건이라고 나라가 사라지면 FR-003이 깨진다.

`topicCount: null`은 **조회 실패**를 뜻한다(툴팁 `—`, spec.md Edge Case). `0`과 다른 값이다 — `0`은 "오늘 뉴스가 없다"이고 `null`은 "모른다"이다. 모르는 값에 숫자를 쓰지 않는다(`screens.md §2-2`).

### 1-2. `GET /api/news/topics?country=` — `{ date, country, items[≤6] }`

| 필드 | 계산 |
| --- | --- |
| `date`·`country` | 1-1과 같은 원천 |
| `items` | `date` + `country`의 토픽을 **업종당 `confidence` 최상위 1건**으로 접고 `confidence` 내림차순 (≤6, [R-07](research.md)) |
| `title` · `fallback` | `topic.title`이 `NULL`이면 `fallback: true`이고 `title`은 **대표 키워드 상위 3개를 ` · `로 이은 문자열**(FR-015 예시 `반도체 · 수출규제 · 상무부`). 생성하지 않는다 |
| `summaryFirstLine` | `topic.summary`의 첫 문장. 폴백이면 `null` |
| `changePct` · `sparkline` | **`IndustryChange`** — §2 |
| `keywords` | `topic_keyword` 가중치 내림차순 (007이 상위 8개까지 저장) |

### 1-3. `GET /api/topics/{topicId}` — `TopicReport`

| 필드 | 계산 |
| --- | --- |
| `title`·`summary`·`fallback` | 1-2와 같은 규칙. **배치 산출물을 읽기만 한다**(FR-014·SC-005) |
| `articleGroups[]` | `topic_article`을 `source_country`로 묶고, 그룹마다 `tone` **평균**과 기사 목록. `source_country`가 `NULL`인 기사는 `country: null` 그룹으로 모은다(계약이 nullable) |
| `articleGroups[].toneAvg` | 그룹 내 `tone`이 `NULL`이 아닌 기사의 평균. 전부 `NULL`이면 `null` |
| `articles[]` | 제목·매체·발행시각·톤·원문 URL. **본문 컬럼이 스키마에 없다** — 표시할 방법 자체가 없다(FR-013·SC-004) |
| `companies[]` | **`ImpactedCompanies`** — §3 |

**`articleGroups`는 데이터이지 서술이 아니다.** 그룹핑과 산술 평균만 한다. "국내는 낙관적" 같은 문장을 만들지 않는다(FR-014·US3 Acceptance 3).

`404`: `topicId`가 없거나 **업종 라벨이 없는 토픽**일 때. 라벨 없는 군집은 저장되되 화면에 나오지 않는다(007 FR-014) — 존재하지만 열 수 없는 토픽은 `404`가 맞다.

---

## §2. `IndustryChange` — 업종 평균 등락률과 스파크라인

순수 함수. 입력은 `daily_price` 행 묶음, 출력은 `(changePct, sparkline[5])`.

```text
모집단 = company where industry = topic.industry and market in 시장범위
시장범위 = topic.country_code 가 'us' → {US}
           topic.country_code 가 'kr' → {KR}
           그 외(cn·jp·de, 열람 전용)  → {US, KR}
```

한 종목의 하루 등락률은 `(close_local[d] − close_local[d−1]) / close_local[d−1]` 이다 — **`daily_price`에 `change_pct` 컬럼이 없다.** 그날 행이 없는 종목은 그날 평균에서 뺀다.

- `changePct` = 모집단의 `date` 등락률 **단순평균**
- `sparkline` = 같은 평균을 **`date` 이전 5거래일**에 대해 계산한 배열(오래된 것 → 최신)

**표본이 0이면 둘 다 `null`** — 그 요소만 생략한다(spec.md Edge Case, `screens.md §7`). `0`이나 `-`로 채우지 않는다.

**환율이 없는 이유**: 등락률은 비율이라 `KRW`·`USD` 종목을 같은 평균에 섞어도 단위가 맞는다. 열람 전용국의 `{US, KR}` 합산이 환산 없이 성립하는 것이 이 때문이다([R-05](research.md)).

> ⚠️ **이 값은 002 스크리너 머리글(`Screener.industryAvgChangePct`, `반도체 · 4종목 · 업종 평균 +1.8%`)과 같은 수치여야 한다.** 002가 그 부분을 구현할 때 이 함수를 부르도록 맞춘다. 두 벌이 되면 같은 날 첫 화면과 스크리너가 다른 숫자를 말한다.

---

## §3. `ImpactedCompanies` — 영향 종목 칩 (FR-016)

```text
1) topic_company 로 직접 연결된 종목            → representative = false
2) 1)이 비었으면 같은 업종의 거래 가능 종목      → representative = true
3) 정렬: |changePct| 내림차순, 동점이면 company.id
```

- **거래 가능 = `market in {KR, US}`** — `company` 테이블에 이 둘만 있으므로 열람 전용국 토픽의 대체 종목은 자동으로 거래 가능하다(SC-006).
- 1)의 결과에도 열람 전용국 종목이 섞일 수 없다 — 같은 이유.
- `changePct`는 §2와 같은 계산을 **종목 하나**에 적용한 것. 자료가 없으면 `null`(계약이 nullable).

⚠️ 시드에서 `mock-jp-*`·`mock-cn-semi-1`·`mock-cn-auto-1`·`mock-cn-tel-1`·`mock-de-ren-1`·`mock-de-fin-1`은 `topic_company`가 비어 있다 — **2)의 폴백 경로를 그대로 밟는 목 데이터**다. `mock-de-auto-1`은 TSLA가 직접 연결돼 1)을 밟는다. 둘 다 quickstart에서 확인한다.

---

## §4. 단위 테스트를 먼저 쓰는 것 4개 (헌법 IX)

돈 경로가 아니라 테스트 선행 **의무**는 없지만, 이 넷은 **틀려도 화면이 그럴듯하게 그려진다.** 조용히 깨지는 것만 골랐다.

| 함수 | 위치 | 틀리면 |
| --- | --- | --- |
| `NewsDateResolver` | `topic/` | 툴팁 건수와 패널 건수가 다른 날을 센다 (SC-007) |
| `IndustryChange` | `topic/calc/` | 카드 변동률이 스크리너 업종 평균과 어긋난다 |
| `ImpactedCompanies` | `topic/calc/` | 열람 전용국 칩에 거래 불가 종목이 섞인다 (SC-006) |
| `hit.ts` (히트 테스트) | `frontend/src/lib/globe/` | 지구 반대편 국가가 호버된다 (FR-004) |

`inertia.ts`·`focus.ts`도 순수 함수로 두고 검증한다 — 관성 800ms·정면 회전 600ms는 눈으로는 판정이 안 된다.

**검사 규칙 대신 테스트로 옮기는 것 1개** — `ConstitutionArchTest`에 규칙을 더한다.

```text
topic 패키지는 org.springframework.web.client · java.net.http 를 참조하지 않는다
```

헌법 IV의 *"서빙 요청 경로에 LLM 호출 없음"*을 기계가 지키게 한다. 지금은 부를 대상이 없지만, "레포트에 한 줄만 더 붙이자"는 순간이 온디맨드 생성이 들어오는 순간이다(NW-15 NON-GOAL).

---

## §5. 파생 값을 저장하지 않는다

`topicCount`·`changePct`·`sparkline`·`toneAvg`·`companies`는 전부 **요청마다 계산**한다. 캐시 테이블·Redis 키·머티리얼라이즈드 뷰를 만들지 않는다(헌법 V).

근거: 하루 토픽이 최대 30건, 국가당 6건, 업종 모집단이 종목 48개 중 일부다. 5거래일 스파크라인도 종목 × 6행이다. 이 규모에서 캐시는 **틀릴 기회만 늘린다** — 배치가 새 토픽을 넣었는데 캐시가 남아 어제 건수를 보여주는 사고가 정확히 그 형태다.

p95 200ms가 안 나오면 그때 **쿼리를 먼저 본다**. 그래도 모자라면 응답 캐시를 붙이되 **키에 `NewsDateResolver`의 날짜를 넣는다** — 배치가 날짜를 넘기면 캐시가 저절로 무효가 된다.
