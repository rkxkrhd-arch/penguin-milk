-- 펭귄밀크 1차 MVP — PostgreSQL 16 스키마
-- 원천: specs/001-foundation/spec.md Key Entities(FR-027) + 003·004 컬럼 추가 + arch/infra.md §4 인덱스.
-- 설명·결정 근거는 data-model.md. 이 파일이 물리 스키마의 진실이다(R-09).
--
-- 이 파일을 고치면 Flyway 마이그레이션(backend/src/main/resources/db/migration/)에 Vn을 함께
-- 추가해야 한다. V1__baseline.sql은 동결이므로 편집하지 않는다 — 이미 적용된 DB가 checksum
-- 오류로 기동에 실패한다. 절차는 그 디렉터리의 README.md, 검사는 SchemaSyncIT.
--
-- 규약
--   테이블 단수 snake_case. 예약어 충돌만 복수(users, orders).
--   원화 금액 BIGINT(원 단위, 사사오입 후 저장). 종목 통화 가격 NUMERIC(18,4). 환율 NUMERIC(12,4).
--   비율·수익률은 소수(0.0412 = 4.12%). 시각 TIMESTAMPTZ, 날짜 DATE.
--   열거값은 TEXT + CHECK (CREATE TYPE 없음 — 값 추가가 ALTER 한 줄).

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ───────────────────────────── 유저 · 지갑 · 주문 ─────────────────────────────

CREATE TABLE users (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    google_sub  TEXT        NOT NULL UNIQUE,                       -- 저장하는 유일한 구글 식별자 (헌법 VII)
    nickname    TEXT        NOT NULL CHECK (nickname ~ '^[가-힣A-Za-z0-9_]{2,16}$'),  -- 2~16자 한글·영문·숫자·밑줄. `_`와 16자는 MVP 경품 이벤트 형식 `[지역]_[반]_[이름]`이 요구한다(V2)
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- 닉네임 중복은 대소문자 무시 (001 FR-004). 행은 닉네임 확정 시점에 만든다 — 그 전 상태는 세션에만 있다.
CREATE UNIQUE INDEX ux_users_nickname_ci ON users (lower(nickname));

CREATE TABLE rival (
    user_id        BIGINT      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    rival_user_id  BIGINT      NOT NULL REFERENCES users(id) ON DELETE CASCADE,  -- 상대 탈퇴 시 관계도 삭제 (001 FR-009)
    added_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, rival_user_id),
    CHECK (user_id <> rival_user_id)
);
-- ponytail: 최대 20명(004 FR-011)은 앱에서 검사. 트리거로 내리는 건 우회 사례가 나오면.

CREATE TABLE wallet (
    id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id    BIGINT      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind       TEXT        NOT NULL DEFAULT 'live' CHECK (kind IN ('live', 'replay')),  -- 헌법 VI
    run_id     TEXT,                                                                    -- 2차 회차. 1차는 NULL
    cash_krw   BIGINT      NOT NULL CHECK (cash_krw >= 0),                              -- 003 SC-007 현금 음수 0건
    seeded_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE NULLS NOT DISTINCT (user_id, kind, run_id)                                   -- live는 사용자당 1개
);

CREATE TABLE company (
    id        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    market    TEXT NOT NULL CHECK (market IN ('KR', 'US')),
    code      TEXT NOT NULL,
    name      TEXT NOT NULL,
    industry  TEXT NOT NULL CHECK (industry IN ('semiconductor', 'auto', 'oil', 'finance', 'telecom', 'renewable')),
    currency  TEXT NOT NULL CHECK (currency IN ('KRW', 'USD')),
    UNIQUE (market, code),
    CHECK ((market = 'KR' AND currency = 'KRW') OR (market = 'US' AND currency = 'USD'))
);

CREATE TABLE position (
    wallet_id        BIGINT        NOT NULL REFERENCES wallet(id) ON DELETE CASCADE,
    company_id       BIGINT        NOT NULL REFERENCES company(id),
    qty              INTEGER       NOT NULL CHECK (qty > 0),        -- 전량 매도 시 행 삭제 (003 FR-014)
    avg_price_local  NUMERIC(18,4) NOT NULL,                        -- 비용 미포함 순수 체결가 가중평균
    avg_fx_rate      NUMERIC(12,4) NOT NULL,                        -- 국내 1
    updated_at       TIMESTAMPTZ   NOT NULL DEFAULT now(),
    PRIMARY KEY (wallet_id, company_id)
);

