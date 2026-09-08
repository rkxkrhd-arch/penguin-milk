-- T027 재무 — financial_snapshot 48종목(결손 지표 일부 NULL — 0 금지, 007 FR-021) · financial_fact 소량 · metric_help 7행.
TRUNCATE financial_fact RESTART IDENTITY CASCADE;
TRUNCATE financial_snapshot CASCADE;

-- snapshot: 결정적 파생값. 일부 종목은 지표 결손(NULL) — id % 11 = 0 이면 PER 없음, id % 13 = 0 이면 부채비율 없음.
INSERT INTO financial_snapshot (company_id, per, pbr, revenue_yoy, op_yoy, op_margin, debt_ratio, ocf_sign)
SELECT id,
       CASE WHEN id % 11 = 0 THEN NULL
            WHEN id % 7 = 0  THEN -(5 + id % 20)            -- 적자(음수 PER) — 화면은 `적자`로 다룬다
            ELSE 5 + (id * 3) % 35 END,
       round(0.5 + (id % 40) / 10.0, 4),
       round(((id * 13) % 60 - 20) / 100.0, 6),             -- -0.20 ~ +0.39
       round(((id * 17) % 80 - 30) / 100.0, 6),
       round((3 + (id * 5) % 25) / 100.0, 6),
       CASE WHEN id % 13 = 0 THEN NULL ELSE round((30 + (id * 11) % 170) / 100.0, 6) END,
       CASE WHEN id % 9 = 0 THEN -1 ELSE 1 END
FROM company;

-- fact: 종목당 2행(매출·영업이익, 최근 분기) — 1차 화면 미사용, as-of 대비 원천.
INSERT INTO financial_fact (company_id, metric, fiscal_period, value, disclosed_on)
SELECT id, m.metric, '2026Q2',
       CASE m.metric WHEN 'revenue' THEN (1000 + id * 37) * 1000000::numeric ELSE (80 + id * 11) * 1000000::numeric END,
       current_date - 45
FROM company, (VALUES ('revenue'), ('operating_income')) AS m(metric);

