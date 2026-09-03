-- T024 market_calendar 2026 1년(KR·US) + fx_rate 1행.
-- 개폐 시각은 현지 시간대를 AT TIME ZONE으로 변환 — 미국 서머타임은 America/New_York이 흡수한다.
-- 공휴일은 주요일만(목 데이터). 실데이터는 007 수집기가 채운다.
TRUNCATE market_calendar CASCADE;
TRUNCATE fx_rate CASCADE;

-- KR: 주말 + 주요 공휴일 휴장, 09:00~15:30 KST
INSERT INTO market_calendar (market, cal_date, is_trading_day, open_at, close_at)
SELECT 'KR', d::date,
       CASE WHEN trading THEN true ELSE false END,
       CASE WHEN trading THEN (d::date || ' 09:00')::timestamp AT TIME ZONE 'Asia/Seoul' END,
       CASE WHEN trading THEN (d::date || ' 15:30')::timestamp AT TIME ZONE 'Asia/Seoul' END
FROM (
    SELECT d,
           extract(isodow FROM d) < 6
           AND d::date NOT IN (
               '2026-01-01',                             -- 신정
               '2026-02-16', '2026-02-17', '2026-02-18', -- 설
               '2026-03-02',                             -- 삼일절 대체
               '2026-05-05',                             -- 어린이날
               '2026-05-25',                             -- 석가탄신일 대체
               '2026-08-17',                             -- 광복절 대체
               '2026-09-24', '2026-09-25',               -- 추석
               '2026-10-05',                             -- 개천절 대체
               '2026-10-09',                             -- 한글날
               '2026-12-25',                             -- 성탄절
               '2026-12-31'                              -- 연말 휴장
           ) AS trading
    FROM generate_series('2026-01-01'::date, '2026-12-31'::date, interval '1 day') AS d
) days;

-- US: 주말 + NYSE 주요 휴장일, 09:30~16:00 ET (서머타임: 2026-03-08 ~ 2026-11-01)
INSERT INTO market_calendar (market, cal_date, is_trading_day, open_at, close_at)
SELECT 'US', d::date,
       CASE WHEN trading THEN true ELSE false END,
       CASE WHEN trading THEN (d::date || ' 09:30')::timestamp AT TIME ZONE 'America/New_York' END,
       CASE WHEN trading THEN (d::date || ' 16:00')::timestamp AT TIME ZONE 'America/New_York' END
FROM (
    SELECT d,
           extract(isodow FROM d) < 6
           AND d::date NOT IN (
               '2026-01-01',  -- New Year
               '2026-01-19',  -- MLK
               '2026-02-16',  -- Presidents Day
               '2026-04-03',  -- Good Friday
               '2026-05-25',  -- Memorial Day
               '2026-06-19',  -- Juneteenth
               '2026-07-03',  -- Independence Day (observed)
               '2026-09-07',  -- Labor Day
               '2026-11-26',  -- Thanksgiving
               '2026-12-25'   -- Christmas
           ) AS trading
    FROM generate_series('2026-01-01'::date, '2026-12-31'::date, interval '1 day') AS d
) days;

-- fx_rate 1행: as_of = 오늘 이전 가장 최근 KR 거래일 11:00 KST 고시 — "성공값 없음" 상태를 만들지 않는다(R-10).
INSERT INTO fx_rate (as_of, rate, source)
SELECT (max(cal_date) || ' 11:00')::timestamp AT TIME ZONE 'Asia/Seoul', 1384.2000, 'seed'
FROM market_calendar
WHERE market = 'KR' AND is_trading_day AND cal_date <= current_date;