CREATE TABLE orders (
    id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    client_order_id    UUID          NOT NULL UNIQUE,               -- 확인 다이얼로그 열 때 발급, 중복 체결 방지 (003 FR-008)
    user_id            BIGINT        NOT NULL REFERENCES users(id)  ON DELETE CASCADE,
    wallet_id          BIGINT        NOT NULL REFERENCES wallet(id) ON DELETE CASCADE,
    company_id         BIGINT        NOT NULL REFERENCES company(id),
    side               TEXT          NOT NULL CHECK (side IN ('buy', 'sell')),
    qty                INTEGER       NOT NULL CHECK (qty > 0),
    price_local        NUMERIC(18,4) NOT NULL,                      -- 체결가(종목 통화)
    fx_rate            NUMERIC(12,4) NOT NULL CHECK (fx_rate > 0),  -- 체결 환율, 국내 1 (001 FR-021)
    amount_krw         BIGINT        NOT NULL,                      -- 체결금액 = price × qty × fx, 사사오입
    fee_krw            BIGINT        NOT NULL DEFAULT 0,            -- 위탁수수료 (003 FR-025)
    tax_krw            BIGINT        NOT NULL DEFAULT 0,            -- 매도만: 국내 증권거래세 | 미국 SEC 수수료. 매수 0
    executed_at        TIMESTAMPTZ   NOT NULL DEFAULT now(),
    saw_news           BOOLEAN       NOT NULL,                      -- 확인 정보 4항목 (003 FR-007) — 별도 테이블 없음 (헌법 V)
    saw_chart          BOOLEAN       NOT NULL,
    saw_volume         BOOLEAN       NOT NULL,
    saw_fin            BOOLEAN       NOT NULL,
    scored_at          TIMESTAMPTZ,                                 -- T+1 채점 (004 FR-019) — 004가 채운다
    score_close_local  NUMERIC(18,4),                               -- 기준 종가
    score_return       NUMERIC(10,6),                               -- 성과율, 매수 (종가−체결가)/체결가, 매도 부호 반대
    -- 뉴스에서 연 토픽의 id (003 FR-007). NULL = 이 컬럼 이전 주문, 빈 배열 = 목록만 훑었다.
    -- 외래키 없음 — 배열 원소에는 걸 수 없고 topic은 파이프라인 재실행으로 사라질 수 있다. V3에서 추가.
    saw_news_topic_ids BIGINT[],
    -- 체결 시점의 참고 지표 (003 FR-007). V5에서 추가. financial_snapshot은 종목당 한 행이라
    -- 매일 덮어써지므로 그때 값은 여기에만 남는다. 매일 움직이는 둘만 남긴다 — 나머지 다섯은
    -- 공시 때만 바뀌어 조회 시점 값과 같다. 업종 평균은 남기지 않는다(값만, 해석은 읽는 쪽).
    metric_per         NUMERIC(12,4),
    metric_pbr         NUMERIC(12,4),
    -- NULL의 뜻이 둘이라 따로 둔다: 지표 자료가 없던 종목(그때도 NULL)과 V5 이전 주문.
    metric_recorded    BOOLEAN       NOT NULL DEFAULT false,
    -- 어느 주차의 매매인가 (009 FR-047). 실시간 주문은 NULL. V7에서 추가. 체결 시각(주차 종료일)에서
    -- 역산할 수 있지만 타임라인·기여도 쿼리마다 세션 조인이 붙고 Order가 @Immutable이라 나중에 채울 수 없다.
    replay_week        SMALLINT,
    -- 마감 중에 종가로 체결됐는가 (003 FR-032). V8에서 추가. 체결 시각과 market_calendar로 역산할 수
    -- 있지만 캘린더가 고쳐지면 과거 체결의 답이 조용히 뒤집힌다 — 판정을 체결과 함께 굳혀 둔다.
    -- 1차에서는 이 값으로 랭킹·채점을 가르지 않는다(spec Clarifications 2026-09-17).
    after_hours        BOOLEAN       NOT NULL DEFAULT false,
    CHECK ((scored_at IS NULL) = (score_return IS NULL) AND (scored_at IS NULL) = (score_close_local IS NULL)),
    CONSTRAINT orders_metric_recorded_check
        CHECK (metric_recorded OR (metric_per IS NULL AND metric_pbr IS NULL))
);
CREATE INDEX idx_order_user     ON orders (user_id, executed_at DESC);
CREATE INDEX idx_order_wallet   ON orders (wallet_id, executed_at DESC);
CREATE INDEX idx_order_unscored ON orders (executed_at) WHERE scored_at IS NULL;   -- t1-scoring 배치 스캔

