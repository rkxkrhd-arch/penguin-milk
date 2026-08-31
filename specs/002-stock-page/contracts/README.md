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

## 3. 002 `spec.md`에 이 브랜치에서 반영할 것

정정 ②에 대응하는 화면 규칙이 `spec.md`에 없다. **이 브랜치에서 Edge Case 한 줄을 더한다**(002 오너 = 이 브랜치 작성자이므로 별도 승인 불필요).

> 미국 종목인데 환율 성공값이 한 번도 없음: 원화 자리에 `환율 정보 없음`. 달러 현재가·차트·거래량·관련 뉴스·참고 지표는 정상 표시하고 조회를 막지 않는다(매매 차단은 001 FR-019·003 소관). 국내 종목은 영향 없음.
