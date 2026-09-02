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

## 2-4. 001·003에 새로 요청하는 것 3건 (2026-09-02, US1 프론트 구현 중 발견)

**002는 어느 것도 직접 고치지 않았다** — 다른 스펙이 소유한 코드 파일은 건드리지 않기로 했다(오너 결정, 2026-09-02). 아래는 요청이고, 그때까지 002가 어떻게 버티는지도 함께 적었다.

### 요청 ⑦ 001 `T056` `FxUnavailable.tsx`가 아직 없다

`T028`이 *"원화 자리에 `환율 정보 없음`"*을 요구하고, `tasks.md`가 그 문구의 주인을 001 `T056`으로 못박았다. **`-18`은 `T055`(`FxRateLabel`)만 하고 `T056`은 손대지 않았다.**

지금 상태:

| 곳 | 문자열 |
| --- | --- |
| 001 `shell/FxRateLabel.tsx:15` | `환율 정보 없음` 인라인 |
| 002 `stock/DualCurrency.tsx` | `FX_UNAVAILABLE_MESSAGE` 상수 |

**두 벌이다.** 001 파일에서 상수로 뽑는 편집을 했다가 되돌렸다. `T056`이 생기면 002가 상수를 지우고 그 컴포넌트를 쓴다.

> ⚠️ 002가 001 파일에서 import하지 않는 것은 구조적으로도 맞다 — `FxRateLabel`이 `"use client"`라 상수 하나만 가져와도 `useFx` → `@tanstack/react-query` → `lucide-react`가 그래프에 붙는다. `DualCurrency`는 `T045` 카드까지 공유하므로 지시자 없는 상태를 유지해야 한다.

### 요청 ⑧ `FxRateLabel`이 `CompanyDetail.fx`를 받지 못한다 ★

`FxRateLabel`은 props가 없고 자기 `useFx()`로 조회한다. 그런데 **`priceKrw`를 환산할 때 서버가 실제로 쓴 환율은 `CompanyDetail.fx`**다. 그래서 셋이 어긋날 수 있다:

| | 무엇 |
| --- | --- |
| ⓐ | 탭을 오래 열어 두면(`useFx`는 60초 주기, 상세는 주기 없음) **표시 환율 ≠ 환산 환율** |
| ⓑ | **`detail.fx.stale`이 통째로 버려진다** — stale 환산가에 FR-019의 ⚠가 안 붙는다 |
| ⓒ | 라벨이 조건부 마운트라 FX 요청이 상세 응답 뒤로 직렬화된다(SC-009 1초 예산) |

서버가 환율을 최대 1시간 캐시하므로(FR-018) 실제 갈림 창은 좁지만, ⓑ는 값이 아니라 **경고가 사라지는** 문제다.

| | 무엇 | 결과 |
| --- | --- | --- |
| A | `FxRateLabel({ fx }?: { fx?: FxRate })` — 주면 그걸 쓰고 없으면 지금처럼 조회 | 002·004가 페이로드에 있는 값을 쓴다. 001 파일 변경 |
| B | 지금대로 | ⓑ가 남는다 |

**002는 어느 쪽이든 따른다.**

### 요청 ⑨ 003 `features/trade/format.ts`의 `usd()`를 `lib/format`으로

003이 2026-09-02 `-29`에서 `won = formatKrw` · `rate = formatRate` · `hhmmKst = formatHhmm`으로 001 셸 포맷을 재사용하도록 정리했다. `usd()`만 남은 이유는 **`lib/format`에 달러가 없었기 때문**이다.

002가 S5 헤더·S6 카드에 달러 병기가 필요해 `lib/format.ts`에 `formatUsd`를 더했다(추가만, 기존 동작 무변경). 그래서 003도 한 줄이면 된다:

```ts
export const usd = formatUsd;   // 003 format.ts
```

지금은 **두 구현이 같은 결과를 낸다.** FR-026(*"통화 표시는 단일 규칙을 모든 위치에서"*)을 지금은 주석 두 개가 지키고 있어, 한쪽만 고치면 주문 확인 다이얼로그와 종목 헤더의 달러가 어긋난다.

