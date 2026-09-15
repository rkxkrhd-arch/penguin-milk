\pset pager off
\echo == 후보 집계 (달력을 변수별로 갈라서 본다)
WITH cal(variable, market) AS (
  VALUES ('rate','KR'),('fx','KR'),('oil','US'),('gold','US')
), holiday AS (
  SELECT m.variable, m.obs_date, m.value
    FROM macro_daily m
    JOIN cal ON cal.variable = m.variable
    JOIN market_calendar c ON c.market = cal.market AND c.cal_date = m.obs_date
   WHERE NOT c.is_trading_day
), repeated AS (
  SELECT variable, obs_date, value FROM macro_daily
   WHERE obs_date BETWEEN DATE '2025-03-03' AND DATE '2025-03-07'
     AND variable IN ('rate','fx','oil','gold')
), candidate AS (
  SELECT variable, obs_date FROM holiday
  UNION SELECT variable, obs_date FROM repeated
), keep AS (   -- 오탐: 휴장일이지만 실데이터다 (환율 고시·채권 금리는 그날도 나온다)
  SELECT * FROM (VALUES ('fx', DATE '2025-12-31'), ('rate', DATE '2025-12-31')) k(variable, obs_date)
), target AS (
  SELECT c.* FROM candidate c
   WHERE NOT EXISTS (SELECT 1 FROM keep k WHERE k.variable = c.variable AND k.obs_date = c.obs_date)
)
SELECT 'holiday' AS kind, variable, count(*) FROM holiday GROUP BY 1,2
UNION ALL SELECT 'repeated', variable, count(*) FROM repeated GROUP BY 1,2
UNION ALL SELECT 'candidate(합집합)', variable, count(*) FROM candidate GROUP BY 1,2
UNION ALL SELECT 'target(오탐 제외)', variable, count(*) FROM target GROUP BY 1,2
UNION ALL SELECT 'target 총계', 'ALL', count(*) FROM target
ORDER BY 1,2;

\echo
\echo == 오탐 2건의 현재 값 (실데이터로 판정해 남긴다)
SELECT variable, obs_date, value, change_pct FROM macro_daily
 WHERE obs_date = DATE '2025-12-31' AND variable IN ('fx','rate') ORDER BY 1;

\echo
\echo == 변수별 값 분포 (목 생성기의 값 범위를 확인한다)
WITH cal(variable, market) AS (
  VALUES ('rate','KR'),('fx','KR'),('oil','US'),('gold','US')
), holiday AS (
  SELECT m.variable, m.obs_date FROM macro_daily m JOIN cal ON cal.variable = m.variable
    JOIN market_calendar c ON c.market = cal.market AND c.cal_date = m.obs_date
   WHERE NOT c.is_trading_day
), repeated AS (
  SELECT variable, obs_date FROM macro_daily
   WHERE obs_date BETWEEN DATE '2025-03-03' AND DATE '2025-03-07'
     AND variable IN ('rate','fx','oil','gold')
), target AS (
  SELECT variable, obs_date FROM holiday
  UNION SELECT variable, obs_date FROM repeated
  EXCEPT SELECT * FROM (VALUES ('fx', DATE '2025-12-31'), ('rate', DATE '2025-12-31')) k(variable, obs_date)
)
SELECT m.variable, count(*) AS rows, min(m.obs_date) AS first_day, max(m.obs_date) AS last_day,
       min(m.value) AS min_value, max(m.value) AS max_value,
       count(*) FILTER (WHERE m.change_pct IS NULL) AS null_change
  FROM macro_daily m JOIN target t ON t.variable = m.variable AND t.obs_date = m.obs_date
 GROUP BY 1 ORDER BY 1;

\echo
\echo == 대상 96행 전체 목록
WITH cal(variable, market) AS (
  VALUES ('rate','KR'),('fx','KR'),('oil','US'),('gold','US')
), holiday AS (
  SELECT m.variable, m.obs_date FROM macro_daily m JOIN cal ON cal.variable = m.variable
    JOIN market_calendar c ON c.market = cal.market AND c.cal_date = m.obs_date
   WHERE NOT c.is_trading_day
), repeated AS (
  SELECT variable, obs_date FROM macro_daily
   WHERE obs_date BETWEEN DATE '2025-03-03' AND DATE '2025-03-07'
     AND variable IN ('rate','fx','oil','gold')
), target AS (
  SELECT variable, obs_date FROM holiday
  UNION SELECT variable, obs_date FROM repeated
  EXCEPT SELECT * FROM (VALUES ('fx', DATE '2025-12-31'), ('rate', DATE '2025-12-31')) k(variable, obs_date)
)
SELECT m.variable, m.obs_date, m.value, m.change_pct,
       CASE WHEN m.obs_date BETWEEN DATE '2025-03-03' AND DATE '2025-03-07'
            THEN '반복 블록' ELSE '휴장일' END AS why
  FROM macro_daily m JOIN target t ON t.variable = m.variable AND t.obs_date = m.obs_date
 ORDER BY m.variable, m.obs_date;

\echo
\echo == 대상 밖 지문 (교정 전후로 이 값이 같아야 한다)
WITH cal(variable, market) AS (
  VALUES ('rate','KR'),('fx','KR'),('oil','US'),('gold','US')
), holiday AS (
  SELECT m.variable, m.obs_date FROM macro_daily m JOIN cal ON cal.variable = m.variable
    JOIN market_calendar c ON c.market = cal.market AND c.cal_date = m.obs_date
   WHERE NOT c.is_trading_day
), repeated AS (
  SELECT variable, obs_date FROM macro_daily
   WHERE obs_date BETWEEN DATE '2025-03-03' AND DATE '2025-03-07'
     AND variable IN ('rate','fx','oil','gold')
), target AS (
  SELECT variable, obs_date FROM holiday
  UNION SELECT variable, obs_date FROM repeated
  EXCEPT SELECT * FROM (VALUES ('fx', DATE '2025-12-31'), ('rate', DATE '2025-12-31')) k(variable, obs_date)
)
SELECT m.variable, extract(year from m.obs_date)::int AS yr, count(*) AS rows,
       md5(string_agg(m.obs_date::text || ':' || m.value::text, ',' ORDER BY m.obs_date)) AS fingerprint
  FROM macro_daily m
 WHERE NOT EXISTS (SELECT 1 FROM target t WHERE t.variable = m.variable AND t.obs_date = m.obs_date)
 GROUP BY 1,2 ORDER BY 1,2;