-- ───────────────────────────── 시세 · 환율 · 시장 ─────────────────────────────

CREATE TABLE daily_price (                                          -- 001 PriceBar
    company_id   BIGINT        NOT NULL REFERENCES company(id),
    trade_date   DATE          NOT NULL,
    close_local  NUMERIC(18,4) NOT NULL,
    volume       BIGINT        NOT NULL CHECK (volume >= 0),
    PRIMARY KEY (company_id, trade_date)                            -- infra §4 idx_price_date는 이 PK가 대신한다
);

CREATE TABLE fx_rate (                                              -- 001 FxRate. stale은 저장하지 않고 읽을 때 판정
    as_of   TIMESTAMPTZ   PRIMARY KEY,                              -- 고시 시각
    rate    NUMERIC(12,4) NOT NULL CHECK (rate > 0),                -- USD→KRW
    source  TEXT          NOT NULL DEFAULT 'koreaexim'
);

CREATE TABLE market_calendar (
    market          TEXT NOT NULL CHECK (market IN ('KR', 'US')),
    cal_date        DATE NOT NULL,
    is_trading_day  BOOLEAN NOT NULL,
    open_at         TIMESTAMPTZ,                                    -- 한국시간·서머타임 반영은 TIMESTAMPTZ가 흡수
    close_at        TIMESTAMPTZ,
    PRIMARY KEY (market, cal_date),
    CHECK (is_trading_day = (open_at IS NOT NULL AND close_at IS NOT NULL))
);

CREATE TABLE macro_daily (
    variable    TEXT NOT NULL CHECK (variable IN ('rate', 'oil', 'fx', 'gold', 'spx')),
    obs_date    DATE NOT NULL,
    value       NUMERIC(18,6) NOT NULL,
    change_pct  NUMERIC(10,6),                                      -- 전일 대비, 첫날 NULL
    PRIMARY KEY (variable, obs_date)
);

-- ───────────────────────────── 토픽 · 키워드 ─────────────────────────────

CREATE TABLE topic (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    cluster_id      TEXT        NOT NULL,                           -- 군집 구성에서 결정적으로 도출 (007 FR-014). 재실행 시 제목 보존 키
    country_code    CHAR(2)     NOT NULL CHECK (country_code IN ('kr', 'us', 'cn', 'jp', 'de')),
    occurred_on     DATE        NOT NULL,                           -- 거래일 귀속 (007 FR-004)
    industry        TEXT        CHECK (industry IN ('semiconductor', 'auto', 'oil', 'finance', 'telecom', 'renewable')),
    direction       TEXT        CHECK (direction IN ('up', 'down', 'mixed')),      -- 호재/악재/혼조
    impact          TEXT        CHECK (impact IN ('direct', 'indirect')),
    confidence      NUMERIC(4,3) CHECK (confidence BETWEEN 0 AND 1),
    title           TEXT        CHECK (char_length(title) <= 40),   -- NULL = 폴백(대표 키워드 나열은 화면에서 파생)
    summary         TEXT,
    prompt_version  TEXT,
    generated_at    TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- 업종 라벨 없는 군집은 저장되되 미노출 (007 FR-014): 라벨 4필드는 전부 NULL이거나 전부 NOT NULL
    CHECK ((industry IS NULL AND direction IS NULL AND impact IS NULL AND confidence IS NULL)
        OR (industry IS NOT NULL AND direction IS NOT NULL AND impact IS NOT NULL AND confidence IS NOT NULL)),
    CHECK ((title IS NULL) = (generated_at IS NULL)),
    -- ponytail: 다중 업종 라벨(007 엣지)은 같은 cluster_id로 행을 복수 둔다. topic_industry 테이블은 001 개정 때.
    UNIQUE NULLS NOT DISTINCT (cluster_id, industry)
);
CREATE INDEX idx_topic_occurred    ON topic (occurred_on DESC);
CREATE INDEX idx_topic_country_ind ON topic (country_code, industry, occurred_on DESC);
CREATE INDEX idx_topic_title_trgm  ON topic USING gin (title gin_trgm_ops);   -- 006 제목 2순위 매칭

