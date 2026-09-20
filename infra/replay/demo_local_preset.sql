-- 로컬에서 과거 모의투자를 눈으로 보기 위한 데모 프리셋 (009 · 개발 전용).
--
-- ⚠️ **운영 데이터베이스에서 실행하지 마십시오.** 이 스크립트는 백필하지 않은 날짜에 완료 기록을
-- 넣습니다. 그것이 운영에 들어가면 뉴스가 비어 있는 문제집이 목록에 뜨고, FR-020이 막으려던
-- "품질이 낮은 것을 내보내는" 상태가 됩니다. 실제 프리셋은 `scenario_presets.sql`이고 그쪽은
-- 사람이 검수한 확정 창만 담습니다.
--
-- 그래서 실행하려면 표시를 직접 켜야 합니다. 켜지 않으면 스크립트가 중단합니다.
--
--   docker compose exec -T postgres psql -U penguinmilk -d penguinmilk \
--     -v ON_ERROR_STOP=1 -c "SET penguin.demo = 'local';" -f - < infra/replay/demo_local_preset.sql
--
-- 또는 psql 안에서:
--
--   SET penguin.demo = 'local';
--   \i infra/replay/demo_local_preset.sql
--
-- **무엇을 넣는가.** seed 목 데이터(48종목·최근 90거래일 일봉·2026 달력·목 토픽) 위에 4주짜리
-- 프리셋 하나를 얹고, 그 구간이 목록 게이트를 통과하도록 아래 넷을 함께 채웁니다.
--
--   ① `news_day_status` — 구간의 **거래일**. 게이트가 "채워지지 않은 거래일이 있는가"를 봅니다
--   ② `fx_rate` — 날짜마다 한 행. 없으면 주차 환율 조회가 503으로 실패합니다(fail-closed)
--   ③ `macro_daily(spx)` — 없으면 채점표의 벤치마크 열이 사유와 함께 숨습니다(FR-044)
--   ④ `replay_week_metric` — 없으면 주차 화면의 재무 칸이 빕니다(007 T081이 닫히기 전의 상태)
--
-- **구간은 지난 일요일에서 4주를 거슬러 올라간 월요일부터입니다.** 목 일봉이 최근 90거래일이라
-- 그 안에 들고, 목 토픽 대부분이 최근 3주에 몰려 있어 주차 화면에 실제로 토픽이 보입니다.
--
-- 다시 실행해도 됩니다. 같은 제목의 프리셋을 지우고 다시 만듭니다.

\set ON_ERROR_STOP on

DO $$
BEGIN
    IF coalesce(current_setting('penguin.demo', true), '') <> 'local' THEN
        RAISE EXCEPTION '이 스크립트는 로컬 전용입니다. 실행하려면 먼저 SET penguin.demo = ''local''; 을 주십시오';
    END IF;
END $$;

BEGIN;

-- 이전 데모를 걷어낸다. 세션·지갑은 FK가 ON DELETE CASCADE라 함께 지워진다(데모 회차만 해당).
DELETE FROM scenario_preset WHERE title = '데모 · 최근 4주';

WITH bounds AS (
    -- date_trunc('week')는 월요일을 준다. 지난 일요일이 끝, 거기서 27일 앞이 시작이다.
    SELECT (date_trunc('week', current_date)::date - 1) - 27 AS start_on,
           (date_trunc('week', current_date)::date - 1)      AS end_on
),
created AS (
    INSERT INTO scenario_preset (title, blurb, start_on, end_on, weeks, commentary, reviewed, reviewed_on)
    SELECT '데모 · 최근 4주',
           '목 데이터로 만든 연습용 구간입니다. 실제 사건이 아닙니다',
           start_on, end_on, 4,
           '이 구간은 개발용 목 데이터입니다. 실제로 있었던 일이 아니므로 해설도 예시입니다. '
           || '확정 프리셋의 해설은 infra/replay/scenario_presets.sql에 있습니다.',
           TRUE, current_date
      FROM bounds
    RETURNING id, start_on, end_on
)
-- ① 구간의 **거래일**을 완료로 표시한다.
--    ⚠️ 달력일 전부를 채우면 현실에서 도달할 수 없는 상태가 된다. 기사는 거래일에 귀속되므로
--    (007 FR-004) 주말에는 행이 생길 수 없다. 데모가 그것까지 채우면 게이트의 진짜 조건을 가린다
--    (2026-09-16에 실제로 그렇게 가려져 있었다).
INSERT INTO news_day_status (country_code, occurred_on, topic_count, completed_at, source)
SELECT 'us', d::date,
       (SELECT count(*) FROM topic t WHERE t.occurred_on = d::date AND t.industry IS NOT NULL),
       now(), 'backfill'
  FROM created, generate_series(created.start_on, created.end_on, interval '1 day') d
 WHERE EXISTS (SELECT 1 FROM market_calendar c WHERE c.cal_date = d::date AND c.is_trading_day)
    ON CONFLICT (country_code, occurred_on) DO NOTHING;

