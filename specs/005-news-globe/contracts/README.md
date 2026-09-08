# Contracts: 펭귄밀크 뉴스 페이지 (005-news-globe)

**Phase 1** · 2026-09-02 · [plan.md](../plan.md)

## 0. 005는 계약 파일을 만들지 않는다

005가 쓰는 엔드포인트는 **001이 확정한다** — [`../../001-foundation/contracts/openapi.yaml`](../../001-foundation/contracts/openapi.yaml)의 `news (005)` 절. 각 오퍼레이션에 `x-fr: 005 …`가 붙어 있어 어느 FR을 위한 것인지도 계약이 들고 있다. 여기에 복제하면 진실이 둘이 된다(헌법 I).

이 문서는 **① 005가 구현할 경로**, **② 001에 요청하는 정정 1건**, **③ 드리프트가 계약에 미칠 영향**만 적는다.

---

## 1. 005가 구현하는 경로 4개

전부 `security: []` — 비로그인 열람(FR-018 · AU-06).

| 경로 | `x-fr` | 담당 |
| --- | --- | --- |
| `GET /api/news/globe` | 005 FR-004, FR-005, FR-011 | ✅ **구현** — 지구본 툴팁 건수 · 열람 전용 배지 |
| `GET /api/news/topics?country=` | 005 FR-008, FR-009, FR-010, FR-011 | ✅ 구현 — 브리핑 패널 카드 (업종당 1건, ≤6) |
| `GET /api/news/headlines?limit=` | 005 FR-037 | ✅ 구현 — 첫 화면 헤드라인 (기사 수 상위, **국가 무관**) |
| `GET /api/topics/{topicId}` | 005 FR-012~FR-017 | ✅ 구현 — 토픽 레포트 |

005가 소유하는 스키마: `CountryCount` · `TopicCard` · `Headline` · `TopicReport` · `Article`.
`Headline`은 `allOf`로 `TopicCard`를 품는다 — 브리핑 패널과 **같은 모양의 행**이라 화면이 같은 컴포넌트로 그리고, 배지·스파크라인 규칙이 두 벌이 되지 않는다(`CountryCount`가 `Country`를 품는 것과 같은 형태다). 공유 타입 `Country` · `CountryCode` · `Industry` · `Direction` · `Impact` · `KeywordChip` · `CompanyRef`는 **재사용만 하고 새로 만들지 않는다** — 새로 만들면 springdoc이 `Country_1`을 생성해 계약이 갈린다(002 `Countries` javadoc의 경고, [research.md R-09](../research.md)).

### 005가 구현하지 않는 것

| 경로 | 왜 |
| --- | --- |
| `GET /api/search` | `x-fr: 006 …`. **006 소유.** 005는 검색 아이콘·키워드 칩의 **목적지만** 안다(FR-019·FR-009) |
| `GET /api/companies/{companyId}` | 002 소유. 영향 종목 칩은 링크만 건다(FR-016) |
| `GET /api/fx/usdkrw` | 005는 환율을 쓰지 않는다 — 등락률은 비율이다([R-05](../research.md)). **부르지 않는다**(헌법 III) |

### 검증

`NewsContractTest`(`backend/src/test/.../contract/`)가 005 소유 경로에 대해 springdoc `/v3/api-docs`와 `openapi.yaml`을 대조한다. 어긋나면 머지 차단. 비교 규칙은 기존 `ContractDocs`를 그대로 쓴다 — 002 `CompanyContractTest`·003 `OrderContractTest`와 같은 방식이고, 파일만 따로 둔다.

---

## 2. 001에 요청하는 정정 1건

### 정정 ① `GET /api/topics/{topicId}`에 `503` 응답이 없다

**현재**:

```yaml
  /api/topics/{topicId}:
    get:
      responses:
        '200': { … TopicReport … }
        '404': { $ref: '#/components/responses/NotFound' }
```

**요청**: `'503': { $ref: '#/components/responses/Unavailable' }` 추가.

