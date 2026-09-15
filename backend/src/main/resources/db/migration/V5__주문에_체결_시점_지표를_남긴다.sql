-- 주문에 "그때 지표가 얼마였나"를 남긴다 — 체결 시점의 PER·PBR (003 FR-007).
--
-- 종전에는 `saw_fin` 참/거짓 하나였다. 그래서 "지표를 봤다"까지만 남고 "무엇을 보고 샀나"는
-- 남지 않았다. 되짚을 수도 없다 — `financial_snapshot`은 `company_id`가 PK라 종목당 한 행이고
-- `financial_normalize`가 새벽마다 덮어쓴다. 주가가 분자에 든 PER·PBR은 매일 움직이므로
-- 어제 산 주문의 PER을 오늘 조회하면 이미 다른 수다.
--
-- 일곱 지표 중 둘만 남긴다. 나머지 다섯(매출 YoY·영업이익 YoY·영업이익률·부채비율·영업현금흐름
-- 부호)은 공시 때만 바뀌어 주문 시점 값과 조회 시점 값이 같다. 남겨도 같은 수를 두 곳에 두는 것뿐이다.
--
-- 업종 평균은 남기지 않는다. `industry_metric_avg`는 뷰라 과거 값이 없고, 같이 박으면 컬럼이
-- 두 배가 된다. 화면은 이 수를 어떤 평균과도 견주지 않는다 — 시점이 다른 두 수를 나란히
-- 놓지 않기 위해서다. 값만 적고 해석은 읽는 사람에게 맡긴다.
--
-- 열람 전용 테이블을 만들지 않는다(헌법 V). 주문 행 안에 두어 주문과 생사를 같이 하고 조인
-- 없이 함께 읽힌다. 확인율 산식(004 FR-021)은 종전 4컬럼 그대로이며 이 컬럼들은 분자에
-- 끼어들지 않는다.
--
-- `metric_recorded`가 따로 필요한 이유 — NULL의 뜻이 둘이기 때문이다. 지표 자료가 없는
-- 종목은 그때도 NULL이었고(헌법 II — 어떤 경로로도 0을 채우지 않는다), 이 컬럼이 생기기 전
-- 주문도 NULL이다. V3의 `saw_news_topic_ids`는 배열이라 `NULL`과 `{}`로 그 둘을 갈랐지만
-- 숫자 컬럼에는 그럴 자리가 없다. 그래서 "기록했는가"를 따로 둔다. CHECK이 그 뜻을 지킨다 —
-- 기록하지 않은 행에 값이 들어가면 거절한다.
--
-- Blue-Green 전환 중에도 안전하다(README.md "두 버전이 동시에 뜨는 동안"). 컬럼을 더하기만
-- 하고 기본값이 상수라 재작성이 없으며, 구 버전의 INSERT는 `metric_recorded = false`로
-- 통과하고 구 버전은 이 컬럼들을 읽지 않는다.
ALTER TABLE orders
    ADD COLUMN metric_per      NUMERIC(12,4),
    ADD COLUMN metric_pbr      NUMERIC(12,4),
    ADD COLUMN metric_recorded BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE orders
    ADD CONSTRAINT orders_metric_recorded_check
    CHECK (metric_recorded OR (metric_per IS NULL AND metric_pbr IS NULL));
