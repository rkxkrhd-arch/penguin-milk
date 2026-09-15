-- 009 — `macro_daily` 목 잔재 교정. **사람 확인을 받고 실행한다** (AGENTS.md 데이터 변경 규칙).
--
-- 이 파일은 96행 중 **실데이터가 존재할 수 없는 78행만 지운다.** 나머지 18행은 거래일이라
-- 지우면 진짜 구멍이 생긴다 — 그쪽은 `04-refill.md`가 실데이터로 덮는다.
--
--   78행  휴장일 행. 그날은 고시도 종가도 없다. 지우는 것이 사실에 맞다
--   18행  2025-03-03(oil·gold) · 03-04~03-07(넷) — 거래일이다. 지우지 않고 덮는다
--
-- 되돌리기는 `01-rollback.sql`이다(`02-prepare.sql`이 뽑는다). 정기 백업은 매일 03:30이고
-- 전체 덤프라 `macro_daily`가 들어 있다.
--
-- 실행:
--   docker exec -i s15p21e103-postgres-1 psql -U <user> -d <db> -v ON_ERROR_STOP=1 \
--     -f /tmp/macro96/03-correct.sql
--
-- **읽는 곳은 하나다** — `ai/batch/mapping.py`의 간접 매핑(`moves_asof`·`sigma_asof`)뿐이다.
-- 백엔드 Java와 프런트엔드에는 이 표를 읽는 코드가 없고 주문·지갑·랭킹도 읽지 않는다.
\set ON_ERROR_STOP on
\pset pager off

BEGIN;

-- ① 대상을 다시 뽑는다. 준비 때와 같은 기준이어야 한다.
CREATE TEMP TABLE macro96 AS
WITH cal(variable, market) AS (
  VALUES ('rate','KR'),('fx','KR'),('oil','US'),('gold','US')
), holiday AS (
  SELECT m.variable, m.obs_date FROM macro_daily m
    JOIN cal ON cal.variable = m.variable
    JOIN market_calendar c ON c.market = cal.market AND c.cal_date = m.obs_date
   WHERE NOT c.is_trading_day
), repeated AS (
  SELECT variable, obs_date FROM macro_daily
   WHERE obs_date BETWEEN DATE '2025-03-03' AND DATE '2025-03-07'
     AND variable IN ('rate','fx','oil','gold')
)
SELECT variable, obs_date FROM holiday
UNION SELECT variable, obs_date FROM repeated
EXCEPT SELECT * FROM (VALUES ('fx', DATE '2025-12-31'), ('rate', DATE '2025-12-31')) k(variable, obs_date);

-- ② 지울 것만 남긴다 — 그 변수의 시장이 **닫혀 있던** 날이다.
CREATE TEMP TABLE to_delete AS
SELECT t.variable, t.obs_date FROM macro96 t
  JOIN market_calendar c
    ON c.cal_date = t.obs_date
   AND c.market = CASE WHEN t.variable IN ('rate','fx') THEN 'KR' ELSE 'US' END
 WHERE NOT c.is_trading_day;

-- ③ 지문을 먼저 잡는다. 대상 **밖** 행은 하나도 바뀌지 않아야 한다.
CREATE TEMP TABLE fp_before AS
SELECT m.variable, extract(year from m.obs_date)::int AS yr, count(*) AS rows,
       md5(string_agg(m.obs_date::text || ':' || m.value::text, ',' ORDER BY m.obs_date)) AS fp
  FROM macro_daily m
 WHERE NOT EXISTS (SELECT 1 FROM to_delete d
                    WHERE d.variable = m.variable AND d.obs_date = m.obs_date)
 GROUP BY 1, 2;

\echo == 지울 행 (78이어야 한다)
SELECT count(*) AS delete_rows FROM to_delete;
\echo == 남기는 거래일 행 (18이어야 한다 — 04-refill.md가 덮는다)
SELECT count(*) AS refill_rows FROM (SELECT * FROM macro96 EXCEPT SELECT * FROM to_delete) x;

-- ④ 건수가 다르면 멈춘다. 기준이 달라졌거나 데이터가 그 사이에 바뀐 것이다.
DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM to_delete;
  IF n <> 78 THEN
    RAISE EXCEPTION '지울 행이 78이 아니라 %다 — 기준이나 데이터가 바뀌었다. 01-audit.sql부터 다시 본다', n;
  END IF;
END $$;

DELETE FROM macro_daily m
 USING to_delete d
 WHERE m.variable = d.variable AND m.obs_date = d.obs_date;

-- ⑤ 대상 밖 지문이 그대로인지 본다. 하나라도 다르면 통째로 되돌린다.
DO $$
DECLARE diff int;
BEGIN
  SELECT count(*) INTO diff FROM (
    SELECT variable, yr, rows, fp FROM fp_before
    EXCEPT
    SELECT m.variable, extract(year from m.obs_date)::int, count(*),
           md5(string_agg(m.obs_date::text || ':' || m.value::text, ',' ORDER BY m.obs_date))
      FROM macro_daily m GROUP BY 1, 2
  ) x;
  IF diff <> 0 THEN
    RAISE EXCEPTION '대상 밖 지문이 %건 달라졌다 — 되돌린다', diff;
  END IF;
END $$;

\echo == 교정 뒤 변수별 행 수
SELECT variable, count(*) FROM macro_daily GROUP BY 1 ORDER BY 1;

COMMIT;
