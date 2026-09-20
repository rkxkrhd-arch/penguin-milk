# Implementation Plan (서빙): 과거 뉴스 열람과 과거 모의투자 US2~US5 (009-past-replay)

**Branch**: `docs-S15P21E103-90-009-serving-plan` | **Date**: 2026-09-16 | **Spec**: [spec.md](spec.md)

**Input**: `spec.md`(dev `ca8f480` 기준, Clarifications Session 2026-09-15 반영)과
[plan.md](plan.md)(US1 · S15P21E103-234). 코드 확인은 2026-09-14~16에 `origin/dev`에서 했고
줄 번호가 아니라 **파일과 메서드 이름**으로 적는다. 서빙 코드는 아직 한 줄도 없다.

**왜 별도 문서인가.** [plan.md](plan.md)가 *"이 plan은 US1과 그 뒤에 붙는 뉴스 백필 실행까지를
설계한다 … US2~US5의 설계는 이 plan을 확장하거나 별도 plan으로 잇는다"*라고 열어 두었다. US1은
지금 실행 중이라(창 W1~W3 백필, 1일치 E2E 실측) 그 문서를 건드리면 진행 중인 작업과 부딪힌다.
**그래서 잇는 쪽을 골랐다.** 태스크 번호도 `T`가 아니라 `S`를 쓴다.

## US1에서 이어받는 것과 이 문서가 맡는 것

| 자료 | 만드는 쪽 | 이 문서가 하는 일 |
| --- | --- | --- |
| `market_calendar`·`daily_price`·`fx_rate`·`macro_daily(spx)` | US1 | 읽기만 한다 |
| **`news_day_status`** | US1 (`report.run` 끝에서 기록, plan §R7) | **읽기만 한다.** 날짜 선택기와 시나리오 목록이 이 표 하나만 본다(FR-008) |
| `topic`·`topic_article`·`topic_keyword` | 007 파이프라인 | 커서 기준으로 읽는다 |
| `financial_fact` | 007 (T081 선행) | 주차별로 다시 뽑는다(S4) |
| 확정 창 셋 | US1 설정값 | 프리셋을 그 안에서만 만든다(FR-020) |

**경계가 깨끗하다.** US1이 쓰고 US2~US5가 읽는다. 이 문서는 US1의 표를 고치지 않는다.

## Summary

과거 날짜의 뉴스를 열어 보고(US2), 확정 창에서 만든 문제 하나를 골라 플레이 지갑으로 들어가서
(US3), 한 주씩 전진하며 그 시점에 존재하던 정보만 보고 매매한 뒤(US4), 즉시 채점과 해설을
받는다(US5).

설계의 축은 넷이다.

1. **날짜를 얹는다** — 백엔드는 뉴스 날짜를 정하는 단일 지점(`topic/NewsDateResolver`)에 인자를
   더하고, 프론트는 **요청 URL과 쿼리 키를 같은 함수에서 만드는 통과 지점**을 새로 만든다(S7).
2. **세션 전용 읽기 경로를 따로 낸다** — 새 패키지 `replay`를 두고 세션이 부르는 조회를 전부 그
   안에 새로 낸다. 기존 서비스에 "세션이면 커서 기준" 분기를 **넣지 않는다**(S1).
3. **돈 계산은 한 곳에서 돈다** — 체결에서 가격·환율·체결 시각을 인자로 받는 코어를 뽑아 실시간과
   세션이 같은 산식을 쓴다. 채점은 1차 순수 함수를 그대로 쓰고 진입점만 새로 낸다(S5·S6).
4. **1차를 먼저 지킨다** — 주문 집계 여섯 곳이 지갑이 아니라 사용자 기준이라 플레이 주문이 생기는
   순간 확인율·기여도·컷인·주문 목록·T+1 채점이 함께 오염된다(FR-024). **플레이 주문이 0건인
   지금 고치면 1차 결과가 달라지지 않는다.**

**문제집이라는 성격이 설계에 미치는 영향.** 스펙이 이것을 문제집으로 확정했다(Clarifications
2026-09-15 · FR-049-A). 그래서 **회차가 일급 개념**이다. 같은 문제를 다시 풀면 새 회차이고 지갑도
새로 생기며 이전 회차 기록이 남는다. 1차가 `wallet`에 `kind`·`run_id`를 넣어 둔 것이 정확히 이
구조라 **스키마 변경이 없다**(FR-024). 해설은 프리셋에 붙고 채점 화면에서만 보인다 — 플레이 도중에
보이면 답을 알려 주는 셈이다.

## Technical Context

**Language/Version**: Backend **Java 21** / Spring Boot 3.3.4(`src/main/java`, Kotlin 아님) ·
Frontend **TypeScript 5** / Next.js 15 · React 19 · Pipeline **Python 3.12**(주차 재무 적재만)

**Primary Dependencies**: 새 의존성 **0개**. Backend는 Spring Data JPA·Flyway, Frontend는 TanStack
Query 5·Zustand 5·Tailwind 4를 그대로 쓴다.

**Storage**: PostgreSQL 16 — **새 표 넷 + 컬럼 하나**(§데이터 모델). Redis — **세션은 쓰지
않는다**(S2). HDFS — 이 문서 범위 밖이다.

**Testing**: `./gradlew check` — JUnit 5 · AssertJ · Testcontainers · **ArchUnit**(기존
`ConstitutionArchTest` 갱신 + `ReplaySourceScanTest` 신규) · 계약 diff. Frontend `pnpm test`(vitest).
**돈 경로는 테스트 선행 + 리뷰어 2명**(헌법 IX).