-- ② 날짜마다 환율 한 행. 주차마다 값이 달라야 "그 주차 환율"이 눈에 보인다.
INSERT INTO fx_rate (as_of, rate, source)
SELECT (d::date || ' 11:00')::timestamp AT TIME ZONE 'Asia/Seoul',
       1300 + (d::date - p.start_on) * 1.5,
       'demo'
  FROM scenario_preset p, generate_series(p.start_on - 1, p.end_on, interval '1 day') d
 WHERE p.title = '데모 · 최근 4주'
    ON CONFLICT (as_of) DO NOTHING;

-- ③ S&P500 일봉. 거래일에만 넣는다 — 구멍이 있으면 벤치마크가 숨는 것이 정상 동작이다.
INSERT INTO macro_daily (variable, obs_date, value, change_pct)
SELECT 'spx', c.cal_date,
       5000 + (c.cal_date - p.start_on) * 4.0,
       0.0008
  FROM scenario_preset p
  JOIN market_calendar c ON c.market = 'US' AND c.is_trading_day
                        AND c.cal_date BETWEEN p.start_on AND p.end_on
 WHERE p.title = '데모 · 최근 4주'
    ON CONFLICT (variable, obs_date) DO NOTHING;

-- ④ 주차 재무. 파이프라인(`ai/backfill/week_metrics.py`)이 할 일을 목 스냅샷으로 대신한다.
--    실제로는 공시 팩트에서 주차마다 다시 뽑는다(FR-038) — 여기서는 화면을 보는 것이 목적이다.
INSERT INTO replay_week_metric (preset_id, week_no, company_id, as_of_on,
                                per, pbr, revenue_yoy, op_yoy, op_margin, debt_ratio, ocf_sign)
SELECT p.id, w.week_no, s.company_id,
       least(p.start_on + (7 * w.week_no - 1), p.end_on),
       -- 주차마다 조금씩 움직여야 "직전 주차 대비 변화"가 보인다
       s.per  * (1 + 0.01 * w.week_no),
       s.pbr  * (1 + 0.01 * w.week_no),
       s.revenue_yoy, s.op_yoy, s.op_margin, s.debt_ratio, s.ocf_sign
  FROM scenario_preset p
  CROSS JOIN generate_series(1, 4) AS w(week_no)
  JOIN financial_snapshot s ON TRUE
  JOIN company c ON c.id = s.company_id AND c.market = 'US'
 WHERE p.title = '데모 · 최근 4주'
    ON CONFLICT (preset_id, week_no, company_id) DO NOTHING;

COMMIT;

-- 무엇이 들어갔는지 보여 준다.
SELECT p.id, p.title, p.start_on, p.end_on, p.weeks,
       (SELECT count(*) FROM news_day_status s
         WHERE s.occurred_on BETWEEN p.start_on AND p.end_on)          AS 완료기록,
       (SELECT count(*) FROM fx_rate f
         WHERE f.as_of::date BETWEEN p.start_on - 1 AND p.end_on)      AS 환율,
       (SELECT count(*) FROM macro_daily m
         WHERE m.variable = 'spx' AND m.obs_date BETWEEN p.start_on AND p.end_on) AS 지수,
       (SELECT count(*) FROM replay_week_metric r WHERE r.preset_id = p.id)       AS 주차재무,
       (SELECT count(*) FROM topic t
         WHERE t.occurred_on BETWEEN p.start_on AND p.end_on AND t.industry IS NOT NULL) AS 토픽
  FROM scenario_preset p
 WHERE p.title = '데모 · 최근 4주';
