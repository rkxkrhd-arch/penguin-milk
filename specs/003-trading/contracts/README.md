# 003-trading 계약 (rev2)

> **003의 HTTP 표면은 `specs/001-foundation/contracts/openapi.yaml`에 이미 정의돼 있다.**
> rev1의 독립 슬라이스 `orders.openapi.yaml`은 폐기(tombstone만 남김) — 001 계약이 그 내용을 담고 `allOf` 조립으로 더 잘 구성돼 있으며, `backend`의 `OpenApiDiffTest`가 001 파일 하나만 대조한다.

## 003이 구현하는 operation (001 `openapi.yaml`)

| operationId | method · path | 스키마 | 근거 FR (x-fr) |
| --- | --- | --- | --- |
| `getOrderPanel` | `GET /api/companies/{companyId}/order-panel` | `OrderPanel` | 003 FR-001, FR-003, FR-004 |
| `previewOrder` | `POST /api/orders/preview` | `OrderRequestBase` → `OrderPreview` (allOf `Costs`) | 003 FR-022~FR-027 |
| `placeOrder` | `POST /api/orders` | `OrderConfirm` → `201 OrderResult` (allOf `Costs`) / `200` 재도착 | 003 FR-002, FR-005~009, FR-011, FR-016, FR-017 |
| `listMyOrders` | `GET /api/users/me/orders` | `MyOrder[]` | 004 FR-019·020 (003은 `saw` 저장만) |
| `getWallet` | `GET /api/wallet` | `Wallet` (+ `Position[]`) | 001 FR-011·026; 003 FR-012, FR-013 |

관련 스키마: `OrderPanel` · `OrderRequestBase` · `OrderConfirm` · `Saw` · `Costs` · `OrderPreview` · `OrderResult` · `MyOrder` · `Wallet` · `Position` · `FxRate` · `Quote` · `Side` · `Money` · `Error` — 전부 001 `components/schemas`.

## 003이 001 계약에 요구하는 정합 2건 (001 계약 docs MR — 003 코드 MR과 분리)

### ① 에러 응답 코드 `422` → `409` (research.md R-17)

`previewOrder`·`placeOrder`가 `'422'`로 `MARKET_CLOSED`·`INSUFFICIENT_CASH`·`INSUFFICIENT_QTY`를 묶어 놨다. 커밋된 `backend.common.error.ErrorCode` enum은:

- `MARKET_CLOSED`, `INSUFFICIENT_CASH`, `INSUFFICIENT_QTY` → **409 CONFLICT**
- `FX_UNAVAILABLE`, `QUOTE_UNAVAILABLE` → **503 SERVICE_UNAVAILABLE** (`retryable: true`)

`OpenApiDiffTest`가 `/v3/api-docs`(컨트롤러 생성) ↔ `openapi.yaml`을 대조하므로 둘이 어긋나면 빌드 실패. **계약을 코드에 맞춰 정정**한다:

```yaml
        '409':
          description: "MARKET_CLOSED · INSUFFICIENT_CASH · INSUFFICIENT_QTY (확정 시점 재검사)"
          content: { application/json: { schema: { $ref: '#/components/schemas/Error' } } }
        '503':
          description: "FX_UNAVAILABLE(환율 성공값 없음, 미국만) · QUOTE_UNAVAILABLE(현재가 조회 실패)"
          $ref: '#/components/responses/Unavailable'
```

### ② `Costs`에 요율 라벨 없음 (SC-011)

001 `Costs`는 `feeKrw`·`taxKrw` 금액만(플랫). SC-011은 확인 다이얼로그에 `위탁수수료 0.015%`처럼 **요율 라벨**을 요구.

- **기본안(계약 변경 없음)**: 프론트 `FeeBreakdown`이 `constants.md` / `TradingCostRates` 값으로 라벨을 조립. 서버는 금액만 내려도 SC-011 충족(라벨은 상수).
- **선택안**: 001 계약 `Costs`에 `fees: FeeLine[]`(`{key, label, amountKrw}`) 추가. 서버가 라벨까지 조립. 국내 매수 1줄 / 국내 매도 2줄 / 미국 매수 1줄 / 미국 매도 2줄.

3주차에 프론트 담당과 결정. 기본안이면 이 항목은 no-op.

## 목 서버

001 계약 하나로:

```
npx @stoplight/prism-cli mock specs/001-foundation/contracts/openapi.yaml
```

`gen:api`(001 tasks T033)도 001 파일을 소스로 `frontend/src/api/schema.d.ts`를 만든다 — 003 프론트는 그 타입을 쓴다.
