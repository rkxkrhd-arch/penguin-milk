-- 확정 창 W2에서 4주만 잘라 낸 프리셋 — 러우전쟁 충격. `w1_preview_preset.sql`과 같은 성격이다.
--
-- ⚠️ 이 파일은 **사람이 검수한 뒤** 손으로 적용한다. 마이그레이션도 seed도 아니다.
--   · 마이그레이션에 넣지 않는 이유: 프리셋은 운영 데이터이고 검수 상태가 바뀐다.
--   · seed/R__*.sql에 넣지 않는 이유: 그 파일들은 내용이 바뀌면 TRUNCATE가 다시 돈다(AGENTS.md).
--
-- **W1과 모양을 맞췄다.** 스펙이 그것을 의도라고 적었다(§7-2) — 형식이 같아야 사용자가 첫
-- 시나리오에서 익힌 감각을 두 번째에 그대로 쓰고 문제 자체에 집중한다.
--
--   코로나   2020-02-17 ~ 03-15 · 4주 · 급락 시작(2020-02-24)이 2주차
--   러우전쟁 2022-02-17 ~ 03-16 · 4주 · 침공(2022-02-24)이 2주차
--
-- **12주가 아니라 4주인 것은 확정이다**(2026-09-17 오너 결정). 스펙 본문 §7-2에는 W1·W2를
-- 12주로 적은 대목이 남아 있는데, 실제 프리셋은 둘 다 4주다. FR-021의 하한이 4주라 규격 안이다.
--
-- SC-006 네 조건
--   · 길이 4주 — FR-021의 4~26주 안이고 착수 12주 이하 조건도 만족한다
--   · 구간 전체가 확정 창 W2(2022-02-07~05-01) 안이다
--   · 사람 검수 통과(reviewed = TRUE) — 2026-09-17 오너가 문구를 읽고 승인했다
--   · 해설이 있고, 그 해설은 무슨 일이 있었는지만 적는다(FR-049-A)
--
-- FR-005-A — 사건 발생일보다 2주 이상 앞에서 시작한다. 여기서는 그 규칙을 **창**이 지킨다:
-- W2가 2022-02-07에 시작해 침공(2022-02-24)보다 17일 앞이다. 이 4주 프리셋은 그 창 안에서
-- 침공을 2주차에 두도록 잘랐고, 앞에 조용한 한 주를 남긴다.
--
-- 주차 경계: k주차 종료일 = min(start_on + 7k - 1, end_on).
--   1주차 02-17~02-23 · 2주차 02-24~03-02 · 3주차 03-03~03-09 · 4주차 03-10~03-16
--
-- 적용
--   docker exec -i s15p21e103-postgres-1 psql -U penguinmilk -d penguinmilk \
--     -v ON_ERROR_STOP=1 -f - < infra/replay/w2_preview_preset.sql
--
-- 그 뒤 주차 재무를 채운다: `docker exec s15p21e103-ai-batch-1 python -m backfill.week_metrics --preset-id <id> --apply`
--
-- ⚠️ **넣어도 바로 뜨지는 않는다.** 목록 게이트가 구간의 **모든 거래일**에 완료 기록을
-- 요구한다(FR-020). 제목이 다 안 붙은 날짜가 남아 있으면 그 날이 게이트를 막으므로
-- `backfill.sweep`을 먼저 돌려야 한다. 2026-09-17 적용 시점에 2022-02-21 · 03-04 · 03-14
-- 세 날이 막고 있었다.

\set ON_ERROR_STOP on

BEGIN;

INSERT INTO scenario_preset (title, blurb, start_on, end_on, weeks, commentary, reviewed, reviewed_on) VALUES
(
    '러우전쟁 충격 · 첫 4주',
    '전쟁은 없을 거라던 자리에서 포성이 시작되고, 유가와 원자재가 한꺼번에 튀어오른 4주',
    '2022-02-17', '2022-03-16', 4,
    $$2022년 2월 중순, 러시아군은 우크라이나 국경에 집결해 있었지만 시장은 아직 협상 쪽에 무게를 두고 있었다.
2월 21일 러시아가 돈바스 두 지역의 독립을 승인했고, 2월 24일 새벽 전면 침공이 시작됐다. 그날 브렌트유는
2014년 이후 처음으로 배럴당 100달러를 넘었고 유럽 천연가스와 밀 선물이 함께 급등했다. 2월 26일 서방은
일부 러시아 은행을 SWIFT에서 배제하기로 했고, 3월 첫 주 니켈은 런던금속거래소가 거래를 중단할 만큼
치솟았다. 3월 8일 미국은 러시아산 원유 수입을 금지했다. 3월 16일 연준은 2018년 이후 처음으로 기준금리를
0.25%포인트 올렸다. 이 4주 동안 S&P500은 침공 당일 장중 급락한 뒤 오히려 반등해 2월 중순 수준을
회복했다. 원/달러 환율은 1,190원대에서 1,220원대로 올랐다. 에너지와 방산, 곡물 관련 업종이 크게 올랐고
항공과 소비재가 눌렸다.$$,
    TRUE, CURRENT_DATE
);

COMMIT;

-- 무엇이 들어갔고, 목록 게이트를 통과하는지 함께 본다.
SELECT p.id, p.title, p.start_on, p.end_on, p.weeks, p.reviewed,
       (SELECT count(*) FROM (SELECT DISTINCT cal_date FROM market_calendar
                               WHERE is_trading_day AND cal_date BETWEEN p.start_on AND p.end_on) t) AS 거래일,
       (SELECT count(DISTINCT s.occurred_on) FROM news_day_status s
         WHERE s.occurred_on BETWEEN p.start_on AND p.end_on)                                        AS 채워진날,
       (SELECT count(*) FROM fx_rate f
         WHERE f.as_of >= p.start_on - 1 AND f.as_of < p.end_on + 1)                                 AS 환율
  FROM scenario_preset p
 WHERE p.title = '러우전쟁 충격 · 첫 4주';
