# Research: 과거 뉴스 열람과 과거 모의투자 (009-past-replay)

**Date**: 2026-09-14 | **Spec**: [spec.md](spec.md) | **Plan**: [plan.md](plan.md)

스펙이 plan으로 넘긴 결정과, 스펙 Assumptions가 "1차가 열어 두었다"고 적은 여덟 가지를 코드에서
확인한 결과를 여기서 닫는다. 형식: 결정 / 근거 / 기각 대안.

**확인 결과**: 여덟 가지 중 여섯은 코드가 스펙대로였고 **둘은 달랐다**. 다른 둘은 R9와 R10이 다시
판단한다. 스펙에 없던 함정 다섯 개는 R2·R5·R10·R12·R13에 들어갔다.

| 스펙 Assumptions의 주장 | 코드 확인 |
| --- | --- |
| 뉴스 날짜 단일 원천 | **맞다** — `topic/NewsDateResolver.java:36` `resolve()`, 소비처 4곳. 주석 `:19`가 "2차 as-of가 붙으면 고칠 곳도 여기 하나"라고 예고까지 해 뒀다 |
| 구간 인자를 받는 관련 뉴스 조회 | **맞다(리포지토리 한정)** — `company/CompanyTopicRepository.java:85` `findRelated(id, from, to, max)`. 다만 HTTP는 `1M/3M/6M/1Y` 상대 코드만 받고 `to`가 차트 마지막 봉이나 `LocalDate.now()`에 묶여 있다(`company/CompanyTopicService.java:85-95`) |
| 트리거와 분리된 채점 엔진 | **분리는 맞다** — `scoring/T1ScoringTrigger.java:37`이 `scoreT1()` 한 줄만 부른다. 그러나 R10을 본다 |
| 시점 인자를 열어 둔 환율 함수 | **맞다(시그니처만)** — `fx/FxGate.java:13` `getUsdKrwRate(@Nullable Instant at)`. 구현이 `at`을 한 번도 안 쓰고(`fx/RedisFxGate.java:64-87`), 그 사실을 테스트가 굳혀 놨다(`fx/FxGateTest.java:168` `atArgumentIsIgnored`) |
| 지갑 종류와 회차 식별자 | **맞다** — `wallet/Wallet.java:27-31`, `V1__baseline.sql:36-40`. `UNIQUE NULLS NOT DISTINCT (user_id, kind, run_id)`라 회차마다 지갑이 생긴다. **스키마 변경 없음** |
| 조회를 모은 리포지토리 계층 | **맞다** — 컨트롤러·서비스의 직접 쿼리 0건. `arch/ConstitutionArchTest.java:30-37`이 강제한다 |
| 재개 가능한 백필 | **맞다** — `_SUCCESS` 마커(`ai/common/partition_io.py:48`), 판정 `ai/batch/run.py:234`. 상태 테이블이 없어 진실이 한 곳뿐이다 |
| 공시일 인덱스와 기준 시점 팩트 선택기 | **반만 맞다** — 인덱스는 있다(`V1__baseline.sql:234` `idx_fact_disclosed`). 기준 시점 선택기는 **Python에만** 있다(`ai/collector/financial.py:132·140·150`, `disclosed_on <= as_of`). 백엔드는 `financial_snapshot`(종목당 1행)만 읽고 as-of 인자가 없다 |

---

## R1. 확정 구간 — 코드에 박지 않는다. 지금 예산으로는 약 10개월

- **결정**: 구간 길이를 상수로 두지 않는다. 화면과 API는 전부 R6의 커버리지 기록만 읽는다.
  스펙 §12-1의 미결정(토픽당 실사용 크레딧, 제목 생성 대상, 추가 키)이 정해지면 **기록의 값만
  달라지고 코드는 그대로**다.
- **지금 예산으로 살 수 있는 길이(추정)**: 기본 모델이 `gemini-2.5-flash-lite`(`ai/report/run.py:69`)
  이고 요율이 토픽당 1크레딧(`ai/backfill/run.py:46`)이라 기본 예산 60,000(`:54`)은 **토픽
  60,000개**다. 실측 생산량은 2026-06-10~07-03 24일에 5개국 4,512개
  (`specs/007-pipeline/backfill-freeze-2026-09-08.md:121-132`) — **하루 188개**.
  60,000 ÷ 188 ≈ **319일, 약 10개월**.
