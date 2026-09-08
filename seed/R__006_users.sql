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
-- T028 목 사용자 3 + 지갑·포지션·주문·라이벌·랭킹 스냅샷. NF-01 테스트 픽스처와 같은 값.
-- penguin1: 미국 종목(NVDA) + 국내(삼성전자) 보유, 주문 3건. penguin2가 penguin3을 라이벌 등록.
TRUNCATE users RESTART IDENTITY CASCADE;

INSERT INTO users (google_sub, nickname) VALUES
('mock-sub-1', 'penguin1'),
('mock-sub-2', 'penguin2'),
('mock-sub-3', 'penguin3');

INSERT INTO wallet (user_id, kind, run_id, cash_krw)
SELECT u.id, 'live', NULL, w.cash
FROM users u
JOIN (VALUES ('penguin1', 4500000), ('penguin2', 10000000), ('penguin3', 8200000)) AS w(nick, cash)
  ON w.nick = u.nickname;

-- 포지션: penguin1 — NVDA 3주 · 삼성전자 20주, penguin3 — 현대차 10주
INSERT INTO position (wallet_id, company_id, qty, avg_price_local, avg_fx_rate)
SELECT w.id, c.id, p.qty, p.avg_price, p.avg_fx
FROM (VALUES
    ('penguin1', 'US', 'NVDA',   3,  180.5000, 1380.0000),
    ('penguin1', 'KR', '005930', 20, 71000.0000, 1.0000),
    ('penguin3', 'KR', '005380', 10, 195000.0000, 1.0000)
) AS p(nick, market, code, qty, avg_price, avg_fx)
JOIN users u ON u.nickname = p.nick
JOIN wallet w ON w.user_id = u.id AND w.kind = 'live'
JOIN company c ON c.market = p.market AND c.code = p.code;

-- 주문 3건 (penguin1) — 확인 정보 4항목(saw_*)은 003 FR-007. scored_at NULL = 채점 대기.
INSERT INTO orders (client_order_id, user_id, wallet_id, company_id, side, qty,
                    price_local, fx_rate, amount_krw, fee_krw, tax_krw, executed_at,
                    saw_news, saw_chart, saw_volume, saw_fin)
SELECT o.coid::uuid, u.id, w.id, c.id, o.side, o.qty, o.price, o.fx, o.amount, o.fee, o.tax,
       now() - (o.days_ago || ' day')::interval,
       o.saw_news, o.saw_chart, o.saw_volume, o.saw_fin
FROM (VALUES
    ('00000000-0000-0000-0000-000000000001', 'US', 'NVDA',   'buy',  3, 180.5000, 1380.0000, 747270, 1120, 0, 20, true,  true,  false, true),
    ('00000000-0000-0000-0000-000000000002', 'KR', '005930', 'buy', 20, 71000.0000, 1.0000, 1420000, 2130, 0, 12, true,  false, true,  false),
    ('00000000-0000-0000-0000-000000000003', 'KR', '005930', 'sell', 5, 73500.0000, 1.0000,  367500,  550, 660, 5, false, true,  true,  true)
) AS o(coid, market, code, side, qty, price, fx, amount, fee, tax, days_ago, saw_news, saw_chart, saw_volume, saw_fin)
JOIN users u ON u.nickname = 'penguin1'
JOIN wallet w ON w.user_id = u.id AND w.kind = 'live'
JOIN company c ON c.market = o.market AND c.code = o.code;

-- 라이벌: penguin2 → penguin3 (탈퇴 연쇄 테스트 픽스처 — US5 WithdrawCascadeIT)
INSERT INTO rival (user_id, rival_user_id)
SELECT a.id, b.id FROM users a, users b
WHERE a.nickname = 'penguin2' AND b.nickname = 'penguin3';

-- 랭킹 스냅샷 1회분 (값은 목 — 실제 갱신은 004/007이 AssetValuationService로)
INSERT INTO ranking_snapshot (user_id, rank, total_asset_krw, check_rate)
SELECT u.id, r.rank, r.total, r.check_rate
FROM (VALUES ('penguin1', 1, 10250000, 0.7500), ('penguin3', 2, 10150000, NULL), ('penguin2', 3, 10000000, NULL)) AS r(nick, rank, total, check_rate)
JOIN users u ON u.nickname = r.nick;
