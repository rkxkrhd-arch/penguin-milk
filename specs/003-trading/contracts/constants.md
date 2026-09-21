# 003-trading 상수 계약 (rev2)

> 003이 쓰는 값 중 **저장 데이터가 아닌 상수**. 헌법 V·추가 제약·FR-017·FR-027.
> **요율·세율은 `spec/plan.md §14`가 단일 출처다 — 이 문서는 값을 복사하지 않고 가리킨다.** §14가 바뀌면 코드(`TradingCostRates`)만 §14를 다시 읽으면 되고 이 문서는 그대로다.
> 코드 상수 위치: `com.penguinmilk.backend.common.config.{TradingCostRates, MarketInfoText}` — 001 `Constants`(§14 시드·TTL) 옆, 같은 패턴.

## 1. 매매 비용 요율 — `spec/plan.md §14` (경고 3, 2026-08 근사치, 3주차 확정)

| 항목 | 적용 | 코드 상수 |
| --- | --- | --- |
| 국내 위탁수수료 | 매수·매도 | `TradingCostRates.KR_COMMISSION` |
| 국내 증권거래세 | **매도만** | `TradingCostRates.KR_TRANSFER_TAX` |
| 미국 위탁수수료 | 매수·매도 | `TradingCostRates.US_COMMISSION` |
| 미국 SEC 수수료 | **매도만** | `TradingCostRates.US_SEC_FEE` |
| 해외주식 양도소득세 | 매도, **표시 전용** | `TradingCostRates.US_CAPITAL_GAINS_TAX` |

- 값은 `spec/plan.md §14` 표에서 읽는다. **코드·문서 어디에도 §14와 다른 숫자를 두지 않는다**(헌법 추가 제약). T067 정적 검사가 `TradingCostRates` 밖의 요율 리터럴을 잡는다 (001 `ConstitutionArchTest`·T076 패턴 확장).
- 계산: 원화 체결금액 × 요율 → 항목별 `HALF_UP` 원 단위. 최소 수수료·우대 구간 없음. 달러로 계산해 환산하지 않는다(헌법 III, `research.md` R-04).
- 양도소득세: 양도차익 = `총 입금액 − (평단 × 수량 × 평균 체결 환율)`, 세액 = `양도차익 × 22%`. ≤0이면 `null` → 화면 `해당 없음 (손실 매도)`. 잔고·평단·손익·총 평가자산 무반영(FR-026).

## 2. 시장 기본 정보 3줄 — 매수 확인 다이얼로그 (`MarketInfoText` 상수, FR-023, R-15)

**국내 (KR)**
1. `09:00–15:30(한국시간)에만 거래됩니다`
2. `원화로 바로 결제됩니다`
3. `팔 때 증권거래세 0.15%가 붙습니다`

**미국 (US)**
1. `한국시간 밤 22:30–05:00에 거래됩니다(서머타임 21:30–04:00)`
2. `15분 지연 시세로 체결되고 환율이 적용됩니다`
3. `팔아서 남은 이익에는 한국이 세금을 부과합니다`

`preview` 응답 `marketInfo`: 매수 = 위 3줄, **매도 = 빈 배열** `[]` (001 `openapi.yaml` `OrderPreview.marketInfo` "매도는 빈 배열"). 결과 다이얼로그에는 붙지 않는다.

## 3. 양도소득세 안내 3줄 — 미국 매도 확인 다이얼로그 (`CapitalGains` 상수, FR-026)

1. `미국이 아니라 한국이 부과합니다`
2. `연 250만원까지 공제되고 이듬해 5월에 신고합니다`
3. `잔고에서 바로 빠지지 않습니다`

`preview` 응답 `capitalGains.notes` (001 `openapi.yaml` `OrderPreview.capitalGains.notes`, `minItems: 3, maxItems: 3`). 미국 매도만 — 그 외 `capitalGains: null`.

