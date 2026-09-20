-- ⚠️ 이 파일을 고치면 표가 비워진다. 아래 TRUNCATE가 다시 돌기 때문이다.
--
-- `R__`은 Flyway 반복 실행 마이그레이션이라 **내용이 바뀌면 체크섬이 달라져 재실행**된다.
-- 즉 목 데이터 한 줄만 손봐도 다음 기동에서 이 파일의 TRUNCATE가 처음부터 다시 돈다.
-- CASCADE는 자식 표까지 끌고 간다 — 지워지는 범위를 실제로 확인하고 고칠 것.
--
-- 2026-09-08에 이것으로 사고가 났다(S15P21E103-172). R__004에 목 토픽 8건을 추가한
-- MR !235가 다음 기동에서 pm의 topic 1,291건·topic_article 8,632건·keyword 7,556건을
-- 목 30여 건으로 바꿨다. 파일을 고친 사람은 이 성질을 알 수 없었다 — 경고가 없었다.
--
-- 지금은 서버에서 seed 프로파일을 켜지 않으므로(deploy/compose.pm.yml,
-- scripts/check-seed-profile.sh) 운영 DB에는 닿지 않는다. **그 두 장치가 이 파일의
-- 유일한 안전장치다.** 둘 중 하나라도 지우면 이 TRUNCATE가 다시 운영 DB를 향한다.
--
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
