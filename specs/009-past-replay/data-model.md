# Data Model: 과거 뉴스 열람과 과거 모의투자 (009-past-replay)

**Date**: 2026-09-14 | **Spec**: [spec.md](spec.md) Key Entities | **Research**: [research.md](research.md)

스펙이 "2차가 새로 만드는 표는 리플레이 세션·프리셋·롤업·판단 이력·벤치마크뿐"이라고 적었다.
연구 결과 **표 다섯 개 중 넷을 만들고, 벤치마크는 표가 아니라 제약 확장으로 들어가며,
스펙에 없던 표 하나(`backfill_coverage`)가 늘었다.** 그 차이의 근거는 각 절에 있다.

스키마 변경은 두 파일을 함께 고친다 — `specs/001-foundation/schema.sql`(진실)과
`backend/src/main/resources/db/migration/V3__*.sql`. `SchemaSyncIT`가 pg_dump로 둘을 대조한다.
**`V1`은 동결이므로 편집하지 않는다.**

## 1. 마이그레이션 한 장에 들어가는 것 — `V3`

| 변경 | 대상 | FR |
| --- | --- | --- |
| `CHECK` 확장 | `macro_daily.variable`에 `'sp500'` 추가 | FR-004 |
| 새 표 | `backfill_coverage` | FR-008 |
| 새 표 | `scenario_preset` | FR-020·FR-021 |
| 새 표 | `replay_session` | FR-023·FR-027·FR-029·FR-042 |
| 새 표 | `replay_week_metric` | FR-038 |
| 새 표 | `replay_week_view` | FR-047 |
| 컬럼 추가 | `orders.replay_week SMALLINT NULL` | FR-047 |
| 인덱스 | `fx_rate`는 `as_of`가 PK라 추가 없음 | FR-039 |

**Blue-Green 안전성**(`db/migration/README.md:47-64`): `CHECK` 넓히기·새 표·nullable 컬럼 추가는
전부 구 버전이 함께 떠 있어도 안전하다. 배포를 쪼갤 필요가 없다.

**`wallet`은 건드리지 않는다.** `kind('live'|'replay')`와 `run_id`가 `V1__baseline.sql:36-37`에
이미 있고 `UNIQUE NULLS NOT DISTINCT (user_id, kind, run_id)`(`:40`)라 회차마다 지갑이 생긴다.
스펙 FR-024의 "스키마 마이그레이션은 없다"가 맞다.

## 2. `backfill_coverage` — 열람 가능 구간 (FR-008)

스펙 Key Entities의 `BackfilledRange`에 해당한다. **범위가 아니라 날짜당 한 행**인 이유는 R6에 있다
— 백필은 구멍이 뚫린 채 끝나고, 범위 표는 구멍을 표현하려면 행이 쪼개진다.

```sql
CREATE TABLE backfill_coverage (
    dataset     TEXT NOT NULL CHECK (dataset IN ('topic', 'daily_price', 'fx', 'calendar', 'benchmark')),
    scope       TEXT NOT NULL,          -- topic은 국가코드, daily_price는 시장(KR|US), 나머지는 '-'
    covered_on  DATE NOT NULL,
    filled_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (dataset, scope, covered_on)
);
```

- 쓰는 쪽: `ai/backfill/run.py`가 파티션을 끝낼 때(`_SUCCESS`를 남기는 지점과 같은 트랜잭션 뒤)
  `dataset='topic'`으로 한 행. `ai/collector/batch_daily.py`가 소급 일봉·환율·달력·지수를 채울 때
  각각 한 행. 전부 `ON CONFLICT DO NOTHING`.
- 읽는 쪽: 날짜 선택기(FR-010·FR-014)와 시나리오 목록(FR-020) **둘뿐이다.** 두 화면이 각자 판단하면
  서로 다른 답을 말한다는 것이 FR-008의 요구다.
- **`scope`에 `CHECK`를 걸지 않는다** — 국가코드와 시장코드가 한 컬럼에 들어가고, 값 집합이 데이터셋에
  따라 다르다. 제약을 걸려면 `dataset`별 분기가 필요한데 그만한 값어치가 없다.
