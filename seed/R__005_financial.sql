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
-- T027 재무 — financial_snapshot 48종목(결손 지표 일부 NULL — 0 금지, 007 FR-021) · financial_fact 소량 · metric_help 7행.
TRUNCATE financial_fact RESTART IDENTITY CASCADE;
TRUNCATE financial_snapshot CASCADE;
TRUNCATE metric_help CASCADE;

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

-- metric_help 7행 — 사람이 쓴 고정 문구. caveat("다만") 생략 금지(헌법 II).
INSERT INTO metric_help (metric, what_is, what_to_look, caveat) VALUES
('per', '주가를 주당순이익으로 나눈 값 — 이익 대비 주가가 몇 배인지', '같은 업종 평균과 비교해 높낮이를 본다',
 '다만 이익이 일시적으로 줄면 PER이 커져 보이고, 적자 기업은 계산 자체가 안 된다'),
('pbr', '주가를 주당순자산으로 나눈 값 — 장부가 대비 주가 수준', '1배 아래면 장부가보다 싸게 거래된다는 뜻',
 '다만 자산의 질(현금인지 재고인지)에 따라 같은 PBR도 의미가 다르다'),
('revenue_yoy', '매출이 1년 전 같은 기간보다 얼마나 늘었는지', '성장 추세가 이어지는지 분기별로 본다',
 '다만 일회성 매출이 섞이면 실제 성장세보다 커 보일 수 있다'),
('op_yoy', '영업이익이 1년 전보다 얼마나 늘었는지', '매출 성장과 함께 이익도 따라오는지 본다',
 '다만 기저효과(작년이 유독 나빴던 경우)로 증가율이 부풀 수 있다'),
('op_margin', '매출 중 영업이익이 차지하는 비율', '업종 평균 대비 수익성이 좋은지 본다',
 '다만 업종마다 정상 범위가 크게 달라 업종 밖 비교는 의미가 없다'),
('debt_ratio', '자본 대비 부채의 비율', '갑자기 커지는 추세인지 본다',
 '다만 금융업은 구조적으로 높아 제조업 기준으로 읽으면 안 된다'),
('ocf_sign', '영업활동으로 실제 현금이 들어왔는지(+) 나갔는지(-)', '이익이 나는데 현금이 계속 나가면 주의',
 '다만 성장 투자기에는 일시적으로 음수일 수 있다');