**Target Platform**: Docker Compose `core` 프로파일에서 US2~US5 전체가 돈다. `data` 프로파일에
기동 의존하지 않는다(헌법 추가 제약). 주차 재무 적재만 `data` 쪽에서 프리셋 확정 시 한 번 돈다.

**Performance Goals**: 날짜 선택 → 토픽 표시 1초(SC-004) · **주차 전진 → 주차 화면 네 가지 1초
(SC-016)** · 둘 다 95번째 백분위

**Constraints**: 세션 경로에서 실시간 현재가를 읽는 코드 0곳이고 **빌드가 막는다**(SC-011) · 커서
이후 데이터 노출 0건(SC-001) · 되돌리는 경로가 화면·주소·API를 통틀어 0개(SC-012) · 재무는 공시일
기준(SC-013) · 1차 화면의 동작을 바꾸지 않는다(FR-050·SC-014)

**Scale/Scope**: 프리셋 착수 시점 셋(창 하나당 하나, 각 12주 이하) · 종목 48 · 세션당 최대 26주 ·
새 엔드포인트 12개 + 기존 뉴스 경로 넷에 인자 추가

## Constitution Check

*GATE: 설계 결정 전에 통과해야 한다.* — 헌법 1.0.2 기준.

| 원칙 | 판정 | 근거 |
| --- | --- | --- |
| **I 스펙이 진실** | **예** | FR-009~FR-050 중 US2~US5 몫만 구현한다. 새 FR을 만들지 않았다. 코드 확인에서 드러난 스펙 오류는 이미 스펙에 반영했다(MR !383·!399) |
| **II 정보 위계** | **예** | 주차 화면의 재무(FR-033 ③)는 3급 지표다. 참고 지표 스트립 하나에 담고 카드형으로 쪼개지 않으며 **업종 평균 없이 표시하지 않는다.** 주차별 업종 평균을 만드는 이유가 이것이다(S4). ⓘ 툴팁 3줄은 `metric_help`를 그대로 쓴다 |
| **III 환율 단일 통과** | **예** | 세션 환산도 `FxGate.getUsdKrwRate(at)` 하나만 통과한다. `at` 인자는 1차가 시그니처만 열어 두었고 구현이 무시하므로 **구현과 그것을 굳힌 테스트를 함께 고친다**(S5). `ConstitutionArchTest`의 환산 허용 패키지에 `replay`를 더하는 것은 **규칙 목록 갱신이지 원칙 완화가 아니다** |
| **IV LLM 격리** | **예** | US2~US5에 LLM이 없다. 해설은 사람이 쓴 글이다(FR-049-A). 서빙 경로 호출 0건 |
| **V 단순성** | **예** | 새 표 넷의 필요성을 각각 적었다. **만들지 않은 것이 더 많다** — 주차 롤업 표(S3), 업종 평균 저장(S4), 커버리지 표(US1의 `news_day_status`를 읽는다). 새 Kafka 채널·새 의존성 0 |
| **VI 2차 확장 대비** | **예** | 1차가 열어 둔 넷을 실제로 쓴다 — 리포지토리 계층, `getUsdKrwRate(at)`, `Wallet.kind`·`run_id`, 채점 엔진 분리. 새 조회도 전부 리포지토리 계층에만 둔다 |
| **VII 인증·개인정보** | **예** | 세션은 로그인 + 닉네임 확정이 필요하다. 저장은 `google_sub`만 그대로. **회차 기록과 판단 이력은 본인만 조회한다** — 남의 회차를 여는 경로를 만들지 않는다. 탈퇴 시 세션·지갑이 `ON DELETE CASCADE`로 함께 지워진다 |
| **VIII 용어** | **예** | 사용자에게 보이는 이름은 **`과거 모의 투자`**, 코드·표 이름은 `replay`. `glossary.md §8`에 이 구분을 더하는 일은 2026-09-17에 닫혔다 — 용어의 진실은 이 스펙과 코드 상수다 |
| **IX 테스트** | **예** | 돈 경로를 셋 바꾼다 — 체결 코어 인자화, 채점 스캔의 지갑 조건, 주문 집계 여섯의 지갑 조건. **셋 다 테스트 선행이고 MR은 리뷰어 2명이다.** NF-01 세 개가 머지 게이트로 그대로 선다 |
| 추가 제약 — 확정 상수 | 예 | 플레이 지갑 시드는 `Constants.SEED_KRW`를 그대로 쓴다. 거래 시장 미국만(FR-022) |
| 추가 제약 — core 프로파일 | 예 | 세션·채점·날짜 열람이 전부 `core` 안에서 돈다. **`news_day_status`가 PG에 있는 덕분에** 서빙이 HDFS를 읽지 않는다 |

위반 없음 — Complexity Tracking을 비운다.

---

## 설계 결정

### S1. as-of 게이트 — 세션 전용 읽기 경로를 새로 내고, 기존 조회에 분기를 넣지 않는다 ★

**결정.** 새 최상위 패키지 `com.penguinmilk.backend.replay`를 두고 **세션 화면이 부르는 조회를
전부 이 패키지 안에 새로 낸다.** 커서는 값 하나(`AsOfCursor`: 세션·회차·주차·주차 종료일·지갑)이고,
이 패키지의 **모든 조회 메서드가 그 값을 첫 인자로 필수로 받는다.**

