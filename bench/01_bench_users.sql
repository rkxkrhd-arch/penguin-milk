-- 012 성능 측정용 벤치 사용자 (Task 0-1)
--
-- seed/R__*.sql과 달리 TRUNCATE·DELETE를 쓰지 않는다. 기존 seed 위에 덧붙이기만 한다
-- (AGENTS.md 「데이터를 지우거나 고칩니다」). 재실행해도 안전하다 — NOT EXISTS로 막는다.
--
-- 왜 필요한가: seed는 사용자 3명·주문 3건이라 orders 전량 집계가 0ms다. 그 데이터로는
-- 008 FR-021이 말하는 부하가 재현되지 않는다.

INSERT INTO users (google_sub, nickname)
SELECT 'bench-sub-' || i, 'bench' || i
  FROM generate_series(1, 500) AS i
 WHERE NOT EXISTS (SELECT 1 FROM users WHERE nickname = 'bench' || i);

INSERT INTO wallet (user_id, kind, run_id, cash_krw)
SELECT u.id, 'live', NULL, 10000000
  FROM users u
 WHERE u.nickname LIKE 'bench%'
   AND NOT EXISTS (SELECT 1 FROM wallet w WHERE w.user_id = u.id AND w.kind = 'live');

-- 지갑마다 KR 종목 3개. 지갑 id로 종목을 갈라 전원이 같은 종목을 들지 않게 한다 —
-- 전부 같으면 시세 MGET이 1건으로 접혀 측정에서 N+1이 사라진다.
INSERT INTO position (wallet_id, company_id, qty, avg_price_local, avg_fx_rate)
SELECT w.id, c.id, 10, 50000.0000, 1.0000
  FROM wallet w
  JOIN users u ON u.id = w.user_id AND u.nickname LIKE 'bench%'
 CROSS JOIN LATERAL (
       SELECT id FROM company
        WHERE currency = 'KRW'
        ORDER BY ((w.id * 7 + id) % 24)
        LIMIT 3
 ) c
 WHERE w.kind = 'live'
   AND NOT EXISTS (
       SELECT 1 FROM position p WHERE p.wallet_id = w.id AND p.company_id = c.id);