CREATE TABLE topic_company (                                        -- 직접 영향 종목 (007 FR-009 → 002 FR-017, 005 FR-016)
    topic_id     BIGINT NOT NULL REFERENCES topic(id) ON DELETE CASCADE,
    company_id   BIGINT NOT NULL REFERENCES company(id),
    occurred_on  DATE   NOT NULL,                                   -- topic.occurred_on 비정규화 — infra §4 인덱스와 일치
    PRIMARY KEY (topic_id, company_id)
);
CREATE INDEX idx_topic_company ON topic_company (company_id, occurred_on DESC);

CREATE TABLE topic_article (                                        -- 본문 컬럼 없음 — 저장하지 않는다 (005 FR-013)
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    topic_id        BIGINT      NOT NULL REFERENCES topic(id) ON DELETE CASCADE,
    article_key     TEXT        NOT NULL,                           -- 정규화 URL (007 FR-005 중복 제거 키)
    title           TEXT        NOT NULL,
    source          TEXT        NOT NULL,                           -- 매체
    source_country  CHAR(2),                                        -- 발행국 (005 FR-012 발행국별 그룹)
    published_at    TIMESTAMPTZ NOT NULL,
    tone            NUMERIC(6,3),
    url             TEXT        NOT NULL,
    UNIQUE (topic_id, article_key)
);

CREATE TABLE keyword (
    id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    term           TEXT    NOT NULL,
    lang           TEXT    NOT NULL CHECK (lang IN ('ko', 'en', 'zh', 'ja', 'de')),
    term_jamo      TEXT,                                            -- 한글 자모 분해 표기, 007이 채움 — 006 FR-002 ① 자모 유사 매칭
    first_seen_on  DATE    NOT NULL,
    doc_freq       INTEGER NOT NULL DEFAULT 0,
    UNIQUE (term, lang)
);
CREATE INDEX idx_keyword_term_trgm ON keyword USING gin (term      gin_trgm_ops);
CREATE INDEX idx_keyword_jamo_trgm ON keyword USING gin (term_jamo gin_trgm_ops);

CREATE TABLE keyword_bigram (                                       -- 006 2글자 검색어 부분 일치 (S15P21E103-292) — 트라이그램은 2글자 조각을 못 만든다
    bigram      TEXT   NOT NULL,                                    -- lower()로 저장. 쿼리도 lower()로 찾는다
    keyword_id  BIGINT NOT NULL REFERENCES keyword(id) ON DELETE CASCADE,
    PRIMARY KEY (bigram, keyword_id)
);

CREATE FUNCTION keyword_bigram_sync() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    DELETE FROM keyword_bigram WHERE keyword_id = NEW.id;
    INSERT INTO keyword_bigram (bigram, keyword_id)
    SELECT DISTINCT lower(substr(NEW.term, i, 2)), NEW.id
      FROM generate_series(1, char_length(NEW.term) - 1) AS i;
    RETURN NEW;
END
$$;

CREATE TRIGGER trg_keyword_bigram_sync                              -- 007 UPSERT는 term을 바꾸지 않으므로 새 키워드에서만 돈다
AFTER INSERT OR UPDATE OF term ON keyword
FOR EACH ROW EXECUTE FUNCTION keyword_bigram_sync();

