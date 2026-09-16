-- 확정 창 W1에서 4주만 잘라 낸 프리셋 — pm에서 과거 모의투자를 실제로 돌려 보기 위한 것이다.
--
-- ⚠️ 이 파일은 **사람이 검수한 뒤** 손으로 적용한다. 마이그레이션도 seed도 아니다.
--   · 마이그레이션에 넣지 않는 이유: 프리셋은 운영 데이터이고 검수 상태가 바뀐다.
--   · seed/R__*.sql에 넣지 않는 이유: 그 파일들은 내용이 바뀌면 TRUNCATE가 다시 돈다(AGENTS.md).
--
-- **왜 12주짜리 W1을 그대로 쓰지 않는가.** W1 전체(2020-02-03~04-26)는 백필이 아직 끝나지 않았다.
-- 목록 게이트는 구간의 모든 거래일에 완료 기록을 요구하므로(FR-020) 끝나기 전에는 목록에 오르지
-- 않는다. 2026-09-16 실측으로 2020-02-17 ~ 03-15가 먼저 닫히는 4주라, 그 구간을 프리셋으로 만든다.
-- 12주 프리셋은 `scenario_presets.sql`에 그대로 두고, 백필이 끝나면 그쪽을 넣는다.
--
-- SC-006 네 조건을 여기서 확인한다.
--   · 길이 4주 — FR-021의 4~26주 안이고 착수 12주 이하 조건도 만족한다
--   · 구간 전체가 확정 창 W1(2020-02-03~04-26) 안이다
--   · 사람 검수 통과(reviewed = TRUE)
--   · 해설이 있고, 그 해설은 무슨 일이 있었는지만 적는다(FR-049-A)
--
-- FR-005-A — 사건 발생일보다 2주 이상 앞에서 시작한다. WHO 팬데믹 선언(2020-03-11)보다 23일 앞이다.
--
-- 주차 경계: k주차 종료일 = min(start_on + 7k - 1, end_on).
--   1주차 02-17~02-23 · 2주차 02-24~03-01 · 3주차 03-02~03-08 · 4주차 03-09~03-15
--
-- 적용
--   docker exec -i s15p21e103-postgres-1 psql -U penguinmilk -d penguinmilk \
--     -v ON_ERROR_STOP=1 -f - < infra/replay/w1_preview_preset.sql
--
-- 그 뒤 주차 재무를 채운다: `cd ai && python -m backfill.week_metrics --preset-id <id> --apply`
-- (007 T081이 닫혀 financial_fact가 차 있어야 값이 들어간다. 그 전에는 재무 칸이 비어 보인다.)

\set ON_ERROR_STOP on

BEGIN;

INSERT INTO scenario_preset (title, blurb, start_on, end_on, weeks, commentary, reviewed, reviewed_on) VALUES
(
    '코로나 침체 · 첫 4주',
    '전염병이 지역 뉴스에서 세계 뉴스가 되고, 미국 증시가 사상 최고치에서 무너지기 시작한 4주',
    '2020-02-17', '2020-03-15', 4,
    $$2020년 2월 중순, 코로나19는 아직 중국 우한과 크루즈선 소식이었다. 미국 증시는 2월 19일 사상 최고치를 찍었다.
2월 마지막 주부터 이탈리아와 한국의 확진자가 급증하면서 주가가 미끄러지기 시작했고, 그 주에 S&P500은
2008년 이후 가장 큰 주간 하락을 기록했다. 3월 3일 연준은 정례회의가 아닌 자리에서 기준금리를 0.5%포인트
내렸지만 주가는 오히려 더 떨어졌다. 3월 9일과 12일에는 뉴욕 증시가 개장 직후 거래를 멈추는 서킷브레이커가
발동했다. 같은 날 사우디아라비아와 러시아의 증산 경쟁으로 유가가 하루에 20% 넘게 빠졌다.
3월 11일 WHO가 팬데믹을 선언했고, 미국은 유럽발 입국을 제한했다. 3월 15일 연준은 기준금리를 0% 근처로
내렸다. 이 4주 동안 S&P500은 2월 고점에서 약 20% 떨어졌다. 원/달러 환율은 1,180원대에서 1,220원대로
올랐다. 항공과 에너지, 여행 관련 업종이 가장 크게 흔들렸고 반도체는 상대적으로 덜 빠졌다.$$,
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
 WHERE p.title = '코로나 침체 · 첫 4주';