- 규모: 10개월 × 5개국이면 약 1,500행. 10년이어도 18,250행이다.

## 3. `scenario_preset` — 시나리오 프리셋 (FR-020·FR-021)

```sql
CREATE TABLE scenario_preset (
    id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    title        TEXT     NOT NULL CHECK (title <> ''),
    start_on     DATE     NOT NULL,
    end_on       DATE     NOT NULL,
    weeks        SMALLINT NOT NULL CHECK (weeks BETWEEN 4 AND 26),   -- FR-021
    reviewed     BOOLEAN  NOT NULL DEFAULT FALSE,                    -- 사람 검수 (FR-020)
    reviewed_on  DATE,
    note         TEXT,
    CHECK (end_on > start_on),
    CHECK (reviewed = (reviewed_on IS NOT NULL))
);
```

- **목록 게이트는 쿼리에 있다**: `reviewed`가 참이고 `[start_on, end_on]`의 모든 날짜가
  `backfill_coverage`에 있는 것만 내보낸다. FR-020이 "품질이 낮을 수 있다고 써 붙이고 내보내는 기능은
  만들지 않는다"고 못 박았으므로, 걸러내는 자리가 화면이 아니라 목록 쿼리여야 한다.
- `weeks`는 `start_on`·`end_on`에서 유도할 수 있지만 저장한다 — 주차 경계가 거래일 달력을 따르므로
  날짜 차이로 계산한 값과 다를 수 있고, 확정 시점의 값이 세션의 진실이다.
- 검수 상태를 `TEXT`가 아니라 `BOOLEAN`으로 둔다. 스펙에 중간 상태가 없다.

## 4. `replay_session` — 세션과 주차 커서 (FR-023·FR-027·FR-029·FR-042)

스펙 Key Entities의 `ReplaySession`과 `WeekCursor`를 **한 표에 둔다.** 커서가 세션마다 정확히 하나이고
세션과 수명이 같아 나눌 이유가 없다.

```sql
CREATE TABLE replay_session (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id       BIGINT      NOT NULL REFERENCES users(id)           ON DELETE CASCADE,
    preset_id     BIGINT      NOT NULL REFERENCES scenario_preset(id),
    wallet_id     BIGINT      NOT NULL REFERENCES wallet(id)          ON DELETE CASCADE,
    run_id        TEXT        NOT NULL,                               -- wallet.run_id와 같은 값
    total_weeks   SMALLINT    NOT NULL CHECK (total_weeks BETWEEN 4 AND 26),
    current_week  SMALLINT    NOT NULL DEFAULT 1 CHECK (current_week >= 1),
    week_end_on   DATE        NOT NULL,                               -- 커서. as-of 게이트의 유일한 기준
    status        TEXT        NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'ended')),
    started_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    ended_at      TIMESTAMPTZ,
    CHECK (current_week <= total_weeks),
    CHECK ((status = 'ended') = (ended_at IS NOT NULL))
);
-- 진행 중인 세션은 사용자당 하나 (FR-027)
CREATE UNIQUE INDEX ux_replay_session_active ON replay_session (user_id) WHERE status = 'active';
CREATE INDEX idx_replay_session_wallet ON replay_session (wallet_id);
```

- **전진은 한 문장**(R8·FR-042):
  `UPDATE replay_session SET current_week = current_week + 1, week_end_on = ? WHERE id = ? AND current_week = ? AND status = 'active'`
  — 영향 행이 0이면 거절한다. 뒤로 가기·건너뛰기·중복 전진이 같은 조건 하나로 막힌다.
- **`week_end_on`을 저장한다.** 매번 거래일 달력에서 다시 계산하면 계산하는 곳마다 규칙이 갈린다.
  as-of 게이트가 거르는 기준이 이 값 하나여야 한다(FR-035).
- `ux_replay_session_active` 부분 유니크가 FR-027을 스키마에서 보장한다. 앱에서 세는 방식은 동시 요청에
  뚫린다.
