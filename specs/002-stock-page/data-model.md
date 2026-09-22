# Data Model: 펭귄밀크 주식 페이지 (002-stock-page)

**Phase 1** · 2026-08-31 · [plan.md](plan.md)

## 0. 002는 엔티티를 만들지 않는다

`spec.md` Key Entities와 001 FR-027에 따라 **새 테이블·컬럼·엔티티가 없다.** 스키마의 진실은 [`../001-foundation/schema.sql`](../001-foundation/schema.sql), 설명은 `arch/data-model.md`다.

이 문서는 **002가 계산해서 내려주는 파생 값**만 정의한다. 전부 저장하지 않는다.

### 읽는 테이블

| 테이블 | 002가 읽는 것 | 쓰는 곳 |
| --- | --- | --- |
| `company` | 시장·코드·이름·업종·통화 | 스크리너 축, 상세 헤더 |
| `daily_price` | 거래일·종가·거래량 | 차트·MA·거래량 배수·52주 |
| `financial_snapshot` | 지표 7종 | 참고 지표, 정렬 뱃지 |
| `metric_help` | `whatIs`·`whatToLook`·`caveat` | ⓘ 툴팁 3줄 |
| `topic` | 제목·국가·업종·발생일·방향·영향 | 관련 뉴스·캡션 |
| `topic_company` | 토픽 ↔ 직접 영향 종목 | 관련 토픽 합집합 |
| `fx_rate` | **직접 읽지 않는다** — 001 `FxGate` 경유(헌법 III) | `priceKrw` |

> ⚠️ `topic_company`는 001 `-101` 브랜치가 `data-model.md §6` 정정 7건으로 추가한 엔티티다. 티켓 본문에 *"**002 '이 종목 관련 토픽'**·005 영향 종목 칩·006 종목 바로가기의 원천"*이라고 적혀 있다. **`-101`이 `dev`에 머지돼야 이 테이블이 있다.**

---

## 1. 조회 창(window) — 표시 구간보다 더 읽어야 한다 ★

가장 틀리기 쉬운 부분이다. **표시 구간만 읽으면 이동평균선이 앞부분에서 끊긴다.**

| 파생 값 | 필요한 선행 거래일 |
| --- | --- |
| `ma20` | 20 |
| `ma60` | **60** |
| `volumeAvg20` · `volumeRatio` · `spike` | 20 |
| `week52` | **약 250** (52주) |

```
기간 탭 3M (약 62 거래일)을 그리려면
  차트용 조회 = 62 + 60 = 약 122 거래일   ← ma60이 첫 봉부터 그려지려면
  52주 위치   = 별도 집계 (250 거래일 max/min)
```

**규칙**: `ChartService`는 `range`가 요구하는 구간에 **선행 60거래일**을 더해 읽고, 파생 값을 계산한 뒤 **표시 구간만 잘라서** `bars`로 내려준다. `week52`는 `CompanyDetail`이 별도 집계 쿼리로 구한다(차트 응답에 없다).

선행 구간이 모자라면(신규 상장) 해당 값은 `null`이고, 화면은 **그 선을 그리지 않는다**(FR-010, 계약 `ma60` description).

---

## 2. 파생 값 정의

전부 `backend/.../company/calc/`의 **순수 함수**다 — DB·HTTP 없이 단위 테스트를 먼저 쓴다(헌법 IX, plan.md Structure Decision).

### 2-1. 이동평균 `ma20` · `ma60`

```
ma20[i] = mean(close[i-19 .. i])     // 자기 포함 20개
ma60[i] = mean(close[i-59 .. i])     // 자기 포함 60개
선행이 모자라면 null
```

단순이동평균. 가중·지수 아님(`spec/screens.md S5`가 `MA20`·`MA60`만 명시).

### 2-2. 거래량 평균과 배수 `volumeAvg20` · `volumeRatio` · `spike`

```
volumeAvg20[i] = mean(volume[i-20 .. i-1])   // ★ 자기 제외 — 직전 20거래일
volumeRatio[i] = volume[i] / volumeAvg20[i]
spike[i]       = volumeRatio[i] >= 2
선행 20거래일이 없으면 셋 다 null
```

**`ma`와 달리 자기를 제외한다.** `spec.md` FR-013이 *"직전 20거래일 평균"*이라고 못박았고, 의미상으로도 급증일이 자기 기준선을 희석하면 안 된다. 결과적으로 **21번째 거래일부터** 배수가 나온다 — Edge Case *"거래일이 20일 미만이면 판정하지 않는다"*와 일치한다.