- **근거**: 이 숫자는 예산 결정을 기다리지 않고 달력 UX와 프리셋 개수를 설계하기에 충분하다.
  10년이 아니라 10개월이면 달력에 월 단위 점프가 필요 없고 프리셋 30~50개가 한 해 안에 몰린다.
  스펙이 "달력 UX의 밀도는 결정 뒤에 다시 본다"로 열어 둔 항목에 답이 선다.
- **기각**: 구간을 상수로 박기 — 예산 결정이 바뀔 때마다 FR과 코드가 함께 움직인다.
  10년 전량 — 스펙 Out of Scope이고 처리 시간만 460시간(연속 19일)이다.

## R2. 거래일 달력 소급 — 경로를 새로 내고, 거래일 여부는 시세가 정한다

**2026-09-14에 dev로 들어온 `7889ae5 fix(007) (S15P21E103-233)`이 이 항목의 전제를 둘 바꿨다.**
그 MR은 새벽 캘린더 갱신이 앞으로 올 휴장일을 매일 거래일로 덮어쓰던 결함을 고쳤고,
**휴장일 원천을 정하는 일을 009 FR-001로 넘긴다고 본문에 적었다.** 아래가 그 자리를 메우는 결정이다.

- **결정**: ① `calendar_rows(start, days=365)`(`ai/collector/batch_daily.py:152`)를
  `calendar_rows(start, end)`로 바꾸고 `batch_daily`에 `--calendar-from/--calendar-to`를 낸다.
  ② 스케줄러(`infra/scheduler/pipeline-daily.sh:167-169`)는 지금처럼 앞으로 1년을 유지한다.
  소급은 백필 명령이 한 번만 돈다. ③ **소급 구간의 `is_trading_day`는 `daily_price`가 정한다** —
  주말이 아니고 그 시장의 종가가 있는 날만 거래일이다. 넣은 뒤에 고치는 것이 아니라
  **넣기 전에 판정한다.**
- **③을 "넣고 나서 정정"이 아니라 "넣기 전에 판정"으로 두는 이유**: 적재가 이제
  `INSERT_CALENDAR_IF_ABSENT`의 `ON CONFLICT DO NOTHING`이다(`batch_daily.py:131-134`). 먼저 평일을
  전부 거래일로 넣고 나중에 `UPDATE`로 되돌리면, 방금 들어온 그 보호 장치를 소급 경로가 우회하게
  된다. 7889ae5가 `DO UPDATE`에 `WHERE`를 붙이는 방안을 기각한 이유도 같다: **무엇을 지킬지 아는
  것은 적재 SQL이 아니다.** 판정을 마친 행만 넣으면 그 질문이 생기지 않는다.
- **그래서 순서가 정해진다**: **일봉 소급이 달력 소급보다 먼저다.** 종가가 없으면 거래일 여부를
  판정할 근거가 없다. 환율은 그다음이다(아래).
- **경로를 새로 내야 하는 근거**: `--days`(기본 550, `:462`)가 **캘린더에 전달되지 않는다.**
  일봉·매크로 전용이고 캘린더는 언제나 `calendar_rows(today)`(`:491`)다. 인자 하나를 늘리는 일이
  아니다. 이 사실은 스펙에 없다.
- **FR-001의 "이미 있는 행은 다시 만들지 않는다"는 이미 충족됐다.** 7889ae5가 `DO NOTHING`으로
  바꿨다. 009는 그 조항을 새로 구현하지 않고 **소급 경로가 같은 적재문을 쓰는지만** 확인하면 된다.
- **먼저 해야 한다**: `FxGate`의 stale 판정이 `market_calendar`를 읽고 **그 날짜 행이 없으면
  무조건 stale=true**다(`fx/RedisFxGate.java:154-157`). 소급 달력이 없으면 과거 환율이 전부 stale로
  보인다. 달력 소급이 R3보다 앞이다.
- **기각**: 공휴일 목록 하드코딩 — `seed/R__002_calendar_fx.sql:43`이 2026년 한 해에 그렇게 하고
  있는데, 10년 × 두 시장을 사람이 유지할 수 없다. 외부 공휴일 API 도입 — 원천을 하나 더 들이는
  일인데, 이미 받아 온 종가가 그 시장이 실제로 열었는지에 대한 더 직접적인 증거다.

## R3. 과거 환율 — `fx_rate`에 함께 적재하고, 이미 받은 날짜는 건너뛴다

