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
-- T023 목 종목 48 = 업종 6 × (KR 4 + US 4). spec/plan.md §14 유니버스 후보.
-- R__(repeatable): TRUNCATE 후 INSERT — 몇 번 돌아도 같은 상태(멱등, R-10).
TRUNCATE company RESTART IDENTITY CASCADE;

INSERT INTO company (market, code, name, industry, currency) VALUES
-- semiconductor
('KR', '005930', '삼성전자',            'semiconductor', 'KRW'),
('KR', '000660', 'SK하이닉스',          'semiconductor', 'KRW'),
('KR', '000990', 'DB하이텍',            'semiconductor', 'KRW'),
('KR', '042700', '한미반도체',          'semiconductor', 'KRW'),
('US', 'NVDA',   '엔비디아',            'semiconductor', 'USD'),
('US', 'AMD',    'AMD',                 'semiconductor', 'USD'),
('US', 'INTC',   '인텔',                'semiconductor', 'USD'),
('US', 'MU',     '마이크론',            'semiconductor', 'USD'),
-- auto
('KR', '005380', '현대차',              'auto', 'KRW'),
('KR', '000270', '기아',                'auto', 'KRW'),
('KR', '012330', '현대모비스',          'auto', 'KRW'),
('KR', '018880', '한온시스템',          'auto', 'KRW'),
('US', 'TSLA',   '테슬라',              'auto', 'USD'),
('US', 'F',      '포드',                'auto', 'USD'),
('US', 'GM',     '제너럴모터스',        'auto', 'USD'),
('US', 'RIVN',   '리비안',              'auto', 'USD'),
-- oil
('KR', '096770', 'SK이노베이션',        'oil', 'KRW'),
('KR', '010950', 'S-Oil',               'oil', 'KRW'),
('KR', '078930', 'GS',                  'oil', 'KRW'),
('KR', '004090', '한국석유',            'oil', 'KRW'),
('US', 'XOM',    '엑슨모빌',            'oil', 'USD'),
('US', 'CVX',    '셰브론',              'oil', 'USD'),
('US', 'COP',    '코노코필립스',        'oil', 'USD'),
('US', 'OXY',    '옥시덴탈',            'oil', 'USD'),
-- finance
('KR', '105560', 'KB금융',              'finance', 'KRW'),
('KR', '055550', '신한지주',            'finance', 'KRW'),
('KR', '086790', '하나금융지주',        'finance', 'KRW'),
('KR', '316140', '우리금융지주',        'finance', 'KRW'),
('US', 'JPM',    'JP모건',              'finance', 'USD'),
('US', 'BAC',    '뱅크오브아메리카',    'finance', 'USD'),
('US', 'GS',     '골드만삭스',          'finance', 'USD'),
('US', 'MS',     '모건스탠리',          'finance', 'USD'),
-- telecom
('KR', '017670', 'SK텔레콤',            'telecom', 'KRW'),
('KR', '030200', 'KT',                  'telecom', 'KRW'),
('KR', '032640', 'LG유플러스',          'telecom', 'KRW'),
('KR', '402340', 'SK스퀘어',            'telecom', 'KRW'),
('US', 'VZ',     '버라이즌',            'telecom', 'USD'),
('US', 'T',      'AT&T',                'telecom', 'USD'),
('US', 'TMUS',   'T모바일',             'telecom', 'USD'),
('US', 'CMCSA',  '컴캐스트',            'telecom', 'USD'),
-- renewable
('KR', '009830', '한화솔루션',          'renewable', 'KRW'),
('KR', '112610', '씨에스윈드',          'renewable', 'KRW'),
('KR', '336260', '두산퓨얼셀',          'renewable', 'KRW'),
('KR', '322000', 'HD현대에너지솔루션',  'renewable', 'KRW'),
('US', 'ENPH',   '엔페이즈',            'renewable', 'USD'),
('US', 'FSLR',   '퍼스트솔라',          'renewable', 'USD'),
('US', 'RUN',    '선런',                'renewable', 'USD'),
('US', 'PLUG',   '플러그파워',          'renewable', 'USD');