`volumeAvg20`은 차트의 20일 평균선으로도 그려지므로(FR-011) 같은 값을 쓴다.

### 2-3. 52주 위치 `week52`

```
구간 = 오늘 - 364일 이후의 거래일               // 달력 52주. 거래일 개수로 세지 않는다
high = max(close, 구간)
low  = min(close, 구간)
fromHighPct = (현재가 - high) / high * 100      // 음수 → `52주 최고 대비 -8.2%`

구간 거래일 < 20 이면 week52 = null → 표시하지 않음
```

종가 기준이다. 장중 고가·저가는 `daily_price`에 없다.

**엔티티를 끌어오지 않고 집계 한 줄을 받는다** — `CompanyPriceStatsRepository.findWeek52Stats`가 `max·min·count`를 반환한다. 상세 요청마다 250행을 영속성 컨텍스트에 올릴 이유가 없다. 001 `DailyPriceRepository`에 메서드를 더하지 않고 002 소유 인터페이스를 따로 둔다.

**최소 20거래일은 002 오너 판단이다.** `spec.md` Edge Case가 *"52주 데이터가 없음(신규 상장)"*이면 표시하지 말라고 하면서 "없음"의 기준을 정하지 않았다. 상장 1일차면 `high == low == 그 종가`라 `52주 최고 대비 0.0%`가 나오는데, 숫자는 맞지만 뜻이 없다. 한 달치(약 20거래일)를 최소로 잡았다. 바꾸려면 `Week52Position.MIN_TRADING_DAYS` 하나다.

### 2-4. 업종 평균 등락률 `industryAvgChangePct`

```
요청 필터에 걸린 종목들의 등락률 단순평균
→ 요약 줄 `반도체 · 8종목 · 업종 평균 +1.8%`
```

⚠️ **2026-09-07 — 모집단이 (industry, market)에서 (industry)로 넓어졌다.** 화면이 시장 탭을 걷고 `market`을 보내지 않게 되면서(FR-002 폐기) 서버는 그 응답에 담은 카드들로 평균을 낸다 — **두 시장 합산**이다. 계산 자체는 `IndustryChangeAverage.of()` 그대로이고 화면에 보이는 목록과도 어긋나지 않지만, **정렬 뱃지의 `industryAvg`는 여전히 (industry, market)별**이라(§2-5) 같은 화면에 기준이 다른 두 평균이 선다. 어느 쪽으로 맞출지는 `spec/screens.md §10` 미결이다.

시총 가중이 아니다. 종목 수가 업종당 3~5로 작아 가중의 의미가 없고, `spec/plan.md §14`가 시총을 확정 상수로 두지 않는다.

### 2-5. 업종 지표 평균 `industryAvg` · `industryCount`

```
대상 = 같은 (industry, market)에서 그 지표에 값이 있는 종목만      // ★ 결손 제외
industryCount = 그 종목 수
industryAvg   = 단순평균

ocf_sign만 다르다:
  industryAvg   = 양수 종목 수 / industryCount        // 0~1 비율
  화면 표기      = `업종 {round(avg*count)}/{count} +`  // 예: 업종 4/5 +
```

**결손 종목을 분모에 넣지 않는다** — `spec.md` Assumptions. `industryCount`가 0이면 `industryAvg = null`이고, 화면은 **그 지표를 렌더하지 않는다**(FR-023a, 헌법 II).

> ⚠️ `industryCount`는 001 계약에 **아직 없다.** [research.md R-02](research.md) · [contracts/README.md](contracts/README.md) 정정 요청 1.

### 2-6. 색 판정 `verdict`

```
value == null            → na
industryAvg == null      → na   (단, 화면은 이 경우 렌더 자체를 하지 않는다 — R-03)
metric == per && value<0 → na   (화면은 값을 `적자`로)

낮을수록 유리:  per · pbr · debt_ratio      → value < industryAvg ? good : bad
높을수록 유리:  revenue_yoy · op_yoy · op_margin → value > industryAvg ? good : bad
ocf_sign:                                    → value > 0 ? good : bad
```

`verdict`는 **색만** 정한다. 표시 여부는 `industryAvg`가 정한다([research.md R-03](research.md)).

### 2-7. 관련 토픽 집합

