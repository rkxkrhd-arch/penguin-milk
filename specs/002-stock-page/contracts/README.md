# Contracts: 펭귄밀크 주식 페이지 (002-stock-page)

**Phase 1** · 2026-08-31 · [plan.md](plan.md)

## 0. 002는 계약 파일을 만들지 않는다

002가 쓰는 엔드포인트 5개는 **001이 이미 확정**했다 — [`../../001-foundation/contracts/openapi.yaml`](../../001-foundation/contracts/openapi.yaml) (`S15P21E103-97`, `dev` 머지 `b49e263`). 여기에 복제하면 진실이 둘이 된다(헌법 I).

이 문서는 **① 002가 구현할 경로 목록**과 **② 001에 요청하는 정정 2건**만 적는다.

---

## 1. 002가 구현하는 경로 5개

전부 `security: []` — 비로그인 열람(FR-027 · AU-06).

| 경로 | `x-fr` | 002 담당 |
| --- | --- | --- |
| `GET /api/companies` | 002 FR-001~007 | ✅ **구현** — `-9` T036이 최소 구현을 만들고 002가 확장 |
| `GET /api/companies/{companyId}` | 002 FR-008·012·013 / 001 FR-015·016 | ✅ 구현 |
| `GET /api/companies/{companyId}/chart` | 002 FR-009·010·011 | ✅ 구현 |
| `GET /api/companies/{companyId}/topics` | 002 FR-014~017 | ✅ 구현 |
| `GET /api/companies/{companyId}/metrics` | 002 FR-019~023 | ✅ 구현 |

### 002가 구현하지 않는 것

| 경로 | 왜 |
| --- | --- |
| `GET /api/companies/{companyId}/order-panel` | `x-fr: 003 FR-001·003·004`. **003 소유.** 002는 영역만 확보하고 호출하지 않는다(FR-025) |
| `GET /api/quotes/{companyId}` | 001 공유 계약 ③. 002는 `CompanyDetail.quote`로 받는다 |
| `GET /api/fx/usdkrw` | 001 공유 계약 ②. 002는 `CompanyDetail.fx`로 받는다 — **직접 호출 금지**(헌법 III) |

### 검증

`CompanyContractTest`(`backend/src/test/.../contract/`)가 002 소유 경로 5개에 대해 springdoc `/v3/api-docs`와 `openapi.yaml`을 대조한다. 어긋나면 머지 차단.

비교 규칙은 `ContractDocs`에 있다 — 001 `OpenApiDiffTest`(T030)와 같은 방식이지만 **별도 파일**이다. 001 파일은 자기 사본을 그대로 갖고 있으며, 한 벌로 합칠지는 001 오너가 정한다.

---

## 2. 001에 요청한 정정 2건 — ✅ 반영 완료 (2026-08-31)

**둘 다 001이 수용해 `dev`에 머지됐다** — `S15P21E103-9` 커밋 `d912955` *"001 계약 정정 3건 — Metric.industryCount·priceKrw nullable·자모 벡터 오타"*. `priceKrw`는 006 `SearchResult`까지 같은 규칙으로 확장됐다. **`T028`·`T054` 차단 해제.**

아래는 요청 당시의 근거 기록이다 — 왜 그렇게 고쳤는지가 다음 사람에게 필요하다.

### 정정 ① `Metric`에 `industryCount` 추가

**왜**: `spec.md` FR-020과 `spec/screens.md S5`가 영업현금흐름 업종 평균을 **`업종 4/5 +`** 분수로 표기한다. 현재 계약은 비율(0~1) 하나만 주므로 **분모를 알 수 없다** — `0.8`이 `4/5`인지 `8/10`인지 구분되지 않는다. 분모는 그 지표에 **자료가 있는** 종목 수여야 하므로(`spec.md` Assumptions) `/api/companies`의 `count`로 대체할 수 없다.