**근거.** FR-036이 "화면마다 거는 방식은 반드시 한 곳을 빠뜨린다"고 적었고, FR-037이 그 무게를
숫자로 적어 두었다 — **실시간 현재가를 읽는 곳 아홉, 현재 환율을 읽는 곳 여덟, 합쳐 열일곱**이다.
열일곱 곳에 분기를 심는 것보다 세션이 그 열일곱 곳을 **아예 부르지 않게** 하는 편이 검증 가능하다.
인자를 필수로 두면 "커서 없는 조회 금지"가 컴파일러의 일이 된다.

**fail-closed는 계층 안에서 지킨다.** Clarifications가 "커서 없이 게이트에 도달하면 오류로 실패하고
빈 결과로 대체하지 않는다"로 정했다(FR-036). 인자를 필수로 두면 컴파일 단계에서 대부분 걸리고,
런타임에 남는 경로(커서가 만료·종료된 세션)는 예외를 던지고 지표에 남긴다.

**빌드가 막는 장치**(FR-041·SC-011): `arch/FxSourceScanTest`가 환율에 대해 하는 일을 그대로
복제해 `ReplaySourceScanTest`를 쓴다. `replay` 패키지 안에서 `QuoteService`, 무인자
`getUsdKrwRate()`, `OffsetDateTime.now()`·`LocalDate.now()`·`Instant.now()`를 금지한다.

**기존 아키텍처 규칙 둘을 함께 본다.** `arch/ConstitutionArchTest`의 원화 환산 허용 패키지가
`fx·wallet·order·company` 넷으로 고정돼 있어 `replay`를 더해야 한다. 저수준 데이터 접근 허용
목록에는 **더하지 않는다** — 그대로 두면 커서를 Redis에 두는 일이 자동으로 막힌다(S2가 DB를 고른
이유의 절반이 이것이다).

**기각.** 기존 서비스에 `Optional<LocalDate> asOf` 인자 추가 — 인자를 안 넘긴 호출부가 조용히
오늘을 보고, 그 사고가 FR-035가 막으려는 바로 그 사고다. AOP·ThreadLocal로 커서 주입 — 누락을
숨기고 테스트에서 재현이 안 된다.

### S2. 커서 — 서버가 소유하고 낙관적 갱신 한 문장으로 전진한다

**결정.** `replay_session`에 `current_week`와 `week_end_on`을 두고 전진을 한 문장으로 한다.

```sql
UPDATE replay_session
   SET current_week = current_week + 1, week_end_on = ?
 WHERE id = ? AND current_week = ? AND status = 'active'
```

영향 행이 0이면 거절한다(`409`). 클라이언트가 보낸 주차 번호는 **일치 확인에만** 쓰고 목적지로
쓰지 않는다.

**근거.** Clarifications가 "요청이 현재 주차를 실어 보내고 서버 커서와 다르면 거부한다"로 정했고
(FR-042), FR-029가 되돌리기를 금지한다. 한 문장으로 두면 **되돌리기·건너뛰기·중복 전진이 같은 조건
하나로** 막힌다. 같은 요청이 두 번 와도 두 번째가 0행이라 커서가 두 주 나가지 않는다.

`남은 기간 건너뛰고 결과 보기`(FR-032)는 이 경로를 쓰지 않는다. 전진이 아니라 상태를 `ended`로
바꾸는 별도 경로이고, 그 뒤 매매 경로가 없다.

**기각.** 클라이언트가 주차를 보내고 서버가 범위 검사 — 검사 한 줄을 빠뜨리면 FR-029가 무너진다.
커서를 Redis에 두기 — S1의 ArchUnit 규칙에 걸리고, 브라우저를 닫아도 남아야 한다(FR-029 엣지).

### S3. 주차 롤업 — 표로 만들지 않고 조회한다. 재무만 미리 만든다

**결정.** 주차 화면 네 가지(FR-033) 중 **셋은 조회**이고 **재무 하나만 미리 적재**한다.

| 주차 화면의 네 가지 | 만드는 방법 | as-of 조건 |
| --- | --- | --- |
| 그 주의 주가 변화 | `daily_price` 조회 | `trade_date <= week_end_on` |
| 그 주에 발생한 토픽 | `topic`·`topic_company`·`daily_price` 조회(정렬 점수, FR-033-A) | `occurred_on <= week_end_on`, 가격 반응은 `occurred_on` 이후 첫 종가까지만 |
| **그 시점 최신 공시 재무** | **`replay_week_metric` 미리 적재**(S4) | 키가 이미 주차다 |
| 내 포트폴리오 변화 | 세션 지갑의 `position`·`orders` | 평가는 주차 종가 |

**근거.** SC-016이 "주차 롤업을 미리 만들지 전진할 때마다 계산할지는 이 예산을 지키는 선에서
plan이 정한다"라고 넘겨 준 결정이다. 셋은 인덱스가 이미 있는 단순 범위 조회라 1초 예산에 여유가
있다(`idx_topic_occurred`·`idx_topic_company`·`daily_price` PK). **재무만 다르다** — 종목 48개의
공시 팩트를 주차마다 다시 접어야 하고 그 산식이 Java에 없다(S4).

**토픽 정렬 점수도 조회로 낸다(FR-033-A, 2026-09-17).** `topic_company`에 연결된 종목이 있으면
`daily_price`에서 `occurred_on` 이후 첫 종가와 그 전날 종가의 등락률(절댓값) × `topic.confidence`를
쓴다. 연결이 없으면 **`topic.confidence`를 그대로 쓴다** — `macro_daily`를 다시 조회하지 않는다.
간접 토픽의 `confidence`는 이미 007 `ai/batch/mapping.py`의 `map_indirect`가 `macro_daily`
변동을 σ₂₀로 정규화하고 `ai/dictionaries/sensitivity.csv`의 업종별 민감도를 곱해 만든 값이라,
여기서 같은 계산을 다시 하면 007과 009에 산식이 두 벌 생긴다(S4와 같은 이유, 헌법 V). `topic_id`
인덱스 범위 안의 단순 조회라 별도 표를 만들지 않는다 — S3의 "표로 만들지 않는다" 원칙을 그대로
따른다.