CREATE TABLE keyword_alias (                                        -- 001 KeywordAlias + 종목 별칭 (006 FR-016)
    alias       TEXT   PRIMARY KEY,                                 -- 소문자로 정규화해 저장. 별칭 하나 → 대상 하나 (007 FR-011)
    keyword_id  BIGINT REFERENCES keyword(id) ON DELETE CASCADE,
    company_id  BIGINT REFERENCES company(id) ON DELETE CASCADE,
    CHECK (keyword_id IS NOT NULL OR company_id IS NOT NULL)
);

CREATE TABLE topic_keyword (
    topic_id    BIGINT        NOT NULL REFERENCES topic(id)   ON DELETE CASCADE,
    keyword_id  BIGINT        NOT NULL REFERENCES keyword(id) ON DELETE CASCADE,
    weight      NUMERIC(10,6) NOT NULL,                             -- c-TF-IDF. 상위 8개만 저장 (007 FR-008)
    PRIMARY KEY (topic_id, keyword_id)
);
CREATE INDEX idx_topic_keyword_kid ON topic_keyword (keyword_id, topic_id);

CREATE TABLE keyword_related (                                      -- 001 KeywordRelated, 배치마다 재계산 (007 FR-012)
    keyword_id          BIGINT        NOT NULL REFERENCES keyword(id) ON DELETE CASCADE,
    related_keyword_id  BIGINT        NOT NULL REFERENCES keyword(id) ON DELETE CASCADE,
    score               NUMERIC(10,6) NOT NULL,
    rank                SMALLINT      NOT NULL CHECK (rank BETWEEN 1 AND 20),
    PRIMARY KEY (keyword_id, related_keyword_id),
    CHECK (keyword_id <> related_keyword_id)
);

CREATE TABLE keyword_daily (
    keyword_id   BIGINT  NOT NULL REFERENCES keyword(id) ON DELETE CASCADE,
    obs_date     DATE    NOT NULL,
    doc_count    INTEGER NOT NULL CHECK (doc_count >= 0),           -- 기사 단위 (007 clarify)
    spike_ratio  NUMERIC(10,4),
    PRIMARY KEY (keyword_id, obs_date)
);
CREATE INDEX idx_keyword_daily_date ON keyword_daily (obs_date DESC);   -- 006 FR-009 최근 7일 급증 스캔

