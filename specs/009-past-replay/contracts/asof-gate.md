# Contract: as-of 게이트 (009-past-replay)

**Phase 1** · 2026-09-14 · [plan.md](../plan.md) · [research.md](../research.md) R7

세션의 모든 읽기가 통과하는 단일 계층의 규약이다. HTTP 계약이 아니라 **패키지 경계의 계약**이라
`openapi.yaml`이 아니라 여기에 쓴다. 스펙은 이것을 2차 최대 리스크로 적었다 — 커서가 2020년 3월인데
화면에 2020년 12월 주가가 보이면 버그가 아니라 서비스가 가르치는 내용 자체가 틀린다.

## 1. 기준 값은 하나다

`week_end_on`(`replay_session`) 하나가 모든 필터의 기준이다. 다른 시점 개념을 만들지 않는다 —
"오늘", "요청 시각", "세션 시작일" 중 어느 것도 조회 조건에 들어가지 않는다.

```
AsOfCursor { sessionId, runId, weekNo, weekEndOn, walletId }
```

`replay` 패키지의 **모든 조회 메서드가 이 값을 첫 인자로 받는다.** 선택 인자가 아니다. 인자를 필수로
두면 "커서 없는 조회 금지"(FR-036)가 컴파일러의 일이 된다.

## 2. 자료별 조건

| 자료 | 조건 | 원천 |
| --- | --- | --- |
| 가격 · 거래량 | `trade_date <= weekEndOn` | `daily_price` |
| 토픽 · 키워드 | `occurred_on <= weekEndOn` | `topic` · `topic_company` · `topic_article` |
| **재무 지표** | **`disclosed_on <= weekEndOn`** | `replay_week_metric`(키가 이미 주차다) |
| 업종 평균 | 그 주차까지 공시된 종목으로만 재계산 | `replay_week_metric`을 `IndustryMetricAverage`에 |
| 환율 | `as_of <= weekEndOn 23:59 KST`의 최신 1행 | `fx_rate`, `FxGate.getUsdKrwRate(at)`만 통과 |
| 평가 · 현재가 | **그 주차 종가로만 평가** | `daily_price`. Redis `price:*`를 읽지 않는다 |

**재무가 공시일 기준이어야 하는 이유**: 2019년 4분기 실적은 2020년 2월에야 존재한다. 회계기간
(`financial_fact.fiscal_period`)으로 거르면 미래 정보가 샌다. 같은 경고가 007에도 이미 적혀 있다
(`specs/007-pipeline/review-guide.md:145`).

## 3. 금지 목록 — 빌드가 막는다

`replay` 패키지 안에서 아래를 금지한다. `arch/FxSourceScanTest.java`가 환율에 대해 하는 일을 그대로
복제해 `ReplaySourceScanTest`가 소스를 스캔한다.

| 금지 | 이유 | 대신 |
| --- | --- | --- |
| `QuoteService` 참조 | Redis 실시간 현재가(FR-037·SC-011) | 주차 종가 조회 |
| `getUsdKrwRate()` 무인자 | 오늘 환율로 환산된다(FR-039·SC-010) | `getUsdKrwRate(at)` |
| `OffsetDateTime.now()` · `LocalDate.now()` · `Instant.now()` | 커서와 무관한 시각이 끼어든다 | 커서의 `weekEndOn` |
| `AssetValuationService.valuate()` | 내부에서 현재가와 현재 환율을 읽는다 | 세션 전용 평가 경로 |
| `findByUserId...` 계열 | 실시간 지갑이 섞인다 | 커서의 `walletId` 기준 조회 |

**기존 서비스에 분기를 넣지 않는다.** 실시간 현재가를 읽는 지점이 9곳, 현재 환율을 읽는 지점이
8곳이다. 열일곱 곳에 분기를 심는 것보다 세션이 그 열일곱 곳을 **아예 부르지 않게** 하는 편이 검증
가능하다. 화면마다 거는 방식은 반드시 한 곳을 빠뜨린다(FR-036).

### 함께 고쳐야 하는 기존 아키텍처 규칙 둘