롤업 전체를 표로 만들면 프리셋 × 주차 × **사용자**만큼 늘고, 원천이 바뀌었을 때 어느 쪽이 진실인지
판정할 자리가 없다. 헌법 V의 "하지 않는 것"에 해당한다.

### S4. 주차 재무와 업종 평균 — 프리셋 확정 시 파이프라인이 미리 계산한다

**결정.** 프리셋을 `reviewed`로 확정할 때 배치가 **그 프리셋의 주차마다** 재무 스냅샷을 계산해
`replay_week_metric`에 넣는다. 계산은 Python의 `compute_snapshot(..., as_of=주차_종료일)`
(`ai/collector/financial.py`)을 **그대로 부른다.** 업종 평균은 Java의 순수 함수
`company/calc/IndustryMetricAverage`를 그대로 쓰되 입력을 이 표에서 뽑는다.

**근거.** 스펙 FR-038이 정정된 그대로다 — 기준 시점 인자를 받는 정규화 함수는 **파이프라인에만**
있고 백엔드에는 재무 팩트를 읽는 코드가 아예 없다. 선택지는 산식을 Java에 다시 쓰거나 Python으로
미리 계산해 두는 것 둘인데, **다시 쓰면 두 산식이 어긋나도 아무도 모른다.** 프리셋 셋 × 최대 12주 ×
48종목이면 최대 1,728행이고 확정 뒤에 바뀌지 않는다.

**업종 평균을 저장하지 않는 이유.** 1차가 뷰를 버리고 Java 순수 함수로 계산한다(FR-038 정정).
같은 산식이 돌아야 하므로 **입력만 주차 것으로 바꾸고 함수는 그대로 둔다.** 뷰
`industry_metric_avg`는 읽는 코드가 없으므로 건드리지 않는다.

**선행.** 007 T081(재무 수집을 새벽 체인에 넣는 일)이 닫혀야 채울 팩트가 있다. 그 전에는 이 표가
비고, 주차 화면의 재무 칸이 비어 보인다.

### S5. 체결 — 가격·환율·체결 시각을 인자로 받는 코어를 뽑는다

**결정.** `order/OrderPlacement`에서 **체결 코어**를 뽑아낸다. 실시간은 지금처럼 현재가·현재
환율·현재 시각을 구해 코어에 넘기고, 세션은 **주차 종가·주차 환율·주차 종료일**을 넘긴다.

**근거.** FR-030이 "체결가는 해당 주차 종가"를, FR-039가 "환산에는 그 주차 시점 환율"을 요구하고,
스펙이 체결 시각까지 더했다 — 1차 체결 기록이 시각을 주입 시계가 아니라 벽시계에서 읽어서, 그대로
두면 2020년 주차 주문의 체결 시각이 오늘로 박히고 주차별 판단 이력(FR-047)이 어느 주의 매매인지
말하지 못한다. **셋을 따로 고치면 세 번 고치게 되므로 한 번에 인자로 만든다.**

돈 계산이 한 곳에서 돌아야 수수료·세금·평단 갱신이 두 벌이 되지 않는다(헌법 IX).

**`getUsdKrwRate(at)` 구현이 함께 필요하다.** 1차가 시그니처만 열어 두었고 구현이 `at`을 무시하며,
**무시한다는 사실이 테스트로 굳어 있다**(`fx/FxGateTest`의 `atArgumentIsIgnored`). as-of를 구현하면
그 테스트가 반드시 깨지므로 **뒤집는 것이 태스크에 들어간다.** `fx/FxRateRepository`에 as-of 조회
메서드 하나를 더한다.

**기각.** 리플레이용 체결 서비스를 따로 쓰기 — 돈 경로가 두 벌이 되고 테스트도 두 벌이 된다.

### S6. 채점 — 순수 함수는 그대로, 진입점과 신규 산식 둘은 새로

**결정.** `scoring/ScoringEngine`에 **구간 단위 진입점**을 새로 내고, 최대 낙폭과 종목별 기여도는
1차 순수 함수(`scoring/Scorecard`)를 그대로 쓴다. **환율 효과와 초과수익률은 새로 만든다.**

**근거.** 스펙 FR-043·FR-045가 정정된 그대로다. 기존 T+1 채점 메서드는 인자를 하나도 받지 않고
미채점 주문을 전량 스캔하며 T+1 종가가 박혀 있어 구간 채점에 쓸 수 없다. 반면 `Scorecard`의 최대
낙폭과 기여도는 static이고 DB를 모르므로 입력만 만들어 주면 된다.

**입력을 새로 만들어야 한다.** 최대 낙폭의 시계열이 1차에서는 `ranking_snapshot`(사용자 기준)에서
나오는데 세션에는 그 스냅샷이 없다. **주차 종가 평가값으로 시계열을 만든다.**

**환율 효과는 1차 것을 못 쓴다.** 그 계산은 `scoring`이 아니라 `wallet/AssetValuationService`에
있고 실시간 현재가와 현재 환율을 직접 읽는 서비스다. 주차 환율로 도는 **순수 함수를 새로 만든다.**