- `run_id`는 `wallet.run_id`와 같은 값을 중복해 둔다. 지갑을 조인하지 않고 회차를 말할 수 있어야 하고,
  `wallet`의 유니크 제약이 이미 그 짝을 보장한다.

## 5. `replay_week_metric` — 주차 재무 (FR-038)

컬럼 모양은 `financial_snapshot`(`V1__baseline.sql:236-246`)을 그대로 따른다. **다른 것은 키뿐이다** —
스냅샷은 `company_id`가 PK라 종목당 한 행이고, 이 표는 프리셋·주차·종목이 키다.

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

- **세션이 아니라 프리셋이 키다.** 같은 프리셋을 여러 사람이 여러 회차 플레이해도 주차별 재무는 같다.
  세션을 키로 두면 회차마다 6만 행이 복제된다.
- 채우는 쪽: 프리셋을 `reviewed=true`로 확정할 때 배치가 한 번. 산식은 Python의
  `compute_snapshot(..., as_of=as_of_on)`(`ai/collector/financial.py:161`)을 그대로 부른다 — R9.
- 업종 평균은 **저장하지 않는다.** Java의 순수 함수 `company/calc/IndustryMetricAverage`가 이 표에서
  같은 업종·시장 행을 읽어 그때 계산한다. 1차와 같은 산식이 돌아야 하고(FR-038), 1차가 뷰가 아니라
  Java에서 계산하기 때문이다(R9 스펙 정정).
- 결손은 `NULL`이다. `0`을 넣지 않는다(007 FR-021과 같은 규약).

## 6. `replay_week_view` + `orders.replay_week` — 판단 이력 (FR-047)

스펙 Key Entities의 `WeekDecision`은 **열람과 매매 두 가지**를 담는데, 매매는 이미 `orders`에 있다.
그래서 표는 열람만 담고 매매는 `orders`에 주차 번호 한 컬럼을 더해 잇는다.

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

- **`orders.replay_week`를 유도하지 않고 저장하는 이유**: 리플레이 체결 시각이 그 주차 종료일로 박히므로
  (R10) 주차를 날짜에서 역산할 수는 있다. 그러나 타임라인·기여도·확인율 쿼리마다 세션 조인과 날짜
  산술이 붙고, `Order`가 `@Immutable`(`wallet/Order.java:21`)이라 나중에 채워 넣을 수도 없다.
  nullable 컬럼 하나가 그 반복을 없앤다.
- `3주차에 팬데믹 토픽을 열어 보고 아무것도 팔지 않았다`(FR-047·SC-007)는 두 자료의 **차집합**으로
  나온다 — 그 주차의 `replay_week_view` 행은 있고 `orders` 행은 없다.
- 열람 기록은 세션마다 남는다. 같은 프리셋을 다시 플레이하면 다른 세션이므로 이전 회차 기록이 남는다
  (FR-023).

## 7. 주차 롤업은 표가 아니다 (FR-033)

스펙 Key Entities의 `WeekRollup`은 **저장하지 않는다.** 네 가지가 전부 이미 있는 자료의 조회이기 때문이다.

| 주차 화면의 네 가지 | 원천 | as-of 조건 |
| --- | --- | --- |
| 그 주의 주가 변화 | `daily_price` | `trade_date <= week_end_on` |
| 그 주에 발생한 토픽 | `topic`·`topic_company` | `occurred_on <= week_end_on` |
| 그 시점 최신 공시 재무 | `replay_week_metric` | 키가 이미 주차다 |
| 내 포트폴리오 변화 | `position`·`orders`(세션 지갑) | 평가는 주차 종가 |

저장하면 프리셋 × 주차 × 사용자만큼 늘고, 원천이 바뀌면 어느 쪽이 진실인지 판정할 자리가 없다.
헌법 V의 "하지 않는 것"에 해당한다.

## 8. 벤치마크는 표가 아니라 제약 확장이다 (FR-004·FR-044)

스펙 Key Entities는 `BenchmarkBar`를 새 엔티티로 적었으나, **`macro_daily`가 이미 같은 모양**이다 —
`(variable, obs_date)` PK에 값 하나. 그래서 표를 만들지 않고 제약만 넓힌다(R4).