- **결정**: ① `fetch_fx_series`(`ai/collector/batch_daily.py:328-340`)가 시작 전에
  `macro_daily`에서 이미 가진 날짜를 읽어 건너뛴다. ② 통신 오류가 난 날짜는 런을 죽이지 않고
  재시도 목록에 남긴다. ③ **백필이 `macro_daily(variable='fx')`와 `fx_rate` 양쪽에 쓴다** —
  `fx_rate.as_of`는 그 날 11:00 KST(고시 시각)로 박는다.
- **근거**: ③이 핵심이다. 헌법 III가 환산을 `FxGate` 하나로 못 박았으므로 FR-039의 주차 시점
  환율도 `getUsdKrwRate(at)`을 지나야 하는데, `FxGate`가 읽는 표는 `fx_rate`이고
  (`fx/RedisFxGate.java:115`) 백필은 지금 `macro_daily`에만 쓴다(`batch_daily.py:394`). 두 표를
  갈라 두면 as-of 환율만 다른 경로로 읽게 되고 그 순간 헌법 III가 깨진다. `macro_daily(fx)`는
  간접 매핑 확신식이 σ₂₀에 쓰므로 그대로 둔다.
  ①은 한도 때문이다 — 원천이 날짜당 1콜이고 **일 1,000회 한도**인데(`:55` 주석), 중단 후
  재실행이 한도를 두 번 태우면 안 된다.
- **덧붙임**: `FxRateRepository`에 `findTopByAsOfLessThanEqualOrderByAsOfDesc(Instant)` 하나를
  더한다. 지금은 최신 1행 조회뿐이다.
- **기각**: as-of 환율만 `macro_daily`에서 읽기 — 헌법 III 위반. 시점별 환율 캐시 — 세션이 읽는
  값은 하루 한 번 고시된 확정값이라 캐시할 것이 없다.

## R4. S&P500 — `macro_daily` 제약을 넓히고 KIS 해외 일봉 `SPY`로 받는다

- **결정**: `V3`에서 `macro_daily_variable_check`를 `('rate','oil','fx','gold','sp500')`로 넓힌다.
  수집은 `ai/collector/price_kis.py:417 fetch_overseas_daily`에 `SPY`를 태워 `value`에 종가를
  넣는다. 코드 쪽 거울 네 곳을 함께 고친다 — `ai/collector/batch_daily.py:51`,
  `ai/common/dictionaries.py:22`, `seed/pipeline/generate_mock.py:97`, `ai/tests/test_batch_macro.py:26`.
- **근거**: 새 표를 만들 이유가 없다. `macro_daily`는 `(variable, obs_date)` PK에 값 하나라 지수
  일봉과 모양이 같고, 열거값이 `CREATE TYPE`이 아니라 `TEXT + CHECK`라 **넓히는 것이 `ALTER`
  한 쌍**이다(`V1__baseline.sql:9`가 그 선택의 이유를 적어 뒀고 `V2`가 같은 패턴의 선례다).
  `daily_price`는 `company_id` FK라 지수가 못 들어간다. ETF로 지수를 대신하는 것은 이미 이
  레포의 방식이다 — `oil`은 `USO`, `gold`는 `GLD`(`batch_daily.py:114-117`)이고 그 근거(`:105-113`)가
  벤치마크에도 그대로 선다: **쓰는 값이 절대가가 아니라 구간 수익률이라 추종 오차가 판정에
  들어가지 않는다.**
- **기각**: 새 `benchmark_bar` 표 — 헌법 V. 제약을 안 넓히고 `oil` 자리에 끼워 넣기 — 매크로
  매핑이 그 값을 유가로 읽는다.

## R5. 백필 가드 — 사전 추정과 디스크 확인을 앞에 붙인다

- **결정**: `backfill.run`이 파티션 루프에 들어가기 **전에** ① 예상 토픽 수(파티션 수 × 최근 실측
  하루 평균)로 크레딧을 추정해 상한을 넘으면 시작하지 않고, ② `shutil.disk_usage`로 산출물 예상
  용량 대비 여유를 확인해 임계 미만이면 시작하지 않는다. 둘 다 예상치와 현재값을 함께 찍는다.