**왜**: 001 FR-029가 *"해당 카드만 `일시적으로 불러올 수 없습니다 · 다시 시도`, 화면 전체를 죽이지 않는다"*를 요구하고, `screens.md §7`·`frontend/AGENTS.md §3`이 **toast 대신 그 자리에 `RetryCard`**를 두라고 한다. 형제 경로 둘(`/api/news/globe`·`/api/news/topics`)에는 `503`이 있는데 **레포트에만 없다.**

계약에 없으면 프론트가 `schema.d.ts`에서 `503` 분기 타입을 못 받는다. 그러면 둘 중 하나가 된다 — 레포트 조회 실패를 **손으로 쓴 타입**으로 처리하거나(`AGENTS.md §0` 위반), 실패를 `404`로 뭉개서 **"없는 토픽"과 "지금 못 읽는 토픽"이 같은 화면**이 된다. 후자는 사용자가 다시 시도할 이유를 잃는다.

**영향 범위**: `/api/topics/{topicId}` 응답 하나. 스키마 변경 없음(`Unavailable`은 이미 정의돼 있다). 002·003·004·006에 영향 없음.

**차단하는 것**: 레포트 화면의 조회 실패 처리(US3). 정정 전에는 프론트가 `RetryCard`를 붙일 타입 근거가 없다.

---

## 3. 001에 요청하는 추가 3건 — 첫 화면 카드 (2026-09-02 동기화분)

`spec.md`가 `FR-022`~`FR-027`(US5)을 받으면서 계약이 모자라게 됐다. **스펙을 먼저 고친 뒤 요청한다**(헌법 I).

**설계 원칙 — 카드마다 경로가 따로다.** 하나로 묶으면(`/api/news/today`) 왕복은 한 번이지만 **한 카드가 죽을 때 첫 화면이 통째로 죽는다.** 001 FR-029와 `screens.md §7`이 *"해당 카드만 실패하고 나머지는 산다"* 를 요구하고, 002가 상세 화면을 훅 넷으로 쪼갠 것도 같은 이유다.

### 추가 ② `/api/news/globe` 응답에 업종별 건수 — `FR-022`·`FR-023`

**왜**: 지금 응답은 `date` + `countries[5]`뿐이라 두 가지를 만들 수 없다.

- `FR-022`의 `오늘 토픽 N건 · M개국 · **K업종**` — `K`를 셀 근거가 없다(`N`·`M`은 `countries[]`로 된다).
- `FR-023`의 **호버 강조** — *"그 업종 토픽이 있는 국가 마커만 밝게"* 하려면 업종 합계가 아니라 **업종 × 국가 조합**이 있어야 한다.

**요청**: `industries[]` 추가. 업종당 한 행이고 `countries`에 그 업종 토픽이 있는 국가 코드만 담는다.

```yaml
                  industries:
                    type: array
                    maxItems: 6
                    description: 건수 내림차순(005 FR-023). 0건 업종은 담지 않는다 — 화면이 그리지 않으므로
                    items:
                      type: object
                      required: [industry, count, countries]
                      properties:
                        industry: { $ref: '#/components/schemas/Industry' }
                        count: { type: integer, minimum: 1 }
                        countries:
                          type: array
                          description: 이 업종 토픽이 있는 국가 — FR-023 호버 강조 대상
                          items: { $ref: '#/components/schemas/CountryCode' }
```

**영향 범위**: `/api/news/globe` 응답 하나. 새 스키마 없음(`Industry`·`CountryCode` 재사용). 기존 필드 불변이라 **002·004·006에 영향 없다.**

> 왜 지구본 응답에 넣나 — 호버 강조는 **지구본 자체의 동작**이고 요약 줄도 같은 집계에서 나온다. 둘을 따로 조회하면 같은 날 카드의 건수와 툴팁의 건수가 어긋날 수 있다(SC-007과 같은 이유).

### 추가 ③ `GET /api/news/overlaps` 신설 — `FR-024`

**왜**: `뉴스와 거래량이 같이 튄 종목`은 **거래량 배수(002 `VolumeRatio`) ∩ 토픽-종목 연결**이고 지금 계약 어디에도 없다.

