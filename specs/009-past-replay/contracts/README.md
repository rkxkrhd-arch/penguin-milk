# Contracts: 과거 뉴스 열람과 과거 모의투자 (009-past-replay)

**Phase 1** · 2026-09-14 · [plan.md](../plan.md)

## 0. 009도 계약 파일을 만들지 않는다

009가 쓰는 엔드포인트는 **001이 확정한다** —
[`../../001-foundation/contracts/openapi.yaml`](../../001-foundation/contracts/openapi.yaml).
002·005가 자기 `contracts/`에 계약을 복제하지 않기로 한 이유가 그대로 적용된다: 복제하면 진실이 둘이
된다(헌법 I). 003이 별도 `orders.openapi.yaml`을 만들었다가 묘비로 되돌린 선례도 있다.

`frontend/package.json:10`의 `gen:api`와 `contract/OpenApiDiffTest.java:68`이 **그 파일 하나만** 읽는다.
계약에 없는 경로를 구현하면 `OpenApiDiffTest`가 머지를 막는다.

이 문서는 **① 기존 경로에 더하는 인자**, **② 009가 새로 내는 경로**, **③ 계약에 쓰지 않는 것**만 적는다.
as-of 게이트 자체의 규약은 [`asof-gate.md`](asof-gate.md)에 있다.

---

## 1. 기존 경로에 더하는 것 — `date` 인자 (US2)

`news (005)` 절의 네 경로에 **선택 인자 하나**를 더한다. 새 스키마를 만들지 않는다.

| 경로 | 더하는 것 | `x-fr` |
| --- | --- | --- |
| `GET /api/news/globe` | `?date=YYYY-MM-DD` | 009 FR-009, FR-011 |
| `GET /api/news/topics` | `?date=` (`country`와 함께) | 009 FR-009, FR-011 |
| `GET /api/news/overlaps` | `?date=` | 009 FR-011 |
| `GET /api/news/headlines` | `?date=` (`limit`과 함께) | 009 FR-011 |

- **공유 파라미터로 낸다**: `components.parameters.AsOfDate` 하나를 만들어 네 경로가 `$ref`한다.
  `ChartRange`(`openapi.yaml:850`)가 이미 같은 방식이다. 네 곳에 따로 쓰면 설명과 형식이 갈린다.
- **생략하면 지금과 똑같이 동작한다.** 백엔드가 `NewsDateResolver.resolve()`로 결정하던 값
  (`max(occurred_on)`)을 그대로 쓴다. `LocalDate.now()`가 아니다 — 적재가 어제까지면 어제가 나온다.
  FR-009의 "아무것도 조작하지 않으면 1차와 동일하게 동작한다"가 이것으로 성립한다.
- **응답은 바뀌지 않는다.** 세 응답 모두 이미 `date` 필드를 싣고 있고(`openapi.yaml`의 `GlobeView` ·
  `CountryTopicsView` · 겹침), 화면이 그 값을 표시한다.
- **미생성 날짜는 `404`가 아니라 `200`에 구분 가능한 몸통으로 답한다.** FR-013이 `이 시기는 아직
  준비되지 않았습니다`와 `그 날 뉴스가 없었습니다`를 다른 말로 요구하므로, 응답이 둘을 구분해야 한다.
  `GlobeView`에 `covered: boolean`을 더한다 — `covered=false`면 미생성, `covered=true`인데 목록이 비면
  그 날 토픽이 0건이다. 404로 답하면 화면이 "직전에 보던 날짜를 지우지 않는다"(FR-013)를 지키기 어렵다.
- `GET /api/topics/{topicId}`에는 **더하지 않는다.** `topicId` 조회라 날짜가 필요 없고,
  `NewsDateResolver`의 소비처도 아니다.

### 종목 상세는 계약을 고치지 않는다 (FR-016)

`GET /api/companies/{companyId}/topics`는 이미 `range`(`1M/3M/6M/1Y`)를 받고 리포지토리가 절대 날짜
`from/to`로 조회한다(`company/CompanyTopicRepository.java:85`). 백필로 데이터 범위가 넓어지면 **기능
변경 없이 더 많은 토픽이 보인다.** 스펙 FR-016이 맞다.

---

## 2. 009가 새로 내는 경로

`openapi.yaml`에 `# ── replay (009) ──` 배너를 열고 아래를 쓴다. 태그는 `replay` 하나를 추가한다.

### 열람 가능 구간 (US2)

| 경로 | 인증 | `x-fr` | 하는 일 |
| --- | --- | --- | --- |
| `GET /api/news/coverage` | `security: []` | 009 FR-008, FR-010, FR-014 | 열람 가능한 날짜 범위와 그 안의 구멍. 달력이 이것만 읽는다 |

`news (005)` 절이 아니라 `replay (009)` 절에 둔다 — 소유자가 009다. 비로그인 열람이라 `security: []`다
(뉴스 페이지가 비로그인으로 열린다).

### 세션 (US3·US4)

전부 로그인과 닉네임 확정이 필요하다(`cookieAuth`, 지갑을 만들기 때문이다).