- **근거**: 예산 가드는 **있지만 사후·누적형**이다 — `ai/backfill/run.py:128-138`이 파티션을
  처리한 **뒤에** 누적 토픽으로 추정해 상한을 넘으면 멈춘다. FR-006이 요구하는 "시작하지 않고
  알려 준다"가 안 된다. 디스크 확인은 코드가 아예 없다 — `shutil.disk_usage`·`df`·`statvfs`가
  리포 전체에 0건이고 대응이 사후 타임아웃뿐이다(`infra/scheduler/pipeline-daily.sh:228`).
  2026-09-10에 pm 디스크가 90%를 넘어 NodeManager가 UNHEALTHY로 빠지면서 새벽 배치가 3시간
  46분을 ACCEPTED로 대기한 기록이 같은 스크립트 `:215-227`에 남아 있다.
- **덧붙임**: 입력이 0건인 파티션은 `_SUCCESS`를 남기지 않아 재실행마다 다시 읽는다
  (`ai/batch/run.py:238-241`). 주말·공휴일이 여기 해당하고 비용이 HDFS 읽기뿐이라 고치지 않는다.
- **기각**: 추정을 실측으로 바꾸기 — 중계 서버가 사용량을 돌려주지 않아 지금도 요청 건수를
  크레딧으로 센다(`ai/report/run.py:449`). 추정과 실측의 차이 20% 이내(SC-009)를 기록으로 검증한다.

## R6. 열람 가능 구간 기록 — 날짜당 한 행짜리 표를 새로 만든다

- **결정**: `V3`에 `backfill_coverage(dataset, country_code, covered_on)`, PK 3열. 백필이 파티션을
  끝낼 때 한 행 upsert. **날짜 선택기와 시나리오 목록은 이 표만 읽는다**(FR-008).
- **근거**: 지금은 기록이 없다. 간접 경로가 셋 있는데 전부 못 쓴다 — `_SUCCESS` 마커는 HDFS라
  백엔드가 못 읽고, `SELECT DISTINCT occurred_on FROM topic`은 **"미생성"과 "그 날 토픽 0건"을
  구분하지 못하며**, 나머지 하나는 사람이 쓴 마크다운이다. 그런데 FR-013이 요구하는 것이 정확히
  그 구분이다(`이 시기는 아직 준비되지 않았습니다` vs 1차의 빈 상태 문구). 구분할 수 없는 자료로는
  SC-005("토픽 0건인 날에 그 문구가 뜬 사례 0건")를 만족시킬 방법이 없다.
- **범위가 아니라 날짜당 한 행인 이유**: 백필은 구멍이 뚫린 채 끝난다(예산 소진·통신 오류·입력
  0건). 범위 표는 구멍을 표현하려면 행이 쪼개지고, 쪼개진 범위를 화면이 다시 이어 붙여야 한다.
  날짜당 한 행이면 `covered_on IN`으로 끝난다. 10개월 × 5개국이면 약 1,500행, 10년이어도 18,250행이다.
- **기각**: 새 표 없이 `topic`으로 추론 — 위와 같다. HDFS 마커를 백엔드가 읽기 — `core` 프로파일이
  `data` 프로파일에 기동 의존하게 된다(헌법 추가 제약).

## R7. as-of 게이트 — 세션 전용 읽기 경로를 새로 내고, 기존 조회에 분기를 넣지 않는다

- **결정**: 새 최상위 패키지 `com.penguinmilk.backend.replay`를 두고 **세션 화면이 부르는 조회를
  전부 이 패키지 안에 새로 낸다.** 기존 `company`·`wallet`·`order`·`topic`의 서비스에 "세션이면
  커서 기준" 분기를 넣지 않는다. 커서는 `replay` 안의 값 하나(`AsOfCursor`)이고, 이 패키지의 모든
  조회 메서드가 그 값을 **필수 인자로** 받는다.
- **근거**: FR-036이 "화면마다 필터를 거는 방식은 반드시 한 곳을 빠뜨린다"고 적었는데 코드가 그
  규모를 보여 준다 — 실시간 현재가를 읽는 지점이 **9곳**(`quote/QuoteService.getQuote` 호출부),
  현재 환율을 읽는 지점이 **8곳**(`FxGate` 무인자 호출부)이다. 열일곱 곳에 분기를 심는 것보다
  세션이 그 열일곱 곳을 **아예 부르지 않게** 하는 편이 검증 가능하다. 인자를 필수로 두면 "커서
  없는 조회 금지"가 컴파일러의 일이 된다.