**벤치마크는 US1이 채운 `macro_daily(variable='spx')`를 읽는다.** 구간 양끝 종가의 비율이고
`change_pct`를 누적하지 않는다. 지수에 구멍이 있는 구간은 열을 숨기고 사유를 적는다 — **보간하지
않는다**(FR-044).

**해설은 채점 화면에서만 보인다**(FR-049-A). 프리셋에 붙어 있고 플레이 도중에는 내려보내지 않는다.
API가 주차 화면 응답에 해설을 싣지 않는 것으로 그것을 보장한다.

### S7. 프론트 날짜 — URL이 소유하고, 통과 지점을 하나 만든다

**결정.** 날짜는 `/news`의 쿼리 파라미터에 두고 **소유자를 URL 하나로** 한다(`useState` 사본 없음).
잘못된 형식은 `dateOrNull` 헬퍼가 오늘로 떨어뜨린다. 갱신은 `router.replace`. 그리고 `lib/news.ts`에
**요청 URL과 쿼리 키를 같은 함수에서 만드는 지점**을 하나 두고 여섯 훅이 공유한다.

**근거.** 스펙 FR-011이 말한 "한 곳"은 **백엔드의 `topic/NewsDateResolver`**이고 프론트에는 대응하는
단일 지점이 없다. 지금 여섯 훅이 각자 URL을 조립하고 쿼리 키에 날짜 축이 없다. **키에 축을
빠뜨리면 어제 캐시가 오늘 탭에 나온다** — 같은 사고의 기록이 `lib/queryKeys.ts` 주석에 쌓여 있다.
**URL과 키를 한 함수에서 만드는 형태는 검색이 이미 쓰고 있으므로**(`lib/search.ts`의
`searchParams()`를 `queryKeys.ts`가 그대로 키로 쓴다) 그 모양을 베낀다.

**반대 결정과의 관계.** `lib/globe/store.ts`가 "국가 선택을 URL에 두지 않는다"고 적었고 근거는
`useSearchParams`가 Suspense 경계를 요구해 뉴스 페이지가 통째로 CSR로 내려간다는 것이었다.
**그 근거가 지금은 유효하지 않다** — `/news`는 이미 `"use client"`라 잃을 SSR이 없다. 국가는 여전히
URL에 두지 않고(조작이 잦고 공유 요구가 없다) **날짜만 둔다**(FR-017이 새로고침과 공유를 요구한다).

**미생성과 0건을 화면이 가르는 방법.** `news_day_status`를 읽는 응답이 그 날이 백필됐는지와 토픽이
몇 건인지를 함께 실어 준다. 행이 없으면 미생성(`이 시기는 아직 준비되지 않았습니다`), 행이 있고
`topic_count`가 0이면 1차의 빈 상태 문구다(FR-013·SC-005).

**선행 순서.** `specs/001-foundation/contracts/openapi.yaml`에 파라미터를 먼저 쓰고 `pnpm gen:api`를
돌린다. `schema.d.ts`는 생성물이라 직접 고치지 않는다(`frontend/AGENTS.md`).

### S8. 진입점 — 레일이 아니라 계정 메뉴에 둔다

**결정.** `과거 모의 투자`를 좌측 레일(`NAV_ITEMS`)이 아니라 계정 메뉴
(`components/shell/AccountMenu.tsx`)에 둔다.

**근거.** FR-018이 "전역 모드 전환이 아니라 들어갔다 나오는 기능"이라고 적었는데 상시 레일은 전역
모드처럼 읽힌다. 그리고 `components/shell/navItems.ts`가 **"네 개다. 지갑은 항목으로 두지 않는다 —
레일이 길어지므로"**라는 결정을 명시적으로 적어 두었다. 다섯 번째를 넣는 것은 그 결정을 뒤집는
일이고, 뒤집을 이유가 FR-018과 오히려 반대다. 계정 메뉴는 이미 "레일을 늘리지 않고 진입점을
만드는" 수단으로 쓰인다(내 지갑).

**부수 효과.** `components/shell/__tests__/SideNav.test.tsx`가 `/과거/` 문구가 화면에 없음을
단언한다(001 FR-010, 모드 토글 금지). 계정 메뉴에 두면 그 테스트가 그대로 통과한다 — **1차 가드를
건드리지 않는다.**

**오너 확인이 필요하다.** FR-018의 "메뉴"가 레일인지 계정 메뉴인지 스펙이 정하지 않았다.

---

## 데이터 모델

**새 표 넷 + 컬럼 하나.** `V1`은 동결이므로 `specs/001-foundation/schema.sql`과 새 `Vn`을 **함께**
고친다. `SchemaSyncIT`가 pg_dump로 둘을 대조한다. `news_day_status`는 US1이 만들므로 여기 없다.

### `scenario_preset` — 문제 하나 (FR-020·FR-021·FR-049-A)

```sql
CREATE TABLE scenario_preset (
    id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    title        TEXT     NOT NULL CHECK (title <> ''),
    start_on     DATE     NOT NULL,
    end_on       DATE     NOT NULL,
    weeks        SMALLINT NOT NULL CHECK (weeks BETWEEN 4 AND 26),   -- FR-021
    commentary   TEXT,                                               -- 해설 (FR-049-A)
    reviewed     BOOLEAN  NOT NULL DEFAULT FALSE,
    reviewed_on  DATE,
    CHECK (end_on > start_on),
    CHECK (reviewed = (reviewed_on IS NOT NULL)),
    CHECK (NOT reviewed OR commentary IS NOT NULL)                   -- 검수 확정 = 해설이 있다
);
```

