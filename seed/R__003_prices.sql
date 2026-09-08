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