- **빌드가 막는 장치**(FR-041·SC-011): `arch/FxSourceScanTest.java`가 환율에 대해 하는 일을 그대로
  복제해 `ReplaySourceScanTest`를 쓴다 — `replay` 패키지 안에서 `QuoteService`,
  `getUsdKrwRate()`(무인자), `OffsetDateTime.now()`, `LocalDate.now()`를 금지한다.
- **헌법 테스트 두 곳을 함께 고친다**: `arch/ConstitutionArchTest.java:112-113`의 원화 환산 허용
  패키지가 `fx·wallet·order·company` 넷으로 고정돼 있어 `replay`에서 `FxQuote.rate()`를 부르면
  빌드가 깨진다. `:31-32`의 저수준 접근 허용 목록에도 `replay`가 없다 — **커서를 Redis에 두면
  빌드가 깨지고 DB에 두면 문제없다.** R8이 DB를 고른 이유의 절반이 이것이다.
- **기각**: 기존 서비스에 `Optional<LocalDate> asOf` 인자 추가 — 인자를 안 넘긴 호출부가 조용히
  오늘을 보고, 그 사고가 FR-035가 막으려는 바로 그 사고다. AOP·ThreadLocal로 커서 주입 — 누락을
  숨기고 테스트에서 재현이 안 된다.

## R8. 커서 — 서버가 소유하고 낙관적 갱신으로 한 주씩만 전진한다

- **결정**: `replay_session`에 `current_week`와 `week_end_on`을 두고, 전진은
  `UPDATE ... SET current_week = current_week + 1 WHERE id = ? AND current_week = ?` 한 문장으로
  한다. 영향 행이 0이면 거절한다. 클라이언트가 보낸 주차 번호는 **일치 확인에만** 쓰고 목적지로
  쓰지 않는다.
- **근거**: FR-042가 "사용자가 보낸 주차 번호를 그대로 믿지 않는다"와 "뒤로 가는 요청과 여러 주를
  건너뛰는 요청은 거부한다"를 함께 요구한다. 한 문장으로 두면 두 요구가 같은 조건에서 나오고,
  같은 요청이 두 번 와도 두 번째가 0행이라 중복 전진이 없다. `남은 기간 건너뛰고 결과 보기`
  (FR-032)는 이 경로를 쓰지 않고 세션 상태를 `ended`로 바꾼다 — 전진이 아니라 종료다.
- **기각**: 클라이언트가 주차를 보내고 서버가 범위 검사 — 검사 한 줄을 빠뜨리면 FR-029가 무너진다.
  커서를 Redis에 두기 — R7의 ArchUnit 규칙에 걸리고, 세션이 끊겨도 남아야 한다(FR-029 엣지).

## R9. 주차 재무와 업종 평균 — 프리셋 확정 시 배치가 미리 적재한다

- **결정**: 프리셋을 확정할 때 배치가 **그 프리셋의 주차마다** 재무 스냅샷을 계산해
  `replay_week_metric`에 넣는다. 계산은 Python의 `compute_snapshot(..., as_of=주차_종료일)`
  (`ai/collector/financial.py:161`)을 그대로 부른다. 업종 평균은 Java의 순수 함수
  `company/calc/IndustryMetricAverage`를 그대로 쓰되 입력을 이 표에서 뽑는다.
- **근거**: 스펙 FR-038이 "1차 정규화 함수가 이미 기준 시점 인자를 받는다"고 적었는데 **그 함수는
  Python에 있다.** 백엔드에는 재무 팩트를 읽는 코드가 아예 없고 `financial_snapshot`(종목당 1행)만
  읽는다. 선택지는 둘이다 — 산식을 Java에 다시 쓰거나, Python으로 미리 계산해 두거나.
  **다시 쓰면 두 산식이 어긋나고, 어긋나도 아무도 모른다.** 미리 계산하면 프리셋이 30~50개 ×
  최대 26주 × 48종목이라 최대 6만 행이고, 프리셋은 확정된 뒤 바뀌지 않는다.
- **스펙 정정**: FR-038이 "업종 평균이 그 스냅샷을 읽는 뷰다"라고 했는데 **틀렸다.**
  `industry_metric_avg` 뷰는 존재하지만(`V1__baseline.sql:249`) **읽는 코드가 0곳**이다. 실제
  서빙은 `company/MetricRepository.java:52`가 같은 업종·시장의 스냅샷 행을 전부 읽고
  `IndustryMetricAverage`가 Java에서 평균을 낸다. 뷰를 버린 이유가 코드에 적혀 있다
  (`company/calc/IndustryMetricAverage.java:22-42` — 뷰가 시장을 안 가르고 분모가 없다).
  **뷰만 고치면 화면은 안 바뀐다.**
