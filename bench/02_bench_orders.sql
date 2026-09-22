-- 012 성능 측정용 벤치 주문 (Task 0-1)
--
-- 사용자당 :per_user 건을 **추가**한다. 지우지 않는다(AGENTS.md 「데이터를 지우거나 고칩니다」).
-- 부하 곡선은 "지우고 다시 넣기"가 아니라 이 파일을 여러 번 불러 "쌓아 올리기"로 만든다.
--
--   psql -v per_user=20  → +1만 건  (누적 1만)
--   psql -v per_user=80  → +4만 건  (누적 5만)
--   psql -v per_user=100 → +5만 건  (누적 10만)
--   psql -v per_user=800 → +40만 건 (누적 50만)
--
-- executed_at을 분 단위로 흩어 idx_order_user(user_id, executed_at DESC)가 의미를 갖게 한다.
-- saw_* 네 값은 n의 배수 조건으로 갈라 확인율이 사용자마다 다르게 나오도록 한다 —
-- 전부 같으면 캐시 전후 비교에서 값이 틀려도 눈에 띄지 않는다.

INSERT INTO orders (client_order_id, user_id, wallet_id, company_id, side, qty,
                    price_local, fx_rate, amount_krw, fee_krw, tax_krw, executed_at,
                    saw_news, saw_chart, saw_volume, saw_fin)
SELECT gen_random_uuid(), u.id, w.id, p.company_id, 'buy', 1,
       50000.0000, 1.0000, 50000, 75, 0,
       now() - ((n * 13) || ' minute')::interval,
       (n + u.id) % 2 = 0, (n + u.id) % 3 = 0, (n + u.id) % 5 = 0, (n + u.id) % 7 = 0
  FROM users u
  JOIN wallet w ON w.user_id = u.id AND w.kind = 'live'
  JOIN LATERAL (SELECT company_id FROM position WHERE wallet_id = w.id LIMIT 1) p ON true
 CROSS JOIN generate_series(1, :per_user) AS n
 WHERE u.nickname LIKE 'bench%';
