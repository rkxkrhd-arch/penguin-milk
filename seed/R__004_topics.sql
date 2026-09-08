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
-- T026 목 토픽·키워드 — 006 검색·005 지구본이 007 없이 개발을 시작할 수 있게 하는 데이터.
-- cluster_id는 결정적(mock-{국가}-{업종}-{n}). term_jamo는 contracts/jamo-decomposition.md 규칙으로 미리 계산.
TRUNCATE topic RESTART IDENTITY CASCADE;
TRUNCATE keyword RESTART IDENTITY CASCADE;
TRUNCATE keyword_blacklist CASCADE;

-- ── keyword (자모는 계약 규칙으로 손계산 — JamoTest 벡터와 같은 규칙) ──
INSERT INTO keyword (term, lang, term_jamo, first_seen_on, doc_freq) VALUES
('반도체',     'ko', 'ㅂㅏㄴㄷㅗㅊㅔ',            current_date - 200, 120),
('금리',       'ko', 'ㄱㅡㅁㄹㅣ',                current_date - 300, 210),
('환율',       'ko', 'ㅎㅘㄴㅇㅠㄹ',              current_date - 300, 90),
('전기차',     'ko', 'ㅈㅓㄴㄱㅣㅊㅏ',            current_date - 180, 75),
('유가',       'ko', 'ㅇㅠㄱㅏ',                  current_date - 250, 60),
('배당',       'ko', 'ㅂㅐㄷㅏㅇ',                current_date - 150, 40),
('통신',       'ko', 'ㅌㅗㅇㅅㅣㄴ',              current_date - 220, 35),
('태양광',     'ko', 'ㅌㅐㅇㅑㅇㄱㅘㅇ',          current_date - 160, 30),
('수출',       'ko', 'ㅅㅜㅊㅜㄹ',                current_date - 140, 55),
('규제',       'ko', 'ㄱㅠㅈㅔ',                  current_date - 130, 45),
('실적',       'ko', 'ㅅㅣㄹㅈㅓㄱ',              current_date - 120, 85),
('관세',       'ko', 'ㄱㅘㄴㅅㅔ',                current_date - 10,  12),
('인공지능',   'ko', 'ㅇㅣㄴㄱㅗㅇㅈㅣㄴㅡㅇ',    current_date - 90,  70),
('삼성전자',   'ko', 'ㅅㅏㅁㅅㅓㅇㅈㅓㄴㅈㅏ',    current_date - 300, 150),
('엔비디아',   'ko', 'ㅇㅔㄴㅂㅣㄷㅣㅇㅏ',        current_date - 200, 95),
('Fed',        'en', NULL,                         current_date - 300, 180),
('semiconductor', 'en', NULL,                      current_date - 250, 110),
('tariff',     'en', NULL,                         current_date - 15,  20),
('EV',         'en', NULL,                         current_date - 170, 65),
('earnings',   'en', NULL,                         current_date - 120, 100);

-- ── keyword_alias (소문자 정규화 저장. 별칭 → 키워드 또는 종목, 006 FR-016) ──
INSERT INTO keyword_alias (alias, keyword_id, company_id) VALUES
('fed',            (SELECT id FROM keyword WHERE term = '금리' AND lang = 'ko'), NULL),
('연준',           (SELECT id FROM keyword WHERE term = '금리' AND lang = 'ko'), NULL),
('semiconductor',  (SELECT id FROM keyword WHERE term = '반도체' AND lang = 'ko'), NULL),
('칩',             (SELECT id FROM keyword WHERE term = '반도체' AND lang = 'ko'), NULL),
('nvda',           NULL, (SELECT id FROM company WHERE market = 'US' AND code = 'NVDA')),
('엔비디아',       NULL, (SELECT id FROM company WHERE market = 'US' AND code = 'NVDA')),
('삼전',           NULL, (SELECT id FROM company WHERE market = 'KR' AND code = '005930')),
('tsla',           NULL, (SELECT id FROM company WHERE market = 'US' AND code = 'TSLA'));

-- ── topic 30건: 5개국 × 업종 6 — 라벨 있는 24 + 라벨 없는 6(저장되되 미노출) ──
-- CHECK: 라벨 4필드 전부 NULL 또는 전부 NOT NULL, (title IS NULL) = (generated_at IS NULL)
INSERT INTO topic (cluster_id, country_code, occurred_on, industry, direction, impact, confidence,
                   title, summary, prompt_version, generated_at) VALUES