- **기각**: 요청마다 온디맨드 계산 — 종목 48개의 팩트를 매 화면 재계산하면 SC-004(1초)가 위험하고,
  Java에 산식을 다시 쓰는 문제가 그대로 남는다.

## R10. 채점과 체결 — 돈 계산을 한 곳으로 모으고 트리거만 둘로 낸다

- **결정**: ① `order/OrderPlacement.execute()`에서 **가격·환율·체결시각을 인자로 받는 체결 코어**를
  뽑아낸다. 실시간은 지금처럼 현재가·현재환율·`now()`를 구해 넘기고, 세션은 주차 종가·주차 환율·
  주차 종료일을 넘긴다. ② 채점은 `ScoringEngine`에 **구간 단위 메서드**를 새로 낸다.
  ③ `Scorecard.mddPct`·`contributions`는 그대로 쓰고 입력만 주차 시계열로 만든다.
- **근거**: 스펙 FR-043이 "호출 지점만 더한다"고 봤는데 **그것으로는 안 된다.**
  `ScoringEngine.scoreT1()`은 인자가 0개이고(`scoring/ScoringEngine.java:132`) 내부에서
  `findByScoredAtIsNullOrderByExecutedAtAsc()`로 미채점 주문을 전량 스캔하며 T+1 종가가 박혀 있다.
  구간 채점과 공유할 수 있는 것은 그 아래의 순수 함수들이다. 반면 FR-045의 판정은 스펙이 맞다 —
  `scoring/Scorecard.java:72` `mddPct`와 `:112` `contributions`는 static이고 DB를 모른다.
- **스펙 정정 둘**: **환율 효과는 `scoring`에 없다.** `wallet/AssetValuationService.java:132-138`의
  `Pnl.of`에 있고, 이건 Redis 현재가와 현재 환율을 직접 읽는 서비스라 순수 함수가 아니다.
  **초과수익률은 코드가 0줄**이다 — 리포 전체에 `excess`·`benchmark`가 스펙 말고는 없다. 둘 다 신규다.
- **1차를 지키려면 반드시 고쳐야 하는 세 곳**(스펙에 없다. FR-050·SC-003의 실제 위험):
  1. `scoring/ScoringEngine.java:133`의 미채점 스캔이 **지갑 종류를 보지 않는다** — 10분마다 도는
     폴링이 리플레이 주문을 오늘 종가로 T+1 채점한다. `kind='live'` 조건을 넣는다.
  2. `wallet/OrderRepository.java`의 집계 여섯 개가 전부 `user_id` 기준이다(`:18·31·39·52·68·103`)
     — 확인율·기여도·컷인·내 주문 목록에 리플레이 주문이 섞인다. `orders.wallet_id`가 있으니 조건을
     더하면 된다. 지금은 리플레이 주문이 0건이라 **결과가 달라지지 않는다**(FR-050 안전).
  3. `wallet/Order.java:112`의 `executedAt = OffsetDateTime.now()`와
     `wallet/AssetValuationService.java:124`의 `asOf = OffsetDateTime.now()`가 **주입 Clock을 안
     쓴다.** 리플레이 체결 시각이 오늘로 박힌다. ①의 인자화가 이것을 함께 푼다.
- **랭킹은 이미 안전하다**: `ranking/RankingRefresher.java:56·73`이 `Wallet.KIND_LIVE`를 하드코딩해
  ZSET에 넣는다. FR-048·SC-003은 구조상 이미 성립한다.
- **기각**: 리플레이용 체결 서비스를 따로 쓰기 — 수수료·세금·평단 갱신이 두 벌이 되고, 헌법 IX가
  요구하는 돈 경로 테스트도 두 벌이 된다.

## R11. 시나리오 프리셋 — 후보를 스크립트가 뽑고 사람이 확정한다

- **결정**: `scenario_preset`에 `reviewed` 플래그를 두고, 목록 API는 **`reviewed`가 참이고 구간
  전체가 `backfill_coverage` 안에 든 것만** 내보낸다. 후보 생성은 `ai/`의 스크립트가
  `keyword_daily.spike_ratio`(뉴스 급증)와 `daily_price`의 20일 변동성을 겹쳐 뽑는다.