```
관련(companyId) = topic_company에서 직접 영향인 토픽
                ∪ 그 종목의 industry에 매핑된 토픽 (직접·간접 모두)

구간 = 차트 표시 봉의 첫날 ~ 마지막날            // 상·하한 둘 다 필요
       시세가 아예 없으면 오늘 - Range.calendarDays() ~ 오늘 (폴백)
업종 라벨 없는 토픽(industry IS NULL) 제외        // 007 FR-014 "저장되되 미노출"
상한 200행                                       // 계약에 페이징이 없어 서버가 자른다
```

**구간에 상한이 필요하다.** 하한만 두면 차트 마지막 봉보다 최신인 토픽이 목록에 들어와 **차트에 그 날이 없는데 목록에는 있는** 상태가 된다 — 시세 백필이 토픽보다 늦거나 휴장이 이어질 때 실제로 난다. 겹침 캡션도 봉이 있어야 배수를 잴 수 있다. (2026-09-21까지는 *"핀을 찍을 봉이 없다"*가 이 문단의 근거였다.)

**시세가 없을 때 목록을 비우지 않는다.** 신규 상장이나 시세 백필 실패로 봉이 0개면 구간을 정할 수 없는데, 그때 `items`를 비우면 화면이 *"이 기간에 관련된 뉴스가 없습니다"*라고 **거짓말**한다. 원인은 시세인데 뉴스 탓으로 보인다. 달력 구간으로 폴백한다.

**상한 200행은 002 판단이다.** 계약에 `/topics` 페이징이 없는데 `1Y` × 업종 매핑이면 실데이터에서 수백 건이 되고, 그 id를 전부 `in (:topicIds)`에 넣으면 바인드 파라미터 한계에 닿는다. 계약에 페이징을 넣을지는 001에 문의 중([contracts/README.md](contracts/README.md)).

`spec.md` FR-017. 계약 `/{id}/topics` description과 같다. **관련 뉴스와 캡션이 전부 이 한 집합**에서 나오므로 두 곳이 어긋날 수 없다.

`newsCount`(스크리너 카드)는 같은 집합을 **최근 30일**로 자른 개수다(spec.md Assumptions).

### 2-8. 겹침 캡션 `caption`

```
후보 = { d | d ∈ 관련 토픽 발생일 } ∩ { d | spike[d] == true }   // 표시 구간 안
없으면 caption = null

여러 건이면:
  1순위 가장 최근 날짜
  2순위 같은 날이면 impact == 'direct' 우선
  3순위 그래도 같으면 토픽 id 큰 것(최신)

caption = { topicId, date, title, volumeRatio: volumeRatio[d], changePct: 그날 등락률 }
```

`spec.md` FR-016 · Edge Case. **SC-005가 "겹치면 100% 표시, 안 겹치면 0건"을 요구**하므로 이 함수의 단위 테스트를 먼저 쓴다.

`changePct`는 그날 종가의 전 거래일 대비다 — 현재가 기준이 아니다.

⚠️ **2순위는 `topic.impact` 컬럼이다.** `topic_company` 멤버십(이 종목을 직접 가리키는가)과 **다른 것**이다 — 화면에 배지로 나오는 값은 `impact`이고(FR-015 acceptance ②) 스펙이 지정한 것도 이쪽이다. 구현 중 한 번 혼동해 `topic_company`로 판정했고, seed에 실제 반례가 있었다(`mock-kr-semi-2`는 `impact='indirect'`인데 `topic_company`로 000660에 연결됨).

---

## 3. 정렬 규칙 (스크리너)

계약 `sort` enum과 `spec.md` FR-003 대응.

| `sort` | 라벨 (이 문구 그대로) | 정렬 | 결손 처리 |
| --- | --- | --- | --- |
| `change` (기본) | 많이 오른 순 | `changePct` 내림차순 | — |
| `volume` | 평소보다 많이 거래된 순 | `volumeRatio` 내림차순 | `null`은 뒤 |
| `per` | 이익 대비 싼 순 | PER 오름차순 | **없거나 음수(적자)는 뒤** |
| `revenueYoy` | 잘 크고 있는 순 | 매출 YoY 내림차순 | `null`은 뒤 |

`per`·`revenueYoy`일 때만 `badge`가 붙고, **뱃지에도 `industryAvg`를 병기**한다(FR-005, 헌법 II). 나머지 둘은 `badge = null`.

---

## 4. 상태 전이

없다. 002는 조회 전용이며 어떤 엔티티의 상태도 바꾸지 않는다.