> ⚠️ AGENTS.md §5는 *"달러 병기가 필요한 자리는 003이 만들 `DualCurrency`가 맡는다"*고 적혀 있는데 **003은 만들지 않았다**(`OrderPanel` 안에 인라인). 002가 `stock/DualCurrency.tsx`를 만들었다. 003이 이걸로 옮겨오면 `components/shell/`로 승격하는 것이 맞고, **그때 AGENTS.md §5 문구도 함께 고쳐야 한다.**

---

## 2-5. 005·001에 새로 요청하는 것 2건 (2026-09-02, US2 프론트 구현 중 발견)

### 요청 ⑩ S3 토픽 레포트 라우트 경로 확정 ★ 005

FR-014(*"핀 클릭 시 그 토픽의 레포트로 이동한다"*)와 FR-015(*"행 클릭 시 레포트로 이동"*)가 이동을 요구하는데 **목적지가 없다.** `frontend/src/app/`에 `topics/` 디렉터리가 없고, S3는 005 소유다(005 `spec.md` User Story 3).

002는 `/topics/{id}`를 가정하고 링크를 걸었다 — 백엔드 `/api/topics/{id}`(001 `T018` `permitAll` 목록에 있다)와 짝이 맞는 경로다. **경로는 `components/stock/topicLink.ts` 한 함수에 모았으므로 005가 다른 경로를 고르면 거기 한 줄만 고치면 된다.**

| | 무엇 | 결과 |
| --- | --- | --- |
| A | 005가 `/topics/{id}`로 확정 | 002는 손댈 것 없음 |
| B | 005가 다른 경로(`/news/topics/{id}` 등) | `topicLink.ts` 한 줄 수정 |
| C | 데모까지 S3가 안 나옴 | **링크를 빼는 게 나을 수 있다** — 누르면 404가 뜨는 핀은 데모에서 고장으로 보인다 |

**지금 상태는 누르면 404다.** C 판단은 002·005 오너가 함께 해야 한다.

### 요청 ⑪ `pulse-ring` 키프레임이 `globals.css`에 없다 ★ 001

`spec/screens.md §2-8`이 키프레임 이름을 `fade-up`·`slide-in`·`shimmer`·**`pulse-ring`**·`glow-breathe`·`drift`·`slow-spin`·`cut-in`·`cut-in-up`으로 정해 놨는데 **`globals.css`에는 하나도 없다.**

003이 `features/trade/CutInLayer.tsx`에서 `penguin-cut-in`을 **컴포넌트 안 `<style>`**으로 정의한 선례를 따라 002도 `TopicPin.tsx`에 `penguin-pulse-ring`을 뒀다(공유 파일을 건드리지 않기 위해).

> ⚠️ **키프레임 이름은 CSS 전역이다.** 005 지구본이 5개국 마커에 `pulse-ring`을 쓰기로 되어 있고(§2-4 · S1 `pulse-ring` @55%), 거기서 같은 이름으로 자기 것을 정의하면 **나중에 로드된 쪽이 이긴다.** 접두사 `penguin-`이 지금은 막아 주지만 두 번째 소비처가 생기는 순간이 정리 시점이다.

§2-8이 공용으로 정한 애니메이션이므로 **`globals.css`로 올리는 것이 맞다.** 001 오너 판단을 요청한다.

### 요청 ⑫ `screens.md S5` — 같은 날 여러 건 핀의 **색과 클릭 대상**이 정해져 있지 않다

S5는 *"같은 날 여러 건이면 핀 1개 + 건수"*까지만 정한다. 구현하면서 두 가지가 비어 있었다.

| | 비어 있는 것 | 002가 지금 하는 것 |
| --- | --- | --- |
| 색 | 미국 토픽과 중국 토픽이 같은 봉에 걸렸을 때 핀 색 | **중립 `ink-dim`.** §2-3이 국가색을 *"의미색과 별도 축"*인 **식별** 수단으로 정했으므로 `topics[0]`의 색을 쓰면 핀이 "이 날은 미국 뉴스"라고 거짓을 말한다. 라벨이 `8/5 미국·중국 토픽 2건`으로 국가를 다 적는다 |
| 클릭 | `2건`인 핀을 누르면 어디로 가는가 | **첫 건(서버 최신순)으로 간다.** 건수를 라벨에 적어 하나만 간다는 것이 드러나지만, 나머지는 닿을 수 없다 |

클릭 쪽이 특히 애매하다 — FR-014는 *"핀 클릭 시 **그** 토픽의 레포트로 이동"*이라 단수를 가정한다. 후보:

| | 무엇 |
| --- | --- |
| A | 지금대로(첫 건). 나머지는 아래 관련 뉴스 목록에서 닿는다 |
| B | 여러 건이면 링크를 걸지 않고 목록으로 스크롤·하이라이트 |
| C | 툴팁에 제목 N개를 펼쳐 각각 링크 |

**002는 어느 쪽이든 따른다.** A가 가장 단순하고, S3 라우트가 없는 지금은 차이가 드러나지도 않는다(요청 ⑩).

### 참고 — AGENTS.md §0 인라인 `style` 규칙

§0 표가 인라인 `style`을 금지하는데, **데이터가 정하는 기하는 클래스로 쓸 수 없다** — Tailwind 임의값 `left-[${pct}%]`는 JIT가 빌드 때 문자열을 못 보므로 클래스가 생성되지 않는다.

레포에 이미 두 선례가 있다:

| 파일 | 용도 |
| --- | --- |
| `features/wallet/WalletCard.tsx:108` | 자산 비율 바 `width: ${pct}%` (003, 2026-09-02) |
| `features/trade/CutInLayer.tsx:60` | 컷인 `animation` |

002 `TopicPin.tsx`의 핀 위치(`left: ${pct}%`)도 같은 성격이다. **§0에 "데이터가 정하는 기하는 예외" 한 줄을 넣자고 제안한다** — 지금은 규칙과 실제가 어긋나 있고, 새로 오는 사람이 어느 쪽을 따라야 할지 모른다.

### 참고 — AGENTS.md §0 Zustand

§0이 클라이언트 전역 상태로 **Zustand**를 지정하는데 `package.json`에 **설치돼 있지 않다.** 002 `StockDetailBody`가 기간 상태를 갖게 되면서 후보로 검토했지만, 화면 하나 안의 탭 상태 하나 때문에 의존성을 새로 넣는 것은 헌법 V(단순성)에 어긋나 `useState`로 뒀다. **§0 표를 실제에 맞추거나 패키지를 넣거나 중 하나가 필요하다.**

---

## 2-6. 001·005에 새로 요청하는 것 3건 (2026-09-02, US3 구현 중 발견)

### 요청 ⑬ `Screener.industryAvgChangePct`를 nullable로 ★ 001

계약이 non-null `number`다. 그런데 **종목이 0건인 (업종, 시장) 조합**에서 넣을 값이 없다.

`0`을 넣으면 화면이 `업종 평균 +0.0%`로 그리게 되고, 그건 *"평균이 0이다"*라는 거짓이다 — FR-023이 *"0이나 `-`로 표시하지 않는다"*를 요구한다.

지금은 이렇게 버틴다:

| 층 | 무엇 |
| --- | --- |
| `IndustryChangeAverage.of()` | 빈 목록에 **`null`**을 돌려준다(정직한 계산) |
| `ScreenerService` | 계약을 지키려고 `0`으로 바꿔 내린다 |
| 화면 | **`count === 0`으로 판단해** 평균 부분을 빼고 그린다 |

즉 `count`가 사실상 판별자다. 계약이 nullable이면 그 우회가 사라진다.

> ⚠️ seed에서는 (업종, 시장)마다 4종목이라 **도달하지 않는다.** `plan.md §14` 경고 1(KIS 41종목 한도)로 유니버스가 줄면 생길 수 있다.

### 요청 ⑭ `CompanyCard`에 `spike`를 추가 ★ 001

차트의 `Bar`에는 서버가 계산한 `spike`가 온다(FR-011). 그런데 **`CompanyCard`에는 없고** 계약이 설명에 *"≥2면 강조"*로 **임계값을 화면 쪽에** 적어 뒀다.

그래서 지금 급증 판정 주체가 화면마다 다르다:

| 화면 | 판정 |
| --- | --- |
| 차트 거래량 막대 | 서버 `Bar.spike` |
| 스크리너 카드 배수 | **화면이 `>= 2`로 비교** |

두 기준이 같은 2배로 유지되는 것은 서버 `VolumeRatio.SPIKE_MULTIPLE`이 그 값이기 때문이고 **연결해 두는 장치는 없다.** 그 상수가 바뀌면 차트는 따라가고 카드는 안 따라간다 — 같은 종목의 같은 날이 차트에서는 급증인데 카드에서는 아니게 된다.