- **근거**: FR-020이 "`품질이 낮을 수 있습니다`라고 써 붙이고 내보내는 기능은 만들지 않는다"고 못
  박았다. 그러면 게이트가 목록 쿼리에 있어야 하고, 사람의 판단(`reviewed`)과 기계의 판단(커버리지)이
  **둘 다 참**이어야 한다. 급증과 변동성은 이미 표에 있는 값이라 새로 계산할 것이 없다.
- **기각**: 프리셋을 마이그레이션에 상수로 박기 — 백필 구간이 정해지기 전에는 쓸 수 없고, 구간이
  늘 때마다 마이그레이션이 는다.

## R12. 프론트 날짜 — URL이 소유하고, 통과 지점을 하나 새로 만든다

- **결정**: ① 날짜는 `/news`의 쿼리 파라미터에 두고 소유자를 URL 하나로 한다(`useState` 사본 없음).
  잘못된 형식은 `dateOrNull` 헬퍼가 오늘로 떨어뜨린다. 갱신은 `router.replace`. ② 프론트의 통과
  지점을 `lib/news.ts`에 하나 만든다 — **요청 URL과 쿼리 키를 같은 함수에서** 만들어 여섯 훅이
  공유한다.
- **근거**: 스펙 FR-011이 말한 "한 곳"은 **백엔드의 `NewsDateResolver`**이고 프론트에는 대응하는
  단일 지점이 없다. 지금 여섯 훅이 각자 URL을 조립하고(`frontend/src/api/news.ts:49·52·56·64·67·74`)
  쿼리 키에 날짜 축이 없다(`frontend/src/lib/queryKeys.ts:76-92`). 키에 축을 빠뜨리면 어제 캐시가
  오늘 탭에 나오는데, 같은 사고의 기록이 이미 주석으로 쌓여 있다(`queryKeys.ts:79-83·86-91`).
  **URL과 키를 한 함수에서 만드는 형태는 검색이 이미 쓰고 있다** — `frontend/src/lib/search.ts:93`
  `searchParams()`를 `queryKeys.ts:100`이 그대로 키로 쓴다. 그 모양을 베낀다.
- **반대 결정과의 관계**: `frontend/src/lib/globe/store.ts:13-15`가 "국가 선택을 URL에 두지 않는다"고
  적었고 근거는 `useSearchParams`가 Suspense 경계를 요구해 뉴스 페이지가 통째로 CSR로 내려간다는
  것이었다. **그 근거가 지금은 유효하지 않다** — `/news`는 이미 `"use client"`다
  (`frontend/src/app/news/page.tsx:39`). 잃을 SSR이 없다. 국가는 여전히 URL에 두지 않는다(조작이
  잦고 공유 요구가 없다). **날짜만 둔다** — FR-017이 새로고침과 공유를 명시적으로 요구한다.
- **선행 순서**: `specs/001-foundation/contracts/openapi.yaml`에 `date` 파라미터를 먼저 쓰고
  `pnpm gen:api`를 돌린다. `schema.d.ts`는 생성물이라 직접 고치지 않는다(`frontend/AGENTS.md:203`).
- **기각**: `useState`로 날짜 들기 — `frontend/AGENTS.md:559-568`이 "조건이 주소에 있으면 소유자는
  URL 하나"라고 금지한다. 별도 라우트(`/news/[date]`) — 오늘이 기본인데 경로가 갈라지고 `오늘로`
  (FR-012)가 라우팅이 된다.

## R13. 진입점 — 레일이 아니라 계정 메뉴에 둔다

- **결정**: `과거 모의 투자`를 좌측 레일(`NAV_ITEMS`)이 아니라 계정 메뉴
  (`frontend/src/components/shell/AccountMenu.tsx:128-136`)에 둔다.
- **근거**: FR-018이 "전역 모드 전환이 아니라 들어갔다 나오는 기능"이라고 적었는데 상시 레일은
  전역 모드처럼 읽힌다. 그리고 `frontend/src/components/shell/navItems.ts:35`가 **"네 개다. 지갑은
  항목으로 두지 않는다 — 레일이 길어지므로"**라는 결정을 명시적으로 적어 뒀다. 다섯 번째를 넣는
  것은 그 결정을 뒤집는 일이고, 뒤집을 이유가 FR-018과 오히려 반대다. 계정 메뉴는 이미 "레일을
  늘리지 않고 진입점을 만드는" 수단으로 쓰인다(`AccountMenu.tsx:16-18`, 내 지갑).