```yaml
    Metric:
      type: object
      required: [metric, value, industryAvg, industryCount, verdict, help]   # ← industryCount 추가
      properties:
        # ... 기존 그대로 ...
        industryCount:
          type: integer
          minimum: 0
          description: >
            그 지표의 업종 평균 집계에 실제로 든 종목 수(자료 결손 종목 제외).
            0이면 industryAvg는 null이고 화면은 그 지표를 렌더하지 않는다(002 FR-023a, 헌법 II).
            ocf_sign은 `업종 {round(industryAvg*industryCount)}/{industryCount} +` 표기의 분모.
```

**거절 시 대안**: 화면 표기를 `업종 80% 양수`로 되돌린다. 그때는 `spec.md` FR-020·Edge Case와 Cushion `spec/screens.md S5`를 **함께** 되돌려야 한다([research.md R-02](../research.md)).

### 정정 ② `priceKrw`를 nullable로

**왜**: 001이 `-101` clarify에서 **환율 성공값이 한 번도 없는 상태**를 확정했다(FR-019) — 미국 종목 원화를 `환율 정보 없음`으로 표시. 그런데 `CompanyCard.priceKrw`·`CompanyDetail.priceKrw`가 `Money`(`integer`, required)라 **null을 담을 수 없다.** 백엔드가 0을 넣게 되고 이는 FR-023의 *"0이나 `-`로 표시하지 않는다"*와 어긋난다.

```yaml
    # CompanyCard · CompanyDetail 공통
        priceKrw:
          oneOf:
            - $ref: '#/components/schemas/Money'
            - type: 'null'
          description: >
            환율 성공값이 한 번도 없으면 null → 화면은 `환율 정보 없음`(001 FR-019).
            stale은 null이 아니다 — 마지막 성공값으로 환산하고 ⚠만 붙인다.
            국내 종목은 항상 값이 있다(환산 없음).
```

**주의**: `stale`과 혼동하지 않는다. stale은 값이 **있고** ⚠만 붙는다. null은 값 자체가 없는 상태다.

---

## 2-2. 001에 새로 요청하는 것 2건 (2026-08-31, US1 구현 중 발견)

둘 다 **코드로는 해결할 수 없다** — 계약이 표현하지 못하는 상태다.

### 요청 ③ `CompanyDetail.fx` description 보강 — 판별식을 명시해 달라

`fx`가 `FxRate | null`이고 description이 *"미국 종목만. 국내는 null"*이다. 그런데 **미국인데 환율 성공값이 없는 경우도 `fx: null`**이라(001 FR-019) 국내 종목과 바이트 단위로 같은 응답이 된다.

화면은 SC-007이 요구하는 대로 **미국 100%에 기준환율 줄**을 그려야 하는데, `fx === null`로 분기하면 그 줄이 사라진다. 지금 유일한 판별식은 이것이다:

```
currency === 'USD' && priceKrw === null    →  환율 정보 없음
currency === 'USD' && fx !== null          →  기준환율 표시 (stale이면 ⚠)
currency === 'KRW'                         →  원화만
```

**스키마를 바꿀 필요는 없다.** `fx` description에 *"미국 종목이라도 환율 성공값이 없으면 null이다 — 국내와의 구분은 `currency`·`priceKrw`로 한다"* 한 줄만 넣어 주시면 프론트가 헤맬 일이 없다.

### 요청 ④ `QUOTE_UNAVAILABLE`(503)을 계약에 선언할지 — 판단 요청

`GET /api/companies/{companyId}`의 선언 응답이 `200`·`404`뿐인데, Redis에 현재가가 없으면 001 `QuoteService`가 `QUOTE_UNAVAILABLE`을 던져 **503**이 나간다. 007 수집기가 멈추거나 TTL이 지나면 실제로 난다.

`spec.md` Edge Case는 부분 데이터 화면을 원하지만(*"달러 현재가·차트·뉴스·지표는 정상"*), 계약이 `CompanyDetail.quote`를 **required**로 잡아서 현재가 없이는 응답을 만들 수 없다. 002가 임의로 정할 수 없다.

