-- 009 — `macro_daily` 목 잔재 96행 교정 준비. **아무것도 바꾸지 않는다.**
-- 대상을 뽑아 임시 표로 고정하고, 되돌릴 INSERT 문과 지문을 파일로 뽑는다.
\pset pager off
\set ON_ERROR_STOP on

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

\echo == 대상 행 수 (96이어야 한다)
SELECT count(*) AS target_rows FROM macro96;

\echo == 되돌리기용 INSERT 문
\t on
\o /tmp/macro96/01-rollback.sql
SELECT '-- macro_daily 목 잔재 96행 되돌리기. 교정 직후에만 뜻이 있다.';
SELECT format(
  'INSERT INTO macro_daily (variable, obs_date, value, change_pct) VALUES (%L, %L, %s, %s);',
  m.variable, m.obs_date, m.value,
  COALESCE(m.change_pct::text, 'NULL'))
  FROM macro_daily m JOIN macro96 t USING (variable, obs_date)
 ORDER BY m.variable, m.obs_date;
\o
\t off

\echo == 대상 밖 지문 (교정 전)
\t on
\o /tmp/macro96/02-fingerprint-before.txt
SELECT m.variable || ' ' || extract(year from m.obs_date)::int || ' ' || count(*) || ' ' ||
       md5(string_agg(m.obs_date::text || ':' || m.value::text, ',' ORDER BY m.obs_date))
  FROM macro_daily m
 WHERE NOT EXISTS (SELECT 1 FROM macro96 t
                    WHERE t.variable = m.variable AND t.obs_date = m.obs_date)
 GROUP BY m.variable, extract(year from m.obs_date)
 ORDER BY 1;
\o
\t off

\echo == 대상 목록
\t on
\o /tmp/macro96/03-target-rows.txt
SELECT m.variable || ' ' || m.obs_date || ' ' || m.value || ' ' ||
       CASE WHEN m.obs_date BETWEEN DATE '2025-03-03' AND DATE '2025-03-07'
            THEN 'repeated' ELSE 'holiday' END
  FROM macro_daily m JOIN macro96 t USING (variable, obs_date)
 ORDER BY m.variable, m.obs_date;
\o
\t off

\echo == 반복 블록 중 **거래일**인 행 (지우면 안 되고 실데이터로 채워야 한다)
SELECT m.variable, m.obs_date, m.value,
       (SELECT c.is_trading_day FROM market_calendar c
         WHERE c.cal_date = m.obs_date
           AND c.market = CASE WHEN m.variable IN ('rate','fx') THEN 'KR' ELSE 'US' END) AS trading
  FROM macro_daily m JOIN macro96 t USING (variable, obs_date)
 WHERE m.obs_date BETWEEN DATE '2025-03-03' AND DATE '2025-03-07'
 ORDER BY m.obs_date, m.variable;