- **목록 게이트는 쿼리에 있다.** `reviewed`가 참이고 구간의 모든 날짜가 `news_day_status`에 있는
  것만 내보낸다. FR-020이 "품질이 낮을 수 있다고 써 붙이고 내보내는 기능은 만들지 않는다"고 못
  박았으므로 걸러내는 자리가 화면이 아니라 목록 쿼리여야 한다.
- **마지막 CHECK가 FR-049-A를 스키마에서 보장한다.** 해설 없이 확정된 프리셋이 생기면 채점 화면에
  빈 칸이 남는다.
- `weeks`를 날짜에서 유도하지 않고 저장한다 — 주차 경계가 거래일 달력을 따르므로 날짜 차이와 다를
  수 있고, 확정 시점의 값이 세션의 진실이다.

### `replay_session` — 회차와 커서 (FR-023·FR-027·FR-029·FR-042)

스펙 Key Entities의 `ReplaySession`과 `WeekCursor`를 **한 표에 둔다.** 커서가 세션마다 정확히
하나이고 수명이 같아 나눌 이유가 없다.

```sql
CREATE TABLE replay_session (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id       BIGINT      NOT NULL REFERENCES users(id)           ON DELETE CASCADE,
    preset_id     BIGINT      NOT NULL REFERENCES scenario_preset(id),
    wallet_id     BIGINT      NOT NULL REFERENCES wallet(id)          ON DELETE CASCADE,
    run_id        TEXT        NOT NULL,                               -- wallet.run_id와 같은 값
    total_weeks   SMALLINT    NOT NULL CHECK (total_weeks BETWEEN 4 AND 26),
    current_week  SMALLINT    NOT NULL DEFAULT 1 CHECK (current_week >= 1),
    week_end_on   DATE        NOT NULL,                               -- 커서. 게이트의 유일한 기준
    status        TEXT        NOT NULL DEFAULT 'active' CHECK (status IN ('active','ended')),
    started_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    ended_at      TIMESTAMPTZ,
    CHECK (current_week <= total_weeks),
    CHECK ((status = 'ended') = (ended_at IS NOT NULL))
);
-- 진행 중인 세션은 사용자당 하나 (FR-027, Clarifications 2026-09-15 확정)
CREATE UNIQUE INDEX ux_replay_session_active ON replay_session (user_id) WHERE status = 'active';
CREATE INDEX idx_replay_session_wallet ON replay_session (wallet_id);
```

- **부분 유니크가 FR-027을 스키마에서 보장한다.** 앱에서 세는 방식은 동시 요청에 뚫린다.
- **`week_end_on`을 저장한다.** 매번 달력에서 다시 계산하면 계산하는 곳마다 규칙이 갈린다. 게이트가
  거르는 기준이 이 값 하나여야 한다(FR-035).

### `replay_week_metric` — 주차 재무 (FR-038)

컬럼 모양은 `financial_snapshot`을 그대로 따른다. **다른 것은 키뿐이다.**

```sql
CREATE TABLE replay_week_metric (
    preset_id    BIGINT   NOT NULL REFERENCES scenario_preset(id) ON DELETE CASCADE,
    week_no      SMALLINT NOT NULL CHECK (week_no >= 1),
    company_id   BIGINT   NOT NULL REFERENCES company(id),
    as_of_on     DATE     NOT NULL,          -- 그 주차 종료일. 공시일 상한
    per          NUMERIC(12,4),
    pbr          NUMERIC(12,4),
    revenue_yoy  NUMERIC(10,6),
    op_yoy       NUMERIC(10,6),
    op_margin    NUMERIC(10,6),
    debt_ratio   NUMERIC(10,6),
    ocf_sign     SMALLINT CHECK (ocf_sign IN (-1, 1)),
    PRIMARY KEY (preset_id, week_no, company_id)
);
```

**세션이 아니라 프리셋이 키다.** 같은 문제를 여러 사람이 여러 회차 풀어도 주차별 재무는 같다.
세션을 키로 두면 회차마다 복제된다. 결손은 `NULL`이고 `0`을 넣지 않는다.

### `replay_week_view` + `orders.replay_week` — 판단 이력 (FR-047)

스펙의 `WeekDecision`은 **열람과 매매 두 가지**를 담는데 매매는 이미 `orders`에 있다. 그래서 표는
열람만 담고 매매는 주차 번호 한 컬럼으로 잇는다.

```sql
CREATE TABLE replay_week_view (
    session_id  BIGINT      NOT NULL REFERENCES replay_session(id) ON DELETE CASCADE,
    week_no     SMALLINT    NOT NULL CHECK (week_no >= 1),
    topic_id    BIGINT      NOT NULL REFERENCES topic(id) ON DELETE CASCADE,
    viewed_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (session_id, week_no, topic_id)
);

ALTER TABLE orders ADD COLUMN replay_week SMALLINT;   -- 실시간 주문은 NULL
```

- **유도하지 않고 저장하는 이유**: 체결 시각이 주차 종료일로 박히므로 역산할 수는 있다. 그러나
  타임라인·기여도·확인율 쿼리마다 세션 조인과 날짜 산술이 붙고, `Order`가 `@Immutable`이라 나중에
  채워 넣을 수도 없다. nullable 컬럼 하나가 그 반복을 없앤다.
- `3주차에 팬데믹 토픽을 열어 보고 아무것도 팔지 않았다`(FR-047)는 두 자료의 **차집합**으로 나온다.
- 컬럼 추가는 Blue-Green에서 안전하다(`db/migration/README.md`).

### 재사용하는 표의 as-of 조건