```yaml
  /api/news/overlaps:
    get:
      tags: [news]
      summary: 오늘의 겹침 — 뉴스와 거래량이 같이 튄 종목
      description: 002 겹침 캡션과 **같은 판정**이다(005 SC-010). 없으면 빈 배열 → 화면이 카드를 숨긴다.
      x-fr: 005 FR-024
      security: []
      responses:
        '200':
          description: 성공
          content:
            application/json:
              schema:
                type: object
                required: [date, items]
                properties:
                  date: { type: string, format: date }
                  items:
                    type: array
                    maxItems: 3
                    items:
                      type: object
                      required: [company, changePct, volumeRatio, topicCount]
                      properties:
                        company: { $ref: '#/components/schemas/CompanyRef' }
                        changePct: { type: number }
                        volumeRatio: { type: number, description: 거래량 배수 — 002와 같은 계산 }
                        topicCount: { type: integer, minimum: 1 }
        '503': { $ref: '#/components/responses/Unavailable' }
```

⚠️ **판정 구현은 002 소유다.** 005는 `company/calc/VolumeRatio`·`OverlapCaption`을 **부르기만** 한다. 여기서 배수 기준(2배)을 다시 정의하면 같은 날 첫 화면과 종목 상세가 다른 종목을 지목한다(SC-010).

### 추가 ④ `GET /api/keywords/trending` 신설 — `FR-025`

**왜**: 급증 키워드는 `keyword_daily` 쿼리인데, 006 계약의 `/api/search`는 **`q`가 필수**이고 `suggestions`가 *"결과 0건일 때"* 만 채워진다(006 FR-009). 검색어 없이 첫 화면에서 부를 수 있는 경로가 없다.

```yaml
  /api/keywords/trending:
    get:
      tags: [search]
      summary: 최근 7일 급증 키워드
      description: 90일 평균 대비 증가율 상위. 006 `/api/search`의 `suggestions`와 **같은 산출**이다(005 SC-010).
      x-fr: 005 FR-025 · 006 FR-009
      security: []
      parameters:
        - name: limit
          in: query
          schema: { type: integer, default: 5, minimum: 1, maximum: 10 }
      responses:
        '200':
          description: 성공. 급증 키워드가 없으면 빈 배열 → 화면이 카드를 숨긴다
          content:
            application/json:
              schema:
                type: array
                items: { $ref: '#/components/schemas/KeywordChip' }
        '503': { $ref: '#/components/responses/Unavailable' }
```

⚠️ **`tags: [search]` — 이 경로는 006 소유다.** 다만 006이 아직 `plan.md`도 없으므로, **005가 `backend/.../keyword/` 패키지에 최소 구현을 넣고 006이 착수하며 확장한다.** 001 `-9`가 `/api/companies` 최소 구현을 만들고 002가 확장한 것과 같은 방식이다. 005가 `topic/` 안에 숨겨 두면 006이 못 찾아 같은 쿼리를 다시 짠다.

### 요청 3건 요약

| # | 대상 | 종류 | 막는 것 |
| --- | --- | --- | --- |
| ② | `/api/news/globe` | 응답 필드 추가 | `FR-022`의 `K업종` · `FR-023` 전체 |
| ③ | `/api/news/overlaps` | 경로 신설 | `FR-024` 전체 |
| ④ | `/api/keywords/trending` | 경로 신설 | `FR-025` 전체 |

**셋 다 기존 필드를 바꾸지 않는다** — 002·003·004·006의 진행분에 영향이 없다.

---

## 4. 계약을 열지 않는 것

| 항목 | 왜 |
| --- | --- |
| **`이 토픽을 보는 시각`** (NW-17) — `TopicReport`에 톤 분류·교차 국가 연결 | ⚠️ `S15P21E103-106` 종속. **1차 파이프라인에 데이터가 없다**(`arch/ai-pipeline.md §11` "스펙 범위 밖"). 데이터가 생기기 전에 계약을 열면 빈 필드가 남는다 |
| **국가 간 연결선** (NW-10) | 같은 종속. `spec.md` Out of Scope |
| `/api/news/today` 통합 경로 | 위 설계 원칙 — 한 카드의 실패가 첫 화면을 통째로 죽인다(001 FR-029) |