## 4. 컷인 조건 8개 → 이미지 키 (`CutInRule` 상수 맵, FR-017, R-11)

| # | 조건 | 이미지 키(가칭) | 판정 시점 | 판정 데이터 |
| --- | --- | --- | --- | --- |
| ① | 계정의 첫 매수 체결 | `welcome` | 체결 응답 (003) | `OrderRepository.countByUserId == 0` |
| ② | 직전 5거래일 −5% 이하인 종목을 매수 | `averaging_down` | 체결 응답 (003) | `DailyPriceRepository.findRecent(companyId, PageRequest.of(0, 6))` |
| ③ | 매도한 종목이 매도가 대비 +10% 이상 급등 (매도 후 7일 내, 1회) | `sold_too_early` | 포트폴리오 열람 (004) | — |
| ④ | +10% 이상 익절 매도 | `take_profit` | 체결 응답 (003) | 매도 체결가 vs `position.avg_price_local` |
| ⑤ | 포트폴리오 누적 수익률 +20% 이상 | `genius` | 포트폴리오 열람 (004) | — |
| ⑥ | 포트폴리오 누적 수익률 −20% 이하 | `hodl` | 포트폴리오 열람 (004) | — |
| ⑦ | 전액 현금인데 그 시장 **종목 평균** 등락률 +3% 이상 | `watching` | 포트폴리오 열람 (004) | `CompanyRepository.findByMarket` 전 종목의 `changePct` 산술평균 |
| ⑧ | 한 종목 비중 80% 이상 | `all_in` | 체결 응답 (003) | 체결 후 `AssetValuationService` `weightPct` |

- 동시 충족 시 우선순위 **①→⑧ 순서로 1개만**. 같은 조건은 하루 1회.
- 003 응답: 001 `openapi.yaml` `OrderResult.cutIn` = `{ key: string }` 또는 `null`.
- **이미지 파일이 없어도 클라이언트는 조용히 무시**하고 다이얼로그만 띄운다(FR-018). 이미지 4종부터 제작(D0 #6).
- 판정 데이터 조회 실패 → 컷인 생략, 체결·조회는 정상(Edge Case).
- 조건→키 매핑은 **상수 맵. DB 테이블·Kafka 토픽·이벤트를 만들지 않는다**(헌법 V).

## 5. 시장 개장 시간 (참고 — 판정은 `market_calendar`가 한다, R-06)

| 시장 | 정규장 (한국시간) | 서머타임 (한국시간) |
| --- | --- | --- |
| 국내 (KR) | 09:00 – 15:30 | — |
| 미국 (US) | 22:30 – 05:00 | 21:30 – 04:00 |

- 실제 개폐 판정은 `MarketCalendarRepository`(001)의 `is_trading_day`·`open_at`·`close_at`(007이 서머타임·공휴일 반영해 적재). 003은 이 표를 하드코딩하지 않는다.
- `MarketHours`는 서버 시각 기준, **Redis 캐시 없음** (ArchUnit `lowLevelDataAccessOnlyInAllowedPlaces`).
- 프리·애프터마켓 없음. 예약 주문 없음.

## 6. 도메인 에러 코드 (상수 아님 — 001 `ErrorCode` 재사용, R-17)

003은 새 에러 코드를 만들지 않는다. `backend.common.error.ErrorCode`에 이미 있는 것을 던진다:

`MARKET_CLOSED`(409) · `INSUFFICIENT_CASH`(409) · `INSUFFICIENT_QTY`(409) · `FX_UNAVAILABLE`(503) · `QUOTE_UNAVAILABLE`(503) · `UNAUTHENTICATED`(401) · `NICKNAME_REQUIRED`(403) · `VALIDATION`(400).

`throw new CustomError(ErrorCode.INSUFFICIENT_CASH)` — HTTP 상태·`retryable`은 코드가 가진다. 컨트롤러·서비스는 try/catch를 두지 않는다(001 R-06).