| 표 | 세션에서 거는 조건 |
| --- | --- |
| `daily_price` | `trade_date <= week_end_on`. 실시간 현재가(Redis `price:*`)를 읽지 않는다(FR-037) |
| `topic`·`topic_company`·`topic_article` | `occurred_on <= week_end_on`. **기사 본문은 어느 시대든 없다**(FR-009-A) |
| `financial_fact` | **`disclosed_on <= week_end_on`.** 회계기간 기준 금지(SC-013) |
| `fx_rate` | `as_of <= week_end_on`의 최신 1행. `FxGate.getUsdKrwRate(at)`만 통과(헌법 III) |
| `market_calendar` | 주차 경계와 거래일 판정. US1이 소급 적재한다 |
| `wallet`·`position`·`orders` | `wallet.kind='replay' AND wallet.run_id=?` |

### 1차 쪽에서 함께 좁히는 여섯 (FR-024)

스펙 FR-024가 표로 적어 둔 그대로다. `orders.wallet_id`가 이미 있으므로 조건을 더하면 되고,
**플레이 주문이 0건인 지금은 결과가 달라지지 않는다.** US3보다 앞에 둔다.

---

## 계약

**계약 파일을 새로 만들지 않는다.** 002·005가 그렇게 했듯 `specs/001-foundation/contracts/openapi.yaml`
하나만 고친다. `contract/OpenApiDiffTest`가 계약에 없는 경로의 구현을 머지 차단으로 막으므로 **계약이
코드보다 먼저다.**

### 기존 뉴스 경로 넷에 더하는 것

공유 파라미터 `AsOfDate` 하나를 만들어 `/api/news/globe`·`/topics`·`/overlaps`·`/headlines`가
`$ref`로 받는다. `ChartRange`가 이미 같은 방식이다. **생략하면 지금과 똑같이 동작한다**(FR-009).

응답에는 `news_day_status`에서 온 **백필 여부와 토픽 건수**가 실린다. 미생성 날짜를 `404`로 답하지
않는다 — 화면이 "직전에 보던 날짜를 지우지 않는다"를 지켜야 하기 때문이다(FR-013).

### 새로 내는 경로

`# ── replay (009) ──` 배너와 `replay` 태그를 연다. 전부 `cookieAuth`이고 닉네임 확정이 필요하다.

| 경로 | FR |
| --- | --- |
| `GET /api/news/coverage` | FR-008·010·014 — 달력이 이것만 읽는다. 비로그인 열람 |
| `GET /api/replay/presets` | FR-019·020·021 — 검수 통과 + 구간 전체가 백필된 것만 |
| `GET /api/replay/sessions/current` | FR-027·029 — 없으면 `204` |
| `POST /api/replay/sessions` | FR-023·027 — 진행 중이면 `409`와 기존 세션 |
| `POST /api/replay/sessions/{id}/advance` | FR-028·042 — 몸통에 현재 주차. 불일치는 `409` |
| `POST /api/replay/sessions/{id}/finish` | FR-025·032 — `skip`이면 채점으로, `quit`이면 일반 화면 |
| `GET /api/replay/sessions/{id}/week` | FR-031·033·040 — 네 가지 + as-of 배지 값 |
| `GET /api/replay/sessions/{id}/order-panel` | FR-030·039 — 주차 종가·주차 환율 |
| `POST /api/replay/sessions/{id}/orders/preview` | FR-030·034 |
| `POST /api/replay/sessions/{id}/orders` | FR-030 — 거래일 없는 주차면 `409` |
| `POST /api/replay/sessions/{id}/views` | FR-047 — 그 주차에 연 토픽 |
| `GET /api/replay/runs/{runId}/scorecard` | FR-043~049-A — 해설 포함 |
| `GET /api/replay/runs` | FR-023·025 — 지난 회차. **본인 것만** |

**결과의 키가 `runId`인 이유**: 지갑이 `run_id`로 구분되고 같은 문제를 다시 풀면 다른 회차다. 회차가
결과의 자연스러운 단위다.

**세션 주문 경로를 기존 `POST /api/orders`와 나누는 이유**: 그 경로는 실시간 현재가·현재 환율·서버
시각을 읽고 `live` 지갑을 잠근다. 인자 하나로 갈리는 분기를 넣으면 **커서 없는 체결이 조용히
가능해진다.** 경로를 나누면 계약이 그것을 막는다(FR-036).

### 계약에 쓰지 않는 것

| 안 쓰는 것 | 왜 |
| --- | --- |
| 되돌리는 경로 | FR-029·042. **API에도 0개**여야 한다(SC-012). 만들지 않는 것이 계약이다 |
| 자유 구간으로 세션을 시작하는 인자 | FR-020. 프리셋 식별자만 받는다 |
| 국내 종목 주문 | FR-022. `market='KR'`이면 `400` |
| 세션의 현재가 조회 | FR-037·SC-011. 세션에 실시간 현재가 개념이 없다 |
| 주차 화면 응답의 해설 | FR-049-A. 플레이 도중에 보이면 답을 알려 주는 셈이다 |
| 랭킹·등수 필드 | FR-048 |
| 남의 회차 조회 | 헌법 VII |

---

## Project Structure

