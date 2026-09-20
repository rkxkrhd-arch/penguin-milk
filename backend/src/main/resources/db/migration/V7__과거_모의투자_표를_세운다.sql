-- 과거 모의 투자(009 US3~US5)의 표 넷과 컬럼 하나 — plan-serving.md §데이터 모델 그대로.
--
-- 1차가 `wallet`에 `kind`·`run_id`를 두어 둔 덕에 **지갑·포지션·주문 표는 그대로 쓴다**(FR-024).
-- 여기서 새로 세우는 것은 문제(프리셋)·회차(세션+커서)·주차 재무·열람 기록 넷이고, 주문에는
-- 어느 주차의 매매인지 적는 컬럼 하나를 더한다.
--
-- Blue-Green 전환 중에도 안전하다(README.md "두 버전이 동시에 뜨는 동안"). 표를 새로 만들고
-- nullable 컬럼을 더하기만 하므로 구 버전은 이 표와 컬럼을 모르는 채로 그대로 돈다.

-- 문제 하나 (FR-020·FR-021·FR-049-A). 확정 창 안에서만 만들고 사람이 검수해 확정한다.
CREATE TABLE scenario_preset (
    id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    title        TEXT     NOT NULL CHECK (title <> ''),
    blurb        TEXT     NOT NULL CHECK (blurb <> ''),                -- 고르기 전에 보이는 한 줄 (FR-019). 정답을 적지 않는다
    start_on     DATE     NOT NULL,
    end_on       DATE     NOT NULL,
    weeks        SMALLINT NOT NULL CHECK (weeks BETWEEN 4 AND 26),   -- FR-021
    commentary   TEXT,                                               -- 해설 (FR-049-A). 채점 화면에서만 보인다
    reviewed     BOOLEAN  NOT NULL DEFAULT FALSE,
    reviewed_on  DATE,
    CHECK (end_on > start_on),
    CHECK (reviewed = (reviewed_on IS NOT NULL)),
    CHECK (NOT reviewed OR commentary IS NOT NULL)                   -- 검수 확정 = 해설이 있다
);

-- 회차와 커서 (FR-023·FR-027·FR-029·FR-042). 커서가 세션마다 정확히 하나라 한 표에 둔다.
CREATE TABLE replay_session (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id       BIGINT      NOT NULL REFERENCES users(id)           ON DELETE CASCADE,
    preset_id     BIGINT      NOT NULL REFERENCES scenario_preset(id),
    wallet_id     BIGINT      NOT NULL REFERENCES wallet(id)          ON DELETE CASCADE,
    run_id        TEXT        NOT NULL,                               -- wallet.run_id와 같은 값
    total_weeks   SMALLINT    NOT NULL CHECK (total_weeks BETWEEN 4 AND 26),
    current_week  SMALLINT    NOT NULL DEFAULT 1 CHECK (current_week >= 1),
    week_end_on   DATE        NOT NULL,                               -- 커서. as-of 게이트의 유일한 기준 (FR-035)
    status        TEXT        NOT NULL DEFAULT 'active' CHECK (status IN ('active','ended')),
    started_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    ended_at      TIMESTAMPTZ,
    CHECK (current_week <= total_weeks),
    CHECK ((status = 'ended') = (ended_at IS NOT NULL))
);
-- 진행 중인 세션은 사용자당 하나 (FR-027). 앱에서 세는 방식은 동시 요청에 뚫린다 — 부분 유니크가 보장한다.
CREATE UNIQUE INDEX ux_replay_session_active ON replay_session (user_id) WHERE status = 'active';
CREATE INDEX idx_replay_session_wallet ON replay_session (wallet_id);

-- 주차 재무 (FR-038). 컬럼 모양은 financial_snapshot과 같고 키만 (프리셋, 주차, 종목)이다.
-- 세션이 아니라 프리셋이 키다 — 같은 문제를 여러 회차 풀어도 주차별 재무는 같다. 결손은 NULL, 0 금지.
CREATE TABLE replay_week_metric (
    preset_id    BIGINT   NOT NULL REFERENCES scenario_preset(id) ON DELETE CASCADE,
    week_no      SMALLINT NOT NULL CHECK (week_no >= 1),
    company_id   BIGINT   NOT NULL REFERENCES company(id),
    as_of_on     DATE     NOT NULL,          -- 그 주차 종료일. 공시일 상한 (SC-013)
    per          NUMERIC(12,4),
    pbr          NUMERIC(12,4),
    revenue_yoy  NUMERIC(10,6),
    op_yoy       NUMERIC(10,6),
    op_margin    NUMERIC(10,6),
    debt_ratio   NUMERIC(10,6),
    ocf_sign     SMALLINT CHECK (ocf_sign IN (-1, 1)),
    PRIMARY KEY (preset_id, week_no, company_id)
);

-- 주차별 판단 이력의 열람 쪽 (FR-047). 매매 쪽은 orders.replay_week다.
CREATE TABLE replay_week_view (
    session_id  BIGINT      NOT NULL REFERENCES replay_session(id) ON DELETE CASCADE,
    week_no     SMALLINT    NOT NULL CHECK (week_no >= 1),
    topic_id    BIGINT      NOT NULL REFERENCES topic(id) ON DELETE CASCADE,
    viewed_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (session_id, week_no, topic_id)
);

-- 어느 주차의 매매인가. 실시간 주문은 NULL. 체결 시각(주차 종료일)에서 역산할 수 있지만
-- 타임라인·기여도·확인율 쿼리마다 세션 조인과 날짜 산술이 붙고 Order가 @Immutable이라 나중에 채울 수도 없다.
ALTER TABLE orders ADD COLUMN replay_week SMALLINT;