`arch/ConstitutionArchTest.java`가 `replay`를 모르기 때문에 그대로 두면 빌드가 깨진다.

- `:112-113` 원화 환산 허용 패키지가 `fx·wallet·order·company` 넷으로 고정 — `replay`를 더한다.
  환산이 `FxGate`를 통과하므로 헌법 III 위반이 아니고, 허용 목록만 낡았다.
- `:31-32` 저수준 데이터 접근 허용 목록에 `replay`가 없다 — **더하지 않는다.** 커서를 Redis가 아니라
  DB에 두기로 했으므로(R8) 규칙을 그대로 두면 Redis 접근이 자동으로 막힌다.

## 4. 누출 0건을 증명하는 방법 (SC-001·FR-041)

**통합 테스트 하나가 구간 전수를 돈다.** 구간 스무 개 × 주차 전수에 대해 세션이 반환하는 모든 응답을
모아, `weekEndOn`보다 뒤의 날짜를 가진 레코드가 한 건도 없음을 단언한다.

- 판정은 **응답 본문의 날짜 필드 전부**를 훑는다. 필드 이름을 열거하지 않고 JSON을 재귀로 돌며
  `YYYY-MM-DD` 꼴과 타임스탬프를 전부 꺼낸다. 열거하면 새 필드가 늘 때 검사에서 빠진다.
- 픽스처는 **커서 이후에 데이터가 반드시 존재하도록** 만든다. 구간 끝 뒤에 시세·토픽·공시가 없으면
  "안 샜다"가 아니라 "샐 것이 없었다"가 되고, 초록불이 가짜가 된다. 같은 함정을 피한 선례가
  `frontend/src/components/shell/__tests__/SideNav.test.tsx:163`에 있다.
- 재무는 **2월 공시분과 5월 공시분을 함께 넣고** 3주차(3월)에 2월 것만 보이는지 본다(FR-035 시나리오 3).

**선행 조건**(FR-041·R15): 2026-09-06 확인에서 feature 브랜치 MR에 파이프라인이 붙지 않았고 파이프라인
성공이 머지 조건도 아니었다. 그 상태에서는 이 테스트가 빨개져도 머지를 막지 못한다. **008 T031이
닫혀야 이 계약이 실효를 갖는다.** 그래도 테스트를 먼저 쓴다 — 로컬 `./gradlew check`로는 즉시 돈다.

## 5. as-of 배지 (FR-040·SC-002)

세션의 모든 화면이 `3주차 · 2020-03-13 기준` 형태의 배지를 상시 노출한다. 값은 응답이 싣고 오는
`weekNo`·`weekEndOn`이고 화면이 계산하지 않는다.

배지는 사용자에게 기준 시점을 알리는 장치이자 **개발자가 누출을 눈으로 잡는 장치**다. SC-002가
"배지가 가리키는 날짜와 그 화면이 보여 주는 데이터의 최신 날짜가 어긋난 사례 0건"을 요구하므로, 배지
값과 본문 날짜의 대조가 §4 테스트의 판정 항목에 함께 들어간다.

## 6. 커서 전진 (FR-042)

```
UPDATE replay_session
   SET current_week = current_week + 1, week_end_on = ?
 WHERE id = ? AND current_week = ? AND status = 'active'
```

영향 행이 0이면 `409`. 되돌리기·건너뛰기·중복 전진이 이 조건 하나로 막힌다. 클라이언트가 보낸 주차
번호는 **일치 확인에만** 쓰고 목적지로 쓰지 않는다.

`남은 기간 건너뛰고 결과 보기`(FR-032)는 이 경로의 예외가 아니다 — 전진이 아니라 `status`를 `ended`로
바꾸는 별도 경로이고, 그 뒤 매매 경로가 없다.

**되돌리는 경로는 화면·주소·API를 통틀어 0개다**(SC-012). 화면에서 `이전 주` 버튼을 없애는 것만으로는
부족하다. 주소를 고치거나 요청을 직접 보내면 커서를 되돌릴 수 있고, 그러면 이미 결과를 본 주차를 다시
사는 일이 가능해진다.