`Bar`와 같은 모양으로 `spike: boolean`을 추가하면 판정이 한 곳으로 모인다.

### 요청 ⑮ S6 진입점 — S1에서 업종을 들고 들어오는 방법 ★ 005

`screens.md S6`이 *"S1의 업종별 토픽 행을 클릭하면 **그 업종이 선택된 상태로** 들어온다"*로 정했다. **미구현이다.**

업종·시장·정렬을 `useState`로 뒀다. 밖에서 들고 들어오려면 URL에 있어야 하는데, `useSearchParams`는 Suspense 경계를 요구하고 그 아래가 클라이언트 렌더로 내려간다(AGENTS.md §8).

| | 무엇 | 결과 |
| --- | --- | --- |
| A | `/stocks?industry=auto` — 쿼리 파라미터 | S1 링크가 그냥 `<Link>`면 된다. 스크리너가 Suspense 경계를 갖는다 |
| B | `/stocks/industry/auto` — 경로 세그먼트 | 서버 컴포넌트가 파라미터를 받아 Suspense가 필요 없다. 라우트 구조가 바뀐다 |
| C | 안 한다 | S6 진입점 요구가 미이행으로 남는다 |

**002는 어느 쪽이든 따른다.** 005가 S1을 만들 때 함께 정하는 것이 맞아 지금 형태를 고정하지 않았다.

### 요청 ⑯ `CompanyCard.volumeRatio` 설명의 "20일"이 한 칸 어긋났다 ★ 001

계약 설명이 *"거래일 20일 미만이면 null(자리 비움)"*이다. 그런데 배수 하나를 얻으려면 **기준선 20일 + 당일 = 21일**이 필요하다 — `VolumeRatio`가 자기 이전 20일로 평균을 내므로(자기 제외, FR-013) 당일 값에 배수가 붙으려면 앞에 그만큼이 있어야 한다.

재현:

| 거래일 | 마지막 봉의 배수 |
| --- | --- |
| 20일 | **`null`** |
| 21일 | 값 |

**거래일이 정확히 20일인 종목**에서 계약과 실제가 갈린다. 화면은 어느 쪽이든 `null`을 자리 비움으로 처리하므로 동작 문제는 없지만, 문구가 틀렸다.

`"거래일이 21일 미만이면 null(기준선 20일 + 당일)"`로 고치면 정의가 드러난다. 차트 `Bar.volumeAvg20`·`volumeRatio` 설명도 같은 문구다.

### 요청 ⑰ `CompanyCard.price`를 nullable로 ★ 001

`QuoteService`는 Redis 키가 없으면 `QUOTE_UNAVAILABLE`(503)을 던진다. 예전에는 그 예외가 스크리너 루프에서 그대로 올라가 **48종목 중 하나의 키가 없으면 목록 전체가 503**이었다(코드리뷰 2026-09-02). FR-028·029가 요구하는 것은 그 반대다.

지금은 **그 종목을 목록에서 제외한다.** `price`가 non-null이라 "가격 없는 카드"를 표현할 방법이 없어서다.

| | 무엇 | 결과 |
| --- | --- | --- |
| A | `price`를 nullable로 | 카드가 남고 화면이 `시세 정보 없음`을 그린다. `priceKrw`가 이미 nullable이라 같은 모양 |
| B | 지금대로(제외) | 사용자에게는 종목이 **사라진 것**으로 보인다. `count`도 줄어든다 |

B의 문제는 조용하다는 것이다 — 48종목이 47종목이 되고 왜인지는 서버 로그에만 있다. A면 화면이 그 사실을 말할 수 있다.

> `screens.md §7`에 시세 없음 문구가 없어 **A를 고르면 문구도 함께 정해야 한다.**

---

## 3. 002 `spec.md` Edge Case — ✅ 반영 완료

정정 ②에 대응하는 화면 규칙을 `spec.md` Edge Cases에 추가했다 — `S15P21E103-107`로 `dev`에 머지됐다.

> 미국 종목인데 환율 성공값이 한 번도 없음: 원화 자리에 `환율 정보 없음`. 달러 현재가·차트·거래량·관련 뉴스·참고 지표는 정상 표시하고 조회를 막지 않는다(매매 차단은 001 FR-019·003 소관). 국내 종목은 영향 없음.