```text
backend/src/main/java/com/penguinmilk/backend/
├── replay/                      # ★ 신규 — 세션 전용. 이 패키지 밖을 읽지 않는다 (S1)
│   ├── package-info.java        #   무엇을 하지 않는가 (order·ranking·scoring 관례)
│   ├── AsOfCursor.java          #   커서 값. 모든 조회 메서드의 첫 인자
│   ├── ReplaySession.java       #   엔티티 + 낙관적 전진 (S2)
│   ├── ScenarioPreset.java      #   프리셋 · 검수 게이트 · 해설
│   ├── ReplayQueryRepository.java   # 주차 롤업 조회 — 전부 커서 기준
│   ├── ReplayValuationService.java  # 주차 종가 평가 (FR-037)
│   ├── ReplayOrderService.java  #   체결 코어에 주차 값을 넘긴다
│   ├── ReplayScoringService.java#   구간 단위 채점 진입점 (S6)
│   ├── calc/                    #   초과수익률 · 환율 효과 · 벤치마크 — 순수 함수 (신규)
│   └── dto/
├── order/OrderPlacement.java    # ✂ 체결 코어를 인자로 분리 (실시간·세션 공용)
├── scoring/ScoringEngine.java   # ✂ 미채점 스캔에 지갑 조건
├── wallet/OrderRepository.java  # ✂ 집계 여섯에 지갑 조건
├── fx/FxRateRepository.java     # ✚ as-of 조회 메서드 하나
├── fx/RedisFxGate.java          # ✚ at 인자 구현
└── topic/NewsDateResolver.java  # ✚ 날짜 인자 — 소비처 넷

backend/src/main/resources/db/migration/Vn__과거_모의투자_표를_세운다.sql
specs/001-foundation/schema.sql                    # 같은 내용을 함께 (SchemaSyncIT)
specs/001-foundation/contracts/openapi.yaml        # replay (009) 배너 + AsOfDate

backend/src/test/java/com/penguinmilk/backend/
├── arch/ReplaySourceScanTest.java   # ★ SC-011
├── arch/ConstitutionArchTest.java   # ✂ 환산 허용 패키지에 replay
├── replay/ReplayAsOfLeakIT.java     # ★ SC-001
├── replay/ReplayIsolationIT.java    # ★ SC-003
└── contract/ReplayContractTest.java # ★

frontend/src/
├── app/replay/                  # ★ 시나리오 선택 · 주차 화면 · 결과
├── components/replay/           # ★ 이 화면 전용. 두 번째 소비처가 생기면 shell로
├── components/news/DatePicker*  # ★ 날짜 선택기
├── lib/replay.ts                # ★ 훅
├── lib/news.ts                  # ✚ URL·키 공용 함수 (S7)
├── lib/queryKeys.ts             # ✚ 뉴스 키에 날짜 축
└── components/shell/AccountMenu.tsx  # ✚ 진입점 (S8)

ai/
└── backfill/week_metrics.py     # ★ 주차 재무 적재 (S4, compute_snapshot 재사용)
```

**구조 결정.** 1차가 만든 패키지 경계를 그대로 두고 **옆에 하나를 더한다.** 기존 패키지가 전부 스펙
하나에 1:1로 대응하는 관례를 따른 것이고, 더 중요하게는 **세션의 읽기를 한 울타리 안에 모아야 소스
스캔으로 금지 목록을 강제할 수 있기 때문이다**(S1). 기존 패키지에 대한 변경은 위 여섯 곳뿐이고 전부
"넓히기"다 — 인자를 더하거나 조건을 좁히는 것이라 1차 동작이 달라지지 않는다(FR-050).

프론트는 `frontend/AGENTS.md §10`을 따른다. 과거 모드 전용 컴포넌트는 `components/replay/`에 두고
`ui/`·`shell/`로 올리지 않는다. 두 번째 소비처가 생기는 순간이 올릴 때다.

---

## 구현 순서와 그 이유

1. **1차 보호 여섯**(FR-024) — 플레이 주문이 0건일 때만 공짜다. US3보다 앞이다.
2. **계약** — `OpenApiDiffTest`가 계약 없는 구현을 막는다.
3. **US2 과거 뉴스 열람** — 채점이 없는 순수 조회라 as-of 게이트를 기다리지 않는다(FR-015).
   **첫 사용자 가치이고, US1이 채운 범위를 화면으로 검증하는 수단이기도 하다.**
4. **US3 진입과 지갑 격리** — 격리를 먼저 증명해 둔다.
5. **US4 주 단위 진행과 게이트** — 2차 최대 리스크가 여기 모여 있다.
6. **US5 채점과 해설** — 앞의 넷이 없으면 채점할 대상이 없다.

**US2는 US1의 완료를 기다리지 않는다.** 이미 채운 창 하나만 있어도 화면이 돈다.

## 위험과 대응

| 위험 | 대응 |
| --- | --- |
| **커서 이후 데이터 누출** — 버그가 아니라 서비스가 가르치는 내용이 틀리는 문제 | 세션 전용 경로 + 소스 스캔 + 구간 전수 누출 테스트(S1·SC-001) |
| **MR 파이프라인이 없어 빨간불이 머지를 막지 못한다** | 008 T031 선행. 그 전에도 테스트는 쓰고 로컬에서 돌린다(FR-041) |
| **`financial_fact`가 비어 주차 재무가 빈다** | 007 T081 선행. 그 전에는 재무 칸이 비어 보인다(S4) |
| **주차 전진 1초를 못 지킨다**(SC-016) | 롤업 넷 중 셋은 인덱스 있는 범위 조회, 재무만 미리 적재(S3). 못 지키면 토픽 조회부터 미리 만든다 |
| **1차 회귀** | 변경 여섯 곳이 전부 "넓히기"이고, 리플레이 주문 0건에서 기존 테스트가 그대로 초록이어야 한다(FR-050·SC-014) |

## Complexity Tracking

> Constitution Check 위반 없음 — 표를 채우지 않는다.