CREATE TABLE keyword_blacklist (                                    -- 사람이 쓴다 (007 FR-013)
    term        TEXT        PRIMARY KEY,
    reason      TEXT        NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 국가 × 날짜마다 뉴스 백필이 끝났는지 (009 FR-008, plan §Phase 0 R7).
--
-- 토픽이 있는지로 "어디까지 채웠는가"를 판정하면 **백필이 끝났는데 토픽이 0건인 날과 아직 안
-- 채운 날이 똑같이 빠진다.** 그래서 009 SC-005를 판정할 수 없다. 여기 행이 있으면 끝난 날이고,
-- 없으면 아직 안 채운 날이다. `topic_count = 0`이 "그날 뉴스가 없었다"는 뜻이다.
--
-- 범위가 아니라 날짜별 행이다 — 확정 창 셋 사이가 비어 있어서, min·max 두 값만 남기면
-- 2020년과 2026년 사이의 빈 구간이 채워진 것처럼 보인다(FR-008).
--
-- 단위가 국가 × 날짜인 이유는 1일치 E2E에서 국가마다 산출이 크게 달랐기 때문이다
-- (us 토픽 188행 · jp 19행). 날짜 하나로 두면 "일부 국가만 끝난 날"을 표현하지 못한다.
--
-- 쓰는 곳은 `ai/report/run.py` 한 군데다. 백필 체인과 새벽 체인이 같은 코드를 탄다.
CREATE TABLE news_day_status (
    country_code  CHAR(2)     NOT NULL CHECK (country_code IN ('kr', 'us', 'cn', 'jp', 'de')),
    occurred_on   DATE        NOT NULL,
    topic_count   INT         NOT NULL CHECK (topic_count >= 0),    -- 업종 라벨이 있는 토픽 행 수 = 화면이 보여 줄 수 있는 수
    completed_at  TIMESTAMPTZ NOT NULL,                             -- 제목 단계가 끝난 시각. 재실행하면 갱신된다
    source        TEXT        NOT NULL CHECK (source IN ('daily', 'backfill')),  -- 마지막으로 이 날짜를 끝낸 체인
    PRIMARY KEY (country_code, occurred_on)
);
CREATE INDEX idx_news_day_status_date ON news_day_status (occurred_on);   -- 날짜 선택기의 구간 조회 (009 FR-008)

-- ───────────────────────────── 과거 모의 투자 (009 US3~US5, V7) ─────────────────────────────
-- 지갑·포지션·주문은 1차 표를 그대로 쓴다(kind='replay' · run_id, FR-024). 여기는 문제·회차·주차 재무·열람 기록.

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

-- ───────────────────────────── 재무 ─────────────────────────────

CREATE TABLE financial_fact (
    id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id     BIGINT        NOT NULL REFERENCES company(id),
    metric         TEXT          NOT NULL,                          -- 공시 태그 정규화 전 원천 지표명
    fiscal_period  TEXT          NOT NULL,                          -- 회계기간 (공시일과 혼동 금지 — 007 엣지)
    value          NUMERIC(24,6) NOT NULL,
    disclosed_on   DATE          NOT NULL,
    UNIQUE (company_id, metric, fiscal_period, disclosed_on)
);
CREATE INDEX idx_fact_disclosed ON financial_fact (company_id, disclosed_on DESC);   -- 2차 as-of 대비 (infra §4)

CREATE TABLE financial_snapshot (                                   -- 001 Snapshot. 결손은 NULL — 0 금지 (007 FR-021)
    company_id   BIGINT PRIMARY KEY REFERENCES company(id) ON DELETE CASCADE,
    per          NUMERIC(12,4),
    pbr          NUMERIC(12,4),
    revenue_yoy  NUMERIC(10,6),
    op_yoy       NUMERIC(10,6),
    op_margin    NUMERIC(10,6),
    debt_ratio   NUMERIC(10,6),
    ocf_sign     SMALLINT CHECK (ocf_sign IN (-1, 1)),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 업종 평균 (002 FR-020, 007 FR-022): 자료 있는 종목만, 영업현금흐름은 양수 비율, PER은 흑자만.
CREATE VIEW industry_metric_avg AS
SELECT c.industry,
       AVG(s.per)         FILTER (WHERE s.per > 0)               AS per,
       AVG(s.pbr)                                                AS pbr,
       AVG(s.revenue_yoy)                                        AS revenue_yoy,
       AVG(s.op_yoy)                                             AS op_yoy,
       AVG(s.op_margin)                                          AS op_margin,
       AVG(s.debt_ratio)                                         AS debt_ratio,
       AVG((s.ocf_sign > 0)::int) FILTER (WHERE s.ocf_sign IS NOT NULL) AS ocf_positive_ratio
FROM financial_snapshot s
JOIN company c ON c.id = s.company_id
GROUP BY c.industry;

CREATE TABLE metric_help (                                          -- 사람이 쓴 고정 문구 7건 (002 FR-021)
    metric        TEXT PRIMARY KEY CHECK (metric IN ('per', 'pbr', 'revenue_yoy', 'op_yoy', 'op_margin', 'debt_ratio', 'ocf_sign')),
    what_is       TEXT NOT NULL CHECK (what_is <> ''),
    what_to_look  TEXT NOT NULL CHECK (what_to_look <> ''),
    caveat        TEXT NOT NULL CHECK (caveat <> '')                -- "다만" 생략 금지 (헌법 II)
);

-- ───────────────────────────── 랭킹 ─────────────────────────────

CREATE TABLE ranking_snapshot (                                     -- 001 RankingSnap. 매시 정각 + 장 마감 직후 (004 FR-009)
    id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id          BIGINT       NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    rank             INTEGER      NOT NULL CHECK (rank >= 1),
    total_asset_krw  BIGINT       NOT NULL,
    check_rate       NUMERIC(5,4) CHECK (check_rate BETWEEN 0 AND 1),   -- 주문 0건이면 NULL → 화면 `—`
    captured_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX idx_ranksnap_time ON ranking_snapshot (captured_at DESC);
CREATE INDEX idx_ranksnap_user ON ranking_snapshot (user_id, captured_at DESC);   -- MDD·복원 (004 FR-022)