```sql
ALTER TABLE macro_daily DROP CONSTRAINT macro_daily_variable_check;
ALTER TABLE macro_daily ADD  CONSTRAINT macro_daily_variable_check
    CHECK (variable IN ('rate', 'oil', 'fx', 'gold', 'sp500'));
```

- `value`에 종가, `change_pct`에 전일 대비. 벤치마크 수익률은 구간 양끝 `value`의 비율이라
  `change_pct`를 누적하지 않는다.
- **코드 쪽 거울 네 곳을 함께 고친다**(R4). 마이그레이션만 고치면 수집기가 `sp500`을 거부한다.
- 구간에 구멍이 있으면 채점에서 벤치마크 열을 숨긴다(FR-044). **보간하지 않는다** — `macro_daily`에
  없는 날은 없는 채로 두고, `backfill_coverage`의 `dataset='benchmark'`가 그 구멍을 말한다.

## 9. 재사용하는 것과 그 as-of 조건

새 표가 아니라 **읽는 조건이 바뀌는 것들**이다. 세션의 모든 조회가 이 조건을 통과한다(FR-035).

| 표 | 세션에서 거는 조건 | 비고 |
| --- | --- | --- |
| `daily_price` | `trade_date <= week_end_on` | 평가는 그 주차 종가. 실시간 현재가(Redis `price:*`)를 읽지 않는다(FR-037) |
| `topic`·`topic_company`·`topic_article` | `occurred_on <= week_end_on` | `topic_company.occurred_on`이 비정규화돼 있어 조인 없이 걸린다 |
| `financial_fact` | **`disclosed_on <= week_end_on`** | 회계기간(`fiscal_period`) 기준 금지(FR-035·SC-013). `idx_fact_disclosed`가 이미 있다 |
| `fx_rate` | `as_of <= week_end_on 23:59 KST`의 최신 1행 | `FxGate.getUsdKrwRate(at)`만 통과(헌법 III). 백필이 이 표에 함께 적재한다(R3) |
| `market_calendar` | 주차 경계와 거래일 판정 | 소급 생성이 선행이다(R2) |
| `wallet`·`position`·`orders` | `wallet.kind='replay' AND wallet.run_id=?` | 실시간 지갑과 섞이지 않는다(FR-024) |

**1차 쪽에서 함께 좁혀야 하는 조회 둘**(R10 — 스펙에 없다):

- `scoring/ScoringEngine.java:133`의 미채점 스캔에 `wallet.kind='live'`를 넣는다. 넣지 않으면 10분마다
  도는 T+1 폴링이 리플레이 주문을 오늘 종가로 채점한다.
- `wallet/OrderRepository.java`의 집계 여섯 개(`:18·31·39·52·68·103`)가 `user_id` 기준이라 확인율·기여도·
  컷인·내 주문 목록에 리플레이 주문이 섞인다. `orders.wallet_id`로 `kind='live'`를 건다.

둘 다 지금은 리플레이 주문이 0건이라 **결과가 달라지지 않는다.** FR-050의 "1차 화면의 동작을 바꾸지
않는다"를 지키면서 먼저 넣을 수 있다.

## 10. 시드 데이터는 건드리지 않는다

`seed/R__*.sql`은 **편집하지 않는다.** 여섯 파일 모두 `TRUNCATE`로 시작하고 `R__`은 내용이 바뀌면
체크섬이 달라져 다시 돈다. 2026-09-08에 그렇게 운영 DB의 `topic` 1,291건이 목 30여 건으로 바뀌었다
(`S15P21E103-172`).

리플레이 검증용 목 데이터가 필요하면 **새 파일 `seed/R__007_replay.sql`을 만든다.** 기존 파일에 줄을
더하지 않는다.

**로컬 seed 프로파일의 함정**(R2): `seed/R__002_calendar_fx.sql`이 `market_calendar`를 `TRUNCATE`하고
2026년 한 해만 다시 넣는다. seed 프로파일로 기동하면 **소급 적재한 과거 달력이 통째로 날아간다.**
quickstart의 과거 구간 검증은 seed 프로파일 밖에서 돈다.
