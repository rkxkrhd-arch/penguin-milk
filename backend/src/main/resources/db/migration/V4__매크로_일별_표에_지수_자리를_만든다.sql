-- 매크로 일별 표에 지수를 넣을 자리를 만든다 (009 FR-004).
--
-- `variable` CHECK이 `rate`·`oil`·`fx`·`gold` 네 값으로 고정되어 있어 S&P500을 넣을 자리가
-- 없다. 2차 채점(FR-044)은 리플레이 구간의 수익률을 벤치마크와 견주는데, 읽을 데이터가
-- 아직 없는 것이 아니라 **담을 자리가 없다.** 그래서 제약을 넓히는 것이 먼저다.
--
-- 표를 새로 만들지 않는다(헌법 V). 지수도 날짜 하나에 값 하나인 시계열이라 `macro_daily`의
-- 모양과 같다. 새 표를 만들면 as-of 조회와 σ₂₀ 계산이 두 벌이 된다.
--
-- **`spx`는 매핑 변수가 아니다.** 간접 매핑은 `sensitivity.csv`에 적힌 (변수, 업종) 쌍만
-- 보므로, 그 파일에 `spx` 줄이 없는 한 이 값은 키워드 게이트에도 확신 계산에도 들어가지
-- 않는다. 채점의 기준선으로만 쓴다.
--
-- 넓히기만 하므로 기존 네 변수의 행은 그대로다. Blue-Green 전환 중에도 안전하다 — 구
-- 버전은 `spx`를 쓰지 않고, 넓어진 제약은 구 버전의 INSERT를 그대로 통과시킨다.
ALTER TABLE macro_daily DROP CONSTRAINT macro_daily_variable_check;
ALTER TABLE macro_daily ADD CONSTRAINT macro_daily_variable_check
    CHECK (variable IN ('rate', 'oil', 'fx', 'gold', 'spx'));