| 경로 | `x-fr` | 하는 일 |
| --- | --- | --- |
| `GET /api/replay/presets` | 009 FR-019, FR-020, FR-021 | 검수를 통과하고 구간 전체가 백필된 프리셋만. 타임라인 히트맵 자료를 함께 싣는다 |
| `GET /api/replay/sessions/current` | 009 FR-027, FR-029 | 진행 중인 세션. 없으면 `204`. 다시 들어왔을 때 그 주차에서 잇는다 |
| `POST /api/replay/sessions` | 009 FR-023, FR-027 | 시작. 이미 진행 중이면 `409`와 기존 세션 — 묻기 전에 시작하지 않는다 |
| `POST /api/replay/sessions/{id}/advance` | 009 FR-028, FR-042 | 한 주 전진. 몸통에 현재 주차를 실어 보내고 **서버가 일치를 확인한다.** 불일치·되돌리기·건너뛰기는 `409` |
| `POST /api/replay/sessions/{id}/finish` | 009 FR-025, FR-032 | 종료. `reason`이 `skip`이면 즉시 채점으로, `quit`이면 일반 화면으로 |
| `GET /api/replay/sessions/{id}/week` | 009 FR-031, FR-033, FR-040 | 주차 화면 네 가지 + as-of 배지 값 |
| `GET /api/replay/sessions/{id}/order-panel` | 009 FR-030, FR-039 | 주차 종가와 주차 환율로 채운 주문 패널 |
| `POST /api/replay/sessions/{id}/orders/preview` | 009 FR-030, FR-034 | 체결 예상. 1차 `preview`와 같은 응답 모양 |
| `POST /api/replay/sessions/{id}/orders` | 009 FR-030, FR-034 | 체결. 거래일이 없는 주차면 `409` |
| `POST /api/replay/sessions/{id}/views` | 009 FR-047 | 그 주차에 연 토픽을 기록. 판단 이력의 원천 |

### 결과 (US5)

| 경로 | `x-fr` | 하는 일 |
| --- | --- | --- |
| `GET /api/replay/runs/{runId}/scorecard` | 009 FR-043~FR-047 | 초과수익률·최대 낙폭·종목별 기여도·환율 효과·확인율·주차별 판단 이력·벤치마크 |
| `GET /api/replay/runs` | 009 FR-023, FR-025 | 지난 회차 목록. 세션이 끝나도 기록은 조회한다 |

**채점 결과의 키가 `sessionId`가 아니라 `runId`인 이유**: 지갑이 `run_id`로 구분되고(`wallet` 유니크
제약), 같은 프리셋을 다시 플레이하면 다른 회차다(FR-023). 회차가 결과의 자연스러운 단위다.

### 세션 경로를 기존 주문 경로와 나누는 이유

`POST /api/orders`에 `sessionId`를 선택 인자로 더하지 않는다. 그 경로는 실시간 현재가·현재 환율·서버
시각을 읽고(`order/OrderPlacement.java:78·81·85`) `kind='live'` 지갑을 잠근다(`:71`). 인자 하나로 갈리는
분기를 넣으면 **커서 없는 체결이 조용히 가능해진다.** 경로를 나누면 계약이 그것을 막는다(FR-036).
돈 계산 자체는 한 곳에서 돈다 — 체결 코어를 인자로 분리한다([research.md R10](../research.md)).

---

## 3. 계약에 쓰지 않는 것

| 안 쓰는 것 | 왜 |
| --- | --- |
| `POST .../sessions/{id}/rewind` 류 | FR-029·FR-042. **되돌리는 경로는 API에도 0개**여야 한다(SC-012). 만들지 않는 것이 계약이다 |
| 자유 구간으로 세션을 시작하는 인자 | FR-020. 프리셋 식별자만 받는다. `startOn`·`endOn`을 받으면 검수를 통과하지 않은 구간이 들어온다 |
| 국내 종목 주문 | FR-022. 거래 시장은 미국만이다. `company.market='KR'`이면 `400` |
| 세션의 현재가 조회(`/api/quote/*` 대응) | FR-037·SC-011. 세션에 실시간 현재가 개념이 없다. 평가는 주차 종가뿐이다 |
| 랭킹 반영 관련 필드 | FR-048. 채점 응답에 순위·등수가 없다 |
| 백필 실행·중단 API | 백필은 운영 명령이다(`python -m backfill.run`). 서빙 경로에 두지 않는다 |

---

## 4. 검증

- **`ReplayContractTest`** — 009 소유 경로에 대해 springdoc `/v3/api-docs`와 `openapi.yaml`을 대조한다.
  005 `NewsContractTest`·002 `CompanyContractTest`와 같은 방식이고 파일만 따로 둔다. 비교 규칙은 기존
  `ContractDocs`를 그대로 쓴다.
- **`date` 인자를 더한 네 경로**는 `NewsContractTest`가 이미 보고 있다 — 파라미터가 계약과 어긋나면 거기서
  걸린다.
- **`pnpm gen:api` 순서**: `openapi.yaml`을 먼저 고치고 생성한다. `frontend/src/api/schema.d.ts`는
  생성물이라 직접 고치지 않는다(`frontend/AGENTS.md:203`, eslint가 직접 import도 막는다).
- **누출 0건**(SC-001)은 계약이 아니라 통합 테스트가 본다 — [`asof-gate.md`](asof-gate.md) §4.