('mock-kr-semi-1', 'kr', current_date - 3,  'semiconductor', 'up',    'direct',   0.920, '반도체 수출 회복세', 'HBM 수요 확대에 따른 수출 반등 흐름.', 'v1', now()),
('mock-kr-semi-2', 'kr', current_date - 21, 'semiconductor', 'down',  'indirect', 0.610, '메모리 단가 하락 우려', '재고 조정 국면 진입 관측.', 'v1', now()),
('mock-kr-auto-1', 'kr', current_date - 5,  'auto',          'up',    'direct',   0.870, '전기차 보조금 확대', '보조금 정책 변화로 판매 기대.', 'v1', now()),
('mock-kr-fin-1',  'kr', current_date - 8,  'finance',       'mixed', 'indirect', 0.550, '기준금리 동결', '금리 동결에 은행 수익성 전망 엇갈림.', 'v1', now()),
('mock-kr-tel-1',  'kr', current_date - 12, 'telecom',       'up',    'direct',   0.700, '통신비 규제 완화', NULL, 'v1', now()),
('mock-kr-none-1', 'kr', current_date - 6,  NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
('mock-us-semi-1', 'us', current_date - 2,  'semiconductor', 'up',    'direct',   0.950, 'AI 칩 수요 급증', '데이터센터 투자 확대가 칩 수요를 끌어올림.', 'v1', now()),
('mock-us-semi-2', 'us', current_date - 15, 'semiconductor', 'down',  'direct',   0.780, '반도체 관세 검토', '수입 반도체 관세 부과 검토 보도.', 'v1', now()),
('mock-us-auto-1', 'us', current_date - 4,  'auto',          'down',  'direct',   0.820, '전기차 판매 둔화', 'EV 수요 둔화로 감산 계획.', 'v1', now()),
('mock-us-oil-1',  'us', current_date - 9,  'oil',           'up',    'direct',   0.760, '유가 반등', '감산 연장 합의로 유가 상승.', 'v1', now()),
('mock-us-fin-1',  'us', current_date - 11, 'finance',       'up',    'indirect', 0.640, 'Fed 금리 인하 기대', '완화 기조 신호에 금융주 강세.', 'v1', now()),
('mock-us-none-1', 'us', current_date - 7,  NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
('mock-cn-semi-1', 'cn', current_date - 6,  'semiconductor', 'mixed', 'indirect', 0.520, '중국 반도체 자급 확대', '자국 파운드리 투자 확대.', 'v1', now()),
('mock-cn-auto-1', 'cn', current_date - 10, 'auto',          'up',    'direct',   0.710, '중국 전기차 수출 증가', 'EV 수출 물량 사상 최대.', 'v1', now()),
('mock-cn-ren-1',  'cn', current_date - 14, 'renewable',     'up',    'direct',   0.690, '태양광 설비 증설', NULL, 'v1', now()),
('mock-cn-tel-1',  'cn', current_date - 18, 'telecom',       'mixed', 'indirect', 0.500, '통신장비 규제 논의', NULL, 'v1', now()),
('mock-cn-none-1', 'cn', current_date - 13, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
('mock-jp-semi-1', 'jp', current_date - 5,  'semiconductor', 'up',    'indirect', 0.600, '일본 소재 수출 확대', '반도체 소재 수출 규제 완화.', 'v1', now()),
('mock-jp-auto-1', 'jp', current_date - 16, 'auto',          'down',  'direct',   0.730, '엔화 강세에 수출 부담', NULL, 'v1', now()),
('mock-jp-fin-1',  'jp', current_date - 20, 'finance',       'mixed', 'indirect', 0.540, '일본은행 정책 전환 관측', NULL, 'v1', now()),
('mock-jp-none-1', 'jp', current_date - 9,  NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
('mock-de-auto-1', 'de', current_date - 4,  'auto',          'down',  'direct',   0.800, '독일 자동차 감산', '수요 부진으로 생산 축소.', 'v1', now()),
('mock-de-ren-1',  'de', current_date - 12, 'renewable',     'up',    'direct',   0.750, '풍력 발전 확대', '해상풍력 프로젝트 승인.', 'v1', now()),
('mock-de-fin-1',  'de', current_date - 22, 'finance',       'mixed', 'indirect', 0.510, 'ECB 금리 전망 엇갈림', NULL, 'v1', now()),
('mock-de-none-1', 'de', current_date - 8,  NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
('mock-kr-oil-1',  'kr', current_date - 25, 'oil',           'mixed', 'indirect', 0.530, '정제마진 변동', NULL, 'v1', now()),
('mock-kr-ren-1',  'kr', current_date - 30, 'renewable',     'up',    'direct',   0.680, '재생에너지 입찰 확대', NULL, 'v1', now()),
('mock-us-tel-1',  'us', current_date - 28, 'telecom',       'down',  'indirect', 0.560, '통신 설비투자 축소', NULL, 'v1', now()),
('mock-jp-tel-1',  'jp', current_date - 35, 'telecom',       'up',    'indirect', 0.500, '일본 통신 요금 개편', NULL, 'v1', now()),
('mock-de-none-2', 'de', current_date - 40, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
-- ── 오늘(current_date - 2) — 여러 나라·여러 업종 ─────────────────────────────────
-- **`NewsDateResolver`가 고르는 날짜에 토픽이 하나뿐이면 첫 화면이 텅 빈다.** 예전에는
-- `mock-us-semi-1` 한 건만 이 날짜였고, 그 결과 지구본은 미국만 1건이고 브리핑 패널은 한 장,
-- `/api/news/headlines`는 순위를 매길 것이 없어 <b>정렬 테스트가 통과만 하고 아무것도 지키지
-- 못했다</b>(비교할 행이 둘 미만이라 조기 반환).
-- 기존 행의 날짜는 건드리지 않는다 — 002 차트 핀·006 기간 필터가 그 분포에 기대고 있다.
-- `semiconductor`가 us·cn 두 나라에 걸치는 것이 의도다: 국가를 넘나드는 목록에서 같은 업종이
-- 두 번 나올 수 있어야 "업종당 1건은 브리핑 패널만의 규칙"이 검증된다.
('mock-kr-auto-2', 'kr', current_date - 2,  'auto',          'up',    'direct',   0.880, '배터리 합작공장 발표', '완성차·배터리 합작 투자 발표.', 'v1', now()),
('mock-us-oil-2',  'us', current_date - 2,  'oil',           'down',  'indirect', 0.700, '유가 하락 전환', '수요 둔화 전망에 유가 반락.', 'v1', now()),
('mock-cn-semi-3', 'cn', current_date - 2,  'semiconductor', 'down',  'direct',   0.660, '중국 장비 수입 급감', '수출 통제 여파로 장비 반입 축소.', 'v1', now()),
('mock-jp-fin-2',  'jp', current_date - 2,  'finance',       'up',    'indirect', 0.580, '일본 증시 최고치', '외국인 순매수에 지수 상승.', 'v1', now()),
('mock-de-ren-2',  'de', current_date - 2,  'renewable',     'up',    'direct',   0.740, '수소 프로젝트 승인', '대형 수소 생산 설비 인허가.', 'v1', now()),
('mock-de-auto-2', 'de', current_date - 2,  'auto',          'mixed', 'indirect', 0.620, '독일 완성차 노사 합의', '임금 협상 타결로 생산 정상화.', 'v1', now()),
('mock-kr-fin-2',  'kr', current_date - 2,  'finance',       'mixed', 'indirect', 0.570, '은행 대손충당금 확대', '건전성 관리 강화 기조.', 'v1', now());

-- ── topic_company (직접 영향 종목 — 라벨 있는 토픽에만) ──
INSERT INTO topic_company (topic_id, company_id, occurred_on)
SELECT t.id, c.id, t.occurred_on
FROM topic t
JOIN company c ON (
    (t.cluster_id = 'mock-kr-semi-1' AND c.code IN ('005930', '000660')) OR
    (t.cluster_id = 'mock-kr-semi-2' AND c.code IN ('000660')) OR
    (t.cluster_id = 'mock-kr-auto-1' AND c.code IN ('005380', '000270')) OR
    (t.cluster_id = 'mock-kr-fin-1'  AND c.code IN ('105560', '055550')) OR
    (t.cluster_id = 'mock-us-semi-1' AND c.code IN ('NVDA', 'AMD')) OR
    (t.cluster_id = 'mock-us-semi-2' AND c.code IN ('NVDA', 'MU', 'INTC')) OR
    (t.cluster_id = 'mock-us-auto-1' AND c.code IN ('TSLA', 'RIVN')) OR
    (t.cluster_id = 'mock-us-oil-1'  AND c.code IN ('XOM', 'CVX')) OR
    (t.cluster_id = 'mock-us-fin-1'  AND c.code IN ('JPM', 'GS') AND c.market = 'US') OR
    (t.cluster_id = 'mock-de-auto-1' AND c.code IN ('TSLA')) OR
    (t.cluster_id = 'mock-cn-ren-1'  AND c.code IN ('FSLR', 'ENPH'))
);

-- ── topic_article (본문 없음 — 제목·매체·발행국·시각·URL만) ──
INSERT INTO topic_article (topic_id, article_key, title, source, source_country, published_at, tone, url)
SELECT t.id,
       'https://news.example.com/' || t.cluster_id || '/' || n,
       t.cluster_id || ' 관련 기사 ' || n,
       CASE (t.id + n) % 4 WHEN 0 THEN '연합뉴스' WHEN 1 THEN 'Reuters' WHEN 2 THEN 'Bloomberg' ELSE '한국경제' END,
       CASE (t.id + n) % 3 WHEN 0 THEN t.country_code ELSE (CASE WHEN t.country_code = 'kr' THEN 'us' ELSE 'kr' END) END,
       (t.occurred_on || ' 08:30')::timestamp AT TIME ZONE 'Asia/Seoul' + (n || ' hour')::interval,
       ((t.id * 7 + n * 13) % 200 - 100) / 100.0,
       'https://news.example.com/' || t.cluster_id || '/' || n
-- **토픽마다 기사 수가 다르다** — 2~8건. `/api/news/headlines`가 기사 수로 정렬하는데
-- 전부 같은 수면 그 정렬이 화면에서도 테스트에서도 확인되지 않는다(정렬을 뒤집어도 통과한다).
-- `t.id`에서 뽑으므로 재실행해도 같은 값이고, 서로 소인 7로 나눠 업종·국가와 상관이 지지 않는다.
FROM topic t, generate_series(1, 8) AS n
WHERE (t.title IS NOT NULL AND n <= 2 + (t.id * 3) % 7)
   OR (t.title IS NULL AND n <= 2);   -- 라벨 없는 군집도 기사 2건은 가진다

-- ── topic_keyword (c-TF-IDF 상위 — 목은 3~4개만) ──
INSERT INTO topic_keyword (topic_id, keyword_id, weight)
SELECT t.id, k.id, w.weight
FROM topic t
JOIN LATERAL (VALUES
    ('mock-kr-semi-1', '반도체', 0.91), ('mock-kr-semi-1', '수출', 0.62), ('mock-kr-semi-1', '삼성전자', 0.55),
    ('mock-kr-semi-2', '반도체', 0.88), ('mock-kr-semi-2', '실적', 0.51),
    ('mock-kr-auto-1', '전기차', 0.90), ('mock-kr-auto-1', '규제', 0.40),
    ('mock-kr-fin-1',  '금리', 0.93),  ('mock-kr-fin-1',  '배당', 0.45),
    ('mock-us-semi-1', '인공지능', 0.94), ('mock-us-semi-1', '반도체', 0.77), ('mock-us-semi-1', '엔비디아', 0.71),
    ('mock-us-semi-2', '관세', 0.89), ('mock-us-semi-2', '반도체', 0.74), ('mock-us-semi-2', 'tariff', 0.70),
    ('mock-us-auto-1', '전기차', 0.86), ('mock-us-auto-1', 'EV', 0.66),
    ('mock-us-oil-1',  '유가', 0.92),
    ('mock-us-fin-1',  'Fed', 0.95), ('mock-us-fin-1', '금리', 0.83),
    ('mock-cn-semi-1', '반도체', 0.80), ('mock-cn-semi-1', 'semiconductor', 0.60),
    ('mock-cn-auto-1', '전기차', 0.84), ('mock-cn-auto-1', '수출', 0.58),
    ('mock-cn-ren-1',  '태양광', 0.90),
    -- mock-jp-semi-1에는 '반도체'를 일부러 넣지 않는다(006 US1-8 · SC-002).
    -- 대표 키워드는 군집 간 변별력 기준이라 반도체 뉴스가 많은 날 '반도체'가 상위에서 빠진다
    -- (006 clarify 2026-08-28). 그런 토픽도 업종=semiconductor로 검색에 잡혀야 하는데,
    -- 여섯 반도체 토픽이 전부 '반도체' 키워드를 가지면 업종 경로를 지워도 결과가 같아 검사에
    -- 이빨이 없다. 이 한 건이 업종 매칭을 독립적으로 검증 가능하게 만든다.
    -- 제목('일본 소재 수출 확대')에도 '반도체'가 없어 제목 매칭으로도 잡히지 않는다.
    ('mock-jp-semi-1', '규제', 0.50),
    ('mock-jp-auto-1', '환율', 0.65),
    ('mock-de-ren-1',  '태양광', 0.55),
    ('mock-de-fin-1',  '금리', 0.75),
    -- ── 오늘(current_date - 2)에 더한 토픽들 ──
    -- ⚠️ **`mock-cn-semi-3`에 `반도체`를 반드시 준다.** 위 `mock-jp-semi-1` 주석이 근거다 —
    -- 키워드 없는 반도체 토픽이 <b>둘</b>이 되면 `SearchMatchingIT`의 오타 검사가 깨진다.
    -- 그 검사는 "키워드로만 잡히는 토픽" 집합을 예외 <b>한 건</b>으로 세어 두고 있다.
    -- ⚠️ **하나씩만 준다.** 두 개를 주면 "두 단어를 다 가진 토픽" 집합이 늘어나 006 정렬
    -- 검사가 깨진다(`SearchSortIT` — `mock-kr-semi-1`만 `반도체`+`수출`을 갖는다는 전제).
    -- 실제로 `mock-cn-semi-3`에 `수출`을 함께 줬다가 그 검사가 빨개졌다.
    ('mock-cn-semi-3', '반도체', 0.82),
    ('mock-kr-auto-2', '전기차', 0.87),
    ('mock-us-oil-2',  '유가', 0.90),
    ('mock-jp-fin-2',  '금리', 0.61),
    ('mock-de-ren-2',  '태양광', 0.48),
    ('mock-de-auto-2', '전기차', 0.58),
    ('mock-kr-fin-2',  '배당', 0.44)
) AS w(cluster_id, term, weight) ON w.cluster_id = t.cluster_id
JOIN keyword k ON k.term = w.term;

-- ── keyword_related (공출현 — 배치마다 재계산되는 값의 목) ──
INSERT INTO keyword_related (keyword_id, related_keyword_id, score, rank)
SELECT a.id, b.id, r.score, r.rank
FROM (VALUES
    ('반도체', '인공지능', 0.82, 1), ('반도체', '수출', 0.75, 2), ('반도체', '관세', 0.60, 3), ('반도체', '삼성전자', 0.58, 4),
    ('금리', 'Fed', 0.88, 1), ('금리', '환율', 0.70, 2), ('금리', '배당', 0.45, 3),
    ('전기차', 'EV', 0.85, 1), ('전기차', '규제', 0.55, 2),
    ('관세', '수출', 0.72, 1), ('관세', '반도체', 0.60, 2),
    ('유가', '환율', 0.50, 1),
    ('인공지능', '엔비디아', 0.80, 1), ('인공지능', '반도체', 0.78, 2)
) AS r(term_a, term_b, score, rank)
JOIN keyword a ON a.term = r.term_a
JOIN keyword b ON b.term = r.term_b;

-- ── keyword_daily 90일 — 결정적. '관세'는 0건 → 최근 급증(006 FR-009 급증 제안 시나리오) ──
INSERT INTO keyword_daily (keyword_id, obs_date, doc_count, spike_ratio)
SELECT k.id,
       d::date,
       CASE
           WHEN k.term = '관세' THEN CASE WHEN d::date >= current_date - 7 THEN 8 + (extract(day FROM d)::int % 5) ELSE 0 END
           ELSE (k.id * 3 + extract(day FROM d)::int * 7) % 12 + 1
       END,
       CASE WHEN k.term = '관세' AND d::date >= current_date - 7 THEN 9.9999 END
FROM keyword k,
     generate_series(current_date - 89, current_date, interval '1 day') AS d
WHERE k.lang = 'ko';

-- ── keyword_blacklist 3행 (사람이 쓴다 — 목) ──
INSERT INTO keyword_blacklist (term, reason) VALUES
('오늘', '불용어 — 날짜 부사'),
('속보', '기사 형식어 — 주제 아님'),
('사진', '멀티미디어 캡션 잔재');