- **부수 효과**: `frontend/src/components/shell/__tests__/SideNav.test.tsx:145-153`이 `/과거/` 문구가
  화면에 없음을 단언한다(001 FR-010, 모드 토글 금지). 계정 메뉴에 두면 이 테스트가 그대로 통과한다
  — **1차 가드를 건드리지 않는다.**
- **스펙 오너 확인 필요**: FR-018의 "메뉴"가 레일인지 계정 메뉴인지 스펙이 정하지 않았다. 위 근거로
  계정 메뉴를 골랐으나 오너의 확인을 받는다.

## R14. 상위 문서 정정 — 고칠 수 있는 둘과, 오너가 정해야 하는 하나

스펙 "상위 문서 정정 사항"이 셋(008의 `disclosed_at`, glossary의 `리플레이`, features.md의 2차 ID
구간)을 적었다. **코드에서 둘을 더 찾았고, 그중 하나는 고치지 않고 남긴다.**

| 정정 | 실제 | 판정 |
| --- | --- | --- |
| 008 FR-009의 `disclosed_at` | `disclosed_on`. 실제 컬럼과 인덱스는 `V1__baseline.sql:231·234` | **고친다** — `specs/008-platform/spec.md:171` |
| `jobs/financial_normalize.py:7`의 "업종 평균은 DB 뷰가 담당" | 뷰를 읽는 코드가 0곳이다(R9) | **고친다** — 주석 갱신 |
| 프론트엔드 주석 여섯 곳의 `009` | 있지도 않은 문서를 가리킨다 | **고치지 않는다** — 아래 |

### 프론트엔드의 `009`는 대상을 단정할 수 없다

여섯 곳이다 — `navItems.ts:36`, `news/page.tsx:29`, `AccountMenu.tsx:16`, `TodaySummaryRow.tsx:15`,
`perf.ts:11·14`, `NewsPage.test.tsx:12·13·112·401`.

**확인한 것**: 여섯 곳 전부 2026-09-03 전후의 전역 셸 개편(좌측 레일·개인 정보 열·열람 전용 배지
제거)을 가리킨다. 그 커밋은 `11ef602 feat(001) ... (S15P21E103-141)`이고,
`git ls-tree 11ef602 specs/`로 확인한 결과 **그 시점 `specs/`에는 001~008만 있었다.** 009도 010도
없었다. 끊어진 참조가 맞다.

**단정하지 못하는 것**: 내용만 보면 001이 유력하다 — 지갑 진입점 결정이
`specs/001-foundation/spec.md:190-191`에, 예산 축소 승인이 `:317`(SC-009)에 **같은 문장으로** 있다.
그러나 `news/page.tsx:29`는 한 주석 안에서 `001 FR-011`과 `009`를 **나란히** 쓴다. 글쓴이가 둘을 다른
것으로 여겼다는 뜻이다. 개편 내용의 일부는 나중에 `010-landing`으로도 갔고, 열람 전용 배지 제거는
정작 `005 FR-005`가 가지고 있다(2026-09-03 오너 결정).

**그래서 추정으로 바꾸지 않는다.** 틀린 참조를 다른 틀린 참조로 바꾸는 일이 된다. 작성자나 스펙
오너가 대상을 정해 주면 여섯 곳을 한 번에 고친다. 이 판단을 `spec.md`의 정정 사항 절에 적어 두었다.

## R15. FR-041의 선행 조건 — 008 T031이 닫히기 전에는 게이트가 실효를 갖지 않는다

- **확인**: 스펙이 적은 그대로다. 누출 0건 테스트와 소스 스캔을 만들어도 MR에 파이프라인이 붙지
  않으면 빨간불이 머지를 막지 못한다.
- **결정**: 그래도 테스트를 먼저 쓴다(헌법 IX — 테스트가 구현보다 먼저). 로컬 `./gradlew check`와
  `cd ai && pytest`로는 즉시 돈다. 머지 차단은 008 T031이 닫히는 시점에 자동으로 붙는다.
- **재무 수집 체인(007 T081)도 같다**: `infra/scheduler/pipeline-daily.sh`에 `collector.financial`
  호출이 0건이라 `financial_fact`가 채워지지 않는다(`specs/007-pipeline/tasks.md:220`). 그러면
  **FR-035의 재무 as-of는 거를 대상이 없다.** R9의 주차 스냅샷 적재는 이것이 닫힌 뒤에 의미를 갖는다.
