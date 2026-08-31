-- T025 daily_price — 종목 48 × 최근 90거래일. 결정적(난수 없음): sin 기반 워크 + 주기적 거래량 급증일.
-- 기준가: KR 40,000~200,000원대, US 20~600달러대 — company_id로 파생.
TRUNCATE daily_price CASCADE;

WITH last90 AS (
    SELECT market, cal_date,
           row_number() OVER (PARTITION BY market ORDER BY cal_date DESC) AS rn
    FROM market_calendar
    WHERE is_trading_day AND cal_date <= current_date
),
days AS (
    SELECT market, cal_date, rn FROM last90 WHERE rn <= 90
),
base AS (
    SELECT c.id AS company_id, c.market,
           CASE WHEN c.market = 'KR'
                THEN 40000 + (c.id * 3517) % 160000          -- 40,000~199,999원
                ELSE 20 + (c.id * 37) % 580                  -- 20~599달러
           END::numeric AS base_price
    FROM company c
)
INSERT INTO daily_price (company_id, trade_date, close_local, volume)
SELECT b.company_id,
       d.cal_date,
       round((b.base_price * (1 + 0.12 * sin(b.company_id * 3.7 + (90 - d.rn) / 7.0)
                                + 0.03 * sin(b.company_id * 1.3 + (90 - d.rn) / 2.3)))::numeric, 4),
       (CASE WHEN (b.company_id + d.rn) % 29 = 0 THEN 4 ELSE 1 END)   -- 종목당 3일꼴 거래량 급증(×4)
           * (500000 + (b.company_id * 7919 + d.rn * 104729) % 1500000)
FROM base b
JOIN days d ON d.market = b.market;
