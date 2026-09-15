-- 국가 × 날짜마다 뉴스 백필이 끝났는지를 남긴다 (009 FR-008, plan §Phase 0 R7 · tasks T011).
--
-- 지금은 "어디까지 채웠는가"를 토픽이 있는지로 판정한다. 그러면 **백필이 끝났는데 토픽이
-- 0건인 날과 아직 안 채운 날이 똑같이 빠진다.** pm 실측(2026-09-14)이 그 상태다.
--
--   토픽이 있는 날짜  38일, 2026-06-17 ~ 2026-09-14
--   빠진 구간        2026-07-04 ~ 08-03 (31일) · 2026-08-05 ~ 08-08 (4일)
--
-- 두 구간이 수집을 안 한 날인지 토픽이 없던 날인지 알 수 없고, 그 상태로는 009 SC-005의
-- "토픽 0건인 날에 미생성 문구가 뜬 사례 0건"을 판정하지 못한다.
--
-- 행이 있으면 끝난 날, 없으면 아직 안 채운 날이다. `topic_count = 0`이 "그날 뉴스가 없었다"다.
-- 범위가 아니라 날짜별 행인 이유는 확정 창 셋 사이가 비어 있기 때문이다 — min·max 두 값만
-- 남기면 2020년과 2026년 사이의 빈 구간이 채워진 것처럼 보인다.
--
-- 단위가 국가 × 날짜인 이유는 1일치 E2E에서 국가마다 산출이 크게 달랐기 때문이다
-- (us 토픽 188행 · jp 19행). 날짜 하나로 두면 "일부 국가만 끝난 날"을 표현하지 못한다.
--
-- `source`는 **마지막으로 이 날짜를 끝낸 체인**이다. 백필이 채운 날을 새벽 체인이 다시 돌면
-- `daily`로 바뀐다. 처음 누가 채웠는지가 아니라 지금 이 행이 어디에서 왔는지를 적는다.
--
-- Blue-Green 전환 중에도 안전하다(README.md "두 버전이 동시에 뜨는 동안"). 표를 새로 만들기만
-- 하고 기존 표를 건드리지 않으므로 구 버전은 이 표를 모르는 채로 그대로 돈다.
CREATE TABLE news_day_status (
    country_code  CHAR(2)     NOT NULL CHECK (country_code IN ('kr', 'us', 'cn', 'jp', 'de')),
    occurred_on   DATE        NOT NULL,
    topic_count   INT         NOT NULL CHECK (topic_count >= 0),
    completed_at  TIMESTAMPTZ NOT NULL,
    source        TEXT        NOT NULL CHECK (source IN ('daily', 'backfill')),
    PRIMARY KEY (country_code, occurred_on)
);

CREATE INDEX idx_news_day_status_date ON news_day_status (occurred_on);