| | 무엇 | 결과 |
| --- | --- | --- |
| **A** | `503`을 이 경로에 선언 | 화면이 영역 오류(001 FR-029)로 처리. 계약만 고침 |
| B | `quote`를 nullable로 | 부분 데이터 화면이 성립. 004·006도 영향 |
| C | 지금대로 | 계약과 구현이 어긋난 채로 남음 |

**A를 권합니다** — 002 FR-028이 이미 *"어떤 조회가 실패하면 그 영역만 다시 시도"*로 정해놨고, 상세 헤더는 현재가가 본체라 부분 표시의 의미가 크지 않습니다.

---

## 2-3. 001에 새로 요청하는 것 2건 (2026-08-31, US2 구현 중 발견)

### 요청 ⑤ `TopicRow.title`·`Caption.title`을 nullable로

`schema.sql`이 `topic.title`을 **NULL 허용**으로 두고 주석에 이렇게 적었다:

```sql
title TEXT CHECK (char_length(title) <= 40),   -- NULL = 폴백(대표 키워드 나열은 화면에서 파생)
```

**화면이 파생한다**고 스키마가 정했으므로 서버는 `null`을 그대로 내려야 한다. 그런데 계약은 둘 다 non-null이다:

```yaml
TopicRow:  required: [id, date, country, industry, title, direction, impact, keywords]
           title: { type: string, maxLength: 40 }
Caption:   required: [topicId, date, title, volumeRatio, changePct]
           title: { type: string }
```

**계약대로면 서버가 제목을 만들어야 하는데, 스키마는 화면이 만든다고 합니다.** 둘 중 하나가 바뀌어야 합니다.

`Metric.value`가 이미 `type: [number, 'null']`을 쓰고 있으니 같은 방식이면 됩니다:

```yaml
title:
  type: [string, 'null']
  maxLength: 40
  description: NULL이면 화면이 대표 키워드 나열로 대체한다(schema.sql topic.title 주석)
```

> ⚠️ 지금 002 구현은 `null`을 그대로 내립니다 — 스키마 주석을 따랐습니다. 계약이 그대로면 엄격한 클라이언트가 역직렬화에 실패합니다.

### 요청 ⑥ `/topics`에 페이징을 넣을지 — 판단 요청

계약에 `limit`·`page`가 없습니다. 그런데 관련 = **직접 ∪ 업종 매핑**이라(FR-017) `1Y` × 반도체면 5개국 1년치 반도체 토픽이 다 걸립니다. 실데이터에서 수백 건이 되고, 그 id를 전부 `in (:topicIds)`(키워드 조회)에 넣으면 **PostgreSQL 바인드 파라미터 한계**에 닿습니다.

002는 임시로 **서버에서 최신 200행으로 잘랐습니다**(`CompanyTopicRepository.MAX_ROWS`). 화면이 스크롤 목록이라 당장은 문제없지만 계약에 없는 동작입니다.

| | 무엇 | 결과 |
| --- | --- | --- |
| A | `/topics`에 `Page` 파라미터 추가 | 006 `/api/search`가 이미 쓰는 방식과 통일됨 |
| B | 계약 description에 "서버가 최신 N건으로 자른다"만 명시 | 코드 변경 없음. 화면이 옛 토픽을 못 봄 |
| C | 지금대로 | 계약과 구현이 어긋난 채로 남음 |

**002는 어느 쪽이든 따릅니다** — 화면(FR-015)이 기간 탭 안의 목록이라 페이징이 꼭 필요하지는 않습니다.

---

## 3. 002 `spec.md` Edge Case — ✅ 반영 완료

정정 ②에 대응하는 화면 규칙을 `spec.md` Edge Cases에 추가했다 — `S15P21E103-107`로 `dev`에 머지됐다.

> 미국 종목인데 환율 성공값이 한 번도 없음: 원화 자리에 `환율 정보 없음`. 달러 현재가·차트·거래량·관련 뉴스·참고 지표는 정상 표시하고 조회를 막지 않는다(매매 차단은 001 FR-019·003 소관). 국내 종목은 영향 없음.
