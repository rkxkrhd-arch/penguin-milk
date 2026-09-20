"""배치 수집기 (T039, FR-002) — market_calendar·daily_price·macro_daily upsert.

사용: python -m collector.batch_daily [--only calendar,daily_price,macro] [--mock]

- market_calendar: 오늘부터 1년, KR·US. open/close는 현지 개장 시간을 zoneinfo로 만든
  aware datetime — 서머타임은 TIMESTAMPTZ가 흡수한다(001 스키마 주석).
  `--only calendar --from --to`는 **과거 구간을 KIS 일봉에서 유도한다** (009 FR-001·plan R1)
  — 그날 거래한 종목이 하나라도 있으면 거래일, 없으면 휴장일. 기존 행은 건드리지 않는다.
- daily_price: 종목별 일봉 (기본 550일 ≈ 1.5년). 기본은 KIS 실데이터, --mock = 시드 고정 랜덤워크.
  `--from/--to`로 임의 구간을 소급한다 (009 FR-002) — 기본 동작은 그대로다.
- macro_daily: 금리·유가·환율·금값 4변수, change_pct = 직전 관측일 대비 %(첫날 NULL).
  실모드 원천이 셋이다 — rate = 한국은행 ECOS(국고채 3년 일별),
  oil·gold = KIS 해외 ETF 일봉(USO·GLD, T065), fx = 수출입은행(fx_koreaexim 재사용).
  전부 **일별**이어야 한다: ADR-0002의 σ₂₀ 대비 정규화가 일간 변동 분포를 전제한다.
- fx_rate: `--only fx_rate --from --to`는 **과거 환율 고시를 수출입은행에서 소급한다** (009 FR-003).
  Kafka를 거치지 않고 스트림 잡과 같은 INSERT로 직접 넣는다. 고시가 없는 날은 행을 만들지 않는다.
- 멱등: daily_price·macro_daily는 자연키 upsert (ON CONFLICT DO UPDATE) — 재실행 안전 (FR-027).
  market_calendar만 **기존 행 보존**(DO NOTHING)이다 — INSERT_CALENDAR_IF_ABSENT 주석 참고.

daily_price 실데이터 원천은 KIS 일봉이다 — 국내 `inquire-daily-itemchartprice`,
미국 `dailyprice`. **국내 경로는 미검증**이라 전체 백필 전에 `--probe 005930`으로 응답을
확인한다(price_kis.py 상단 상수 주석).

받아 온 종목은 백필 구간을 지우고 다시 넣는다 — upsert만 하면 목 데이터가 만든 공휴일 행이
살아남아 있지도 않은 거래일이 차트에 점으로 찍힌다.

⚠ 헌법 III: fx는 고시값 수집·적재만 — 환산·캐시 코드 없음 (fx_koreaexim과 동일 원칙).
"""

import argparse
import json
import logging
import os
import random
import time as time_mod
import urllib.request
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from typing import NamedTuple
from zoneinfo import ZoneInfo

from collector import fx_koreaexim
from collector.fx_koreaexim import fetch_rate
from collector.price_kis import (
    KisClient,
    fetch_daily,
    fetch_kr_holidays,
    fetch_overseas_daily,
    is_traded,
    make_client,
)
from common import config, pg
from filters.market_holidays import load_holidays

log = logging.getLogger("batch_daily")

MARKET_HOURS = {  # (tz, open, close) — 현지 시각, DST는 zoneinfo가 처리
    "KR": (ZoneInfo("Asia/Seoul"), time(9, 0), time(15, 30)),
    "US": (ZoneInfo("America/New_York"), time(9, 30), time(16, 0)),
}
MACRO_VARIABLES = ("rate", "oil", "fx", "gold")  # 001 macro_daily CHECK
MOCK_MACRO_BASE = {"rate": 3.5, "oil": 78.0, "fx": 1390.0, "gold": 2650.0}

ECOS_API_URL = "https://ecos.bok.or.kr/api/StatisticSearch"
FX_CALL_SLEEP = 0.1  # 수출입은행 일 1,000회 한도 — 550콜이면 여유지만 호출 간 예의

# 과거 환율 소급 (009 FR-003) ────────────────────────────────────────────────────
#
# **스트림 잡(`jobs/stream_realtime.py`)과 글자 하나까지 같은 문장이다.** 두 경로가 같은 표에
# 같은 규칙으로 넣어야 소급 행과 실시간 행이 구별되지 않는다. 스트림 잡은 Spark 이미지에서
# 따로 돌아 모듈을 공유할 수 없으므로 문장을 복사해 두고, 둘이 갈라지면
# `test_fx_backfill.test_insert_sql_matches_stream_job`이 실패한다.
INSERT_FX_RATE = (
    "INSERT INTO fx_rate (as_of, rate, source) "
    "VALUES (to_timestamp(%s), %s, %s) ON CONFLICT (as_of) DO NOTHING"
)
# 고시 시각 — 실시간 경로(`fx_koreaexim.ANNOUNCE_HOUR`)와 같은 11:00 KST. 같은 날이 두 행이
# 되지 않으려면 소급 행도 이 시각이어야 한다(운영 실시간 행이 전부 02:00 UTC).
FX_SOURCE = "koreaexim"
# 하루 백필 상한. 일 한도 1,000회 중 새벽 체인 매크로가 약 390회를 쓴다(2026-09-14 로그 역산).
FX_BACKFILL_MAX_CALLS = 500
# 거래일인데 고시가 없는 날이 이만큼 이어지면 멈춘다. 한 해에 이런 날은 거의 없으므로, 연달아
# 온다면 휴일이 아니라 한도 마감이나 원천 장애를 빈 배열로 받고 있는 것이다.
FX_MAX_CONSECUTIVE_EMPTY = 5
# 이만큼 조회할 때마다 커밋한다. 중간에 죽어도 받은 날은 남는다.
FX_COMMIT_EVERY = 100

# 일봉 백필의 종목 간 간격. 같은 앱키를 현재가 수집기가 함께 쓴다 — 백필이 초당 한도를
# 다 먹으면 현재가가 밀리고, 사이트 전체 시세가 멈춘 것처럼 보인다.
DAILY_CALL_SLEEP = 0.3

# `daily_price`가 요구하는 최소 거리 — 차트 `1Y`(250거래일) + MA60 룩백(60거래일).
# backend `PriceWindow.Range.Y1` · `PriceWindow.LOOKBACK`과 짝이다. 여기가 모자라면
# 1Y 탭의 이동평균선이 앞부분에서 끊긴다.
MIN_TRADING_DAYS_FOR_1Y = 310

# 백필 구간의 기존 행을 지우고 넣는다. upsert만 하면 **목 데이터가 남는다** —
# 목 생성기는 주말만 건너뛰어 공휴일에도 행을 만들었고, 실제 일봉에는 그 날짜가 없어
# 덮이지 않는다. 차트에 있지도 않은 거래일이 점으로 찍힌다.
#
# **창의 양 끝을 모두 둔다**(009 FR-002). 끝이 없으면 `--to`를 오늘보다 앞으로 준 소급이
# `--to` 이후의 기존 행까지 지운다 — `--from 2016-08-01 --to 2025-03-02`가 최근 1.5년 차트와
# 체결 기준 종가를 통째로 지운다. 기본 동작(오늘까지)에서는 끝이 오늘이라 결과가 같다.
DELETE_DAILY_WINDOW = (
    "DELETE FROM daily_price WHERE company_id = %s AND trade_date BETWEEN %s AND %s"
)

# 지우기 전에 **지금 있는 것보다 많이 받아 왔는지** 확인한다.
#
# KIS 페이징은 빈 응답에서 멈춘다. 중간에 한 페이지가 비어 오면 짧지만 성공한 응답이 되고,
# 그대로 지우면 550일을 100일로 줄여 버린다 — 1Y 차트 범위가 조용히 사라진다. 매일 새벽
# 도는 경로라 한 번의 딸꾹질이 그대로 굳는다.
#
# 세는 창은 지우는 창과 **같아야 한다.** 다르면 창 밖 행 수와 받은 행 수를 비교하게 되어
# 가드가 엉뚱한 답을 낸다.
COUNT_DAILY_WINDOW = (
    "SELECT count(*) FROM daily_price WHERE company_id = %s AND trade_date BETWEEN %s AND %s"
)

# ECOS 통계코드·주기·항목코드 — 2026-09-03 실호출로 확정 (키 발급 후, S15P21E103-129).
#
# ⚠️ **유가·금값에는 일별 계열이 없다.** ECOS 통계표 839개 중 주기 D는 7개뿐이고
# (기준금리·시장금리·주식시장·환율 3종·뉴스심리지수) 국제상품가격(902Y003)은 월별이
# 최소 단위다. 발급 전 추정값(`D`/`A0011`/`A0021`)은 항목코드도 틀렸었다.
#
# 결과: oil·gold의 간접 매핑은 **월 1회만 발동한다**. sensitivity.csv의 `oil,oil=0.8`이
# 표에서 가장 큰 계수라 정유 업종 간접 경로의 실효성이 그만큼 낮다.
# ponytail: 일별이 필요하면 원천을 바꿔야 한다(KIS 해외 ETF USO·GLD 일봉이 후보 —
# 앱키가 이미 있고 price_kis가 KIS를 말할 줄 안다). 원천 교체는 007 오너 결정 대기.
#
# `rate`는 **기준금리가 아니라 국고채(3년) 시장금리**다. ADR-0002의 확신식
# `min(|Δ|/(2·σ₂₀), 1)`은 변동 분포를 전제하는데 기준금리에는 분포가 없다 —
# 400일 중 움직인 날이 2일(0.5%)이라 확신이 0 아니면 1인 이진값이 된다.
# 400일 실측 비교 (반도체 coef=-0.6, min_conf=0.4):
#   기준금리 722Y001/0101000     변동일 0.5%  · 임계 통과 0.5%   ← 식이 죽는다
#   국고채3년 817Y002/010200000  변동일 100%  · 임계 통과 17.4%  ← 채택
#   CD91일   817Y002/010502000  변동일 42.7% · 임계 통과 18.2%
# 매크로 키워드(`기준금리`·`fomc`·`연준`)는 그대로 둔다 — 그건 **게이트**일 뿐이고
# 크기는 여기서만 나온다(FR-010). 기사가 무엇을 말하는지와 무엇이 얼마나 움직였는지는
# 다른 축이다.
ECOS_SERIES = {
    "rate": ("817Y002", "D", "010200000"),  # 시장금리(일별) > 국고채(3년)
}

# 유가·금값 — KIS 해외 ETF 일봉 (T065 결정, 007 오너 2026-09-03).
#
# ECOS 국제상품가격(902Y003)은 **월별이 최소 단위**이고 관측도 2개월 지연된다. 그러면
# `sensitivity.csv`에서 가장 큰 계수인 `oil,oil=0.8`이 월 1회만 발동한다. EIA 무료 키는
# WTI·Brent만 주고 금이 없다. stooq는 JS 챌린지라 서버 배치에서 못 쓴다.
#
# ETF는 현물이 아니다 — USO는 롤오버 비용이, GLD는 보수가 절대가에 낀다. 그러나 우리가
# 쓰는 값은 절대가가 아니라 `change_pct`와 σ₂₀ 대비 크기(ADR-0002)라 추종 오차가 판정에
# 들어오지 않는다. 앱키도 이미 있고 price_kis가 KIS를 말할 줄 안다.
KIS_MACRO_SYMBOLS = {
    "oil": "USO",    # United States Oil Fund — WTI 근월물 추종
    "gold": "GLD",   # SPDR Gold Shares — 금 현물 추종
}

# 벤치마크 지수(009 FR-004). **매핑 변수와 실패 경계가 다르다.**
#
# 매핑 변수 넷은 하나라도 비면 그날 간접 매핑이 통째로 어긋나므로 예외로 세운다. 벤치마크는
# 채점에만 쓰이고 매핑에 들어가지 않는데(`sensitivity.csv`에 없다), 새벽 체인이 `set -eu`
# 아래에서 이 명령을 부르므로 예외를 세우면 **그 뒤의 뉴스 ETL·군집·제목이 통째로 안 돈다.**
# 무게가 다르다 — 벤치마크가 빈 날은 경고만 남기고 넘어가고, 빠진 날짜는 결손으로 세어
# 남긴다. 값을 보간하거나 앞날 값으로 채우지 않는다(스펙 Edge Cases의 벤치마크 구멍, FR-044).
#
# **SPY로 정했다**(T008, 2026-09-15). SPY·IVV·VOO 모두 같은 함수로 2,543행 26콜 5.1초에
# 받았고, 거래량과 인지도가 가장 큰 SPY를 쓴다. USO·GLD와 같은 성격(현물이 아닌 ETF)이라
# 위 표의 논리를 그대로 물려받는다.
#
# ETF 프록시는 절대가에 분배금이 끼고, `change_pct`만 쓰는 매핑 변수와 달리 누적 수익률로
# 채점하는 벤치마크에는 그 차이가 들어온다. **확정 창이 12주로 정해지면서 그 걱정이
# 없어졌다**(T014) — 연 1퍼센트 남짓한 분배금은 12주에서 0.25퍼센트 수준이라 판정을
# 뒤집지 못한다. 창을 다시 늘리게 되면 이 결정을 다시 본다.
KIS_BENCHMARK_SYMBOLS = {"spx": "SPY"}

# 벤치마크가 거래하지 않은 날에는 행을 만들지 않는다. 그 대신 **US 거래일인데 행이 없는
# 날을 세어 남긴다**(009 FR-004·FR-044). 보간하거나 앞날 값으로 채우지 않는다 — 채우면
# 채점이 있지도 않은 기준선과 견주게 되고, 구멍을 어떻게 보여 줄지는 US5의 일이다.
#
# 달력은 US를 본다. SPY는 NYSE Arca 상장이라 KR 거래일과는 상관이 없다.
BENCHMARK_MARKET = "US"

SELECT_BENCHMARK_GAPS = """
SELECT c.cal_date FROM market_calendar c
LEFT JOIN macro_daily m ON m.variable = %(variable)s AND m.obs_date = c.cal_date
WHERE c.market = %(market)s AND c.is_trading_day
  AND c.cal_date BETWEEN %(start)s AND %(end)s
  AND m.obs_date IS NULL
ORDER BY c.cal_date
"""

# 과거 거래일 달력 유도의 안전장치 (009 FR-001, plan §Phase 0 R1).
#
# 유도는 "그날 거래한 종목이 없으면 휴장일"이다. 그러므로 **KIS 응답이 비면 평일이 전부
# 휴장일이 된다.** 적재가 DO NOTHING이라 한 번 잘못 들어간 휴장일은 다음 실행이 고치지 못한다
# — 잘못 넣지 않는 것이 유일한 방어다. 그래서 적재 전에 세 가지를 확인하고 하나라도 어긋나면
# 한 행도 넣지 않는다.
#
# 연간 평일 휴장일 상한은 2016-08 ~ 2026-09 실측(KR 연 13~19 · US 연 9~11)에 여유를 둔 값이다.
# 이것을 넘으면 휴장일이 늘어난 것이 아니라 데이터가 빠진 것이다.
MAX_WEEKDAY_CLOSURES_PER_YEAR = {"KR": 25, "US": 15}
# 구간 양 끝에서 첫·마지막 거래일까지 허용하는 거리. 추석 연휴(최장 5일)와 주말이 겹쳐도
# 들어가고, 상장 전이나 원천 결손으로 앞뒤가 비는 것은 걸리는 값이다.
DERIVE_EDGE_TOLERANCE_DAYS = 10
# 시장별로 이 비율 이상의 종목을 받아야 유도한다. 한 종목의 거래정지는 합집합이 덮지만
# 절반이 실패했다면 그날의 판정을 믿을 근거가 없다.
DERIVE_MIN_TICKER_SHARE = 0.5

# 캘린더는 **없는 날짜만 넣고 있는 행은 건드리지 않는다** (S15P21E103-233).
#
# 예전에는 DO UPDATE였다. `calendar_rows`는 평일을 전부 거래일로 만들고 새벽 체인이 매일
# "오늘부터 365일"을 다시 쓰므로, 시드가 넣어 둔 휴장일이 다음 새벽에 거래일로 바뀌었다 —
# 2026-09-14 pm 실측에서 추석(09-24·25)·한글날·성탄절과 미국 노동절·추수감사절이 전부
# 거래일이었고, 살아남은 휴장일은 "오늘 이전" 것뿐이었다(오늘 이후만 다시 쓰니까).
# 미국 노동절(09-07)은 이미 거래일로 처리되어 뉴스 파티션까지 만들어졌다.
#
# 휴장일은 시드·사람·소급 적재(009 FR-001)가 넣는 값이고, 이 생성기는 그것을 알지 못한다.
# 모르는 값을 덮어쓰면 안 되므로 충돌 시 아무것도 하지 않는다. 개장·마감 시각은 시장별
# 상수에서 나오므로 다시 써서 얻는 것도 없다.
INSERT_CALENDAR_IF_ABSENT = """
INSERT INTO market_calendar (market, cal_date, is_trading_day, open_at, close_at)
VALUES (%(market)s, %(cal_date)s, %(is_trading_day)s, %(open_at)s, %(close_at)s)
ON CONFLICT (market, cal_date) DO NOTHING
"""

# 미래 구간 휴장일 동기화 (009 FR-001 T004c, plan §Phase 0 R1-b).
#
# 위의 `DO NOTHING`이 기존 행을 지켜 주는 대가로, **한 번 거래일로 들어간 미래 휴장일은
# 다음 실행이 고치지 못한다.** pm에 2027년 휴장일 17건이 그렇게 들어가 있다(2026-09-14 실측).
# 적재 뒤에 이 동기화가 돌면서 그 방향을 되돌린다.
#
# **거래일 → 휴장일만 자동으로 바꾼다.** 반대 방향은 적용하지 않고 검토 목록으로 남긴다 —
# 원천에서 날짜가 빠진 것이 오류일 수 있고, 휴장일을 거래일로 여는 쪽이 되돌리기 어렵다
# (그날 주문을 받아 버리면 체결이 남는다).
HOLIDAY_SYNC_HORIZON_DAYS = 365
# 한 번의 동기화가 닫을 수 있는 날의 상한. 원천 응답이 잘못 왔을 때 달력을 통째로 닫아
# 버리는 것을 막는다. 범위가 365일이라 시장별 연간 평일 휴장일 상한을 그대로 쓴다 —
# 한 해에 한 번씩만 오는 휴일이므로 창이 두 해에 걸쳐도 같은 수를 넘지 않는다.
MAX_HOLIDAY_SYNC_UPDATES = MAX_WEEKDAY_CLOSURES_PER_YEAR

SELECT_CALENDAR_RANGE = (
    "SELECT market, cal_date, is_trading_day FROM market_calendar WHERE cal_date BETWEEN %s AND %s"
)

# `cal_date >= %(floor)s`와 `is_trading_day`는 호출부가 이미 거른 조건을 한 번 더 건다.
# 계획과 실행 사이에 행이 바뀌어도 과거로 넘어가거나 같은 행을 두 번 닫지 않는다.
UPDATE_CALENDAR_TO_CLOSED = """
UPDATE market_calendar SET is_trading_day = false, open_at = NULL, close_at = NULL
WHERE market = %(market)s AND cal_date = %(cal_date)s
  AND cal_date >= %(floor)s AND is_trading_day
"""

UPSERT_DAILY_PRICE = """
INSERT INTO daily_price (company_id, trade_date, close_local, volume)
VALUES (%(company_id)s, %(trade_date)s, %(close_local)s, %(volume)s)
ON CONFLICT (company_id, trade_date) DO UPDATE SET
    close_local = EXCLUDED.close_local, volume = EXCLUDED.volume
"""

UPSERT_MACRO = """
INSERT INTO macro_daily (variable, obs_date, value, change_pct)
VALUES (%(variable)s, %(obs_date)s, %(value)s, %(change_pct)s)
ON CONFLICT (variable, obs_date) DO UPDATE SET
    value = EXCLUDED.value, change_pct = EXCLUDED.change_pct
"""


def _calendar_row(market: str, cal_date: date, trading: bool) -> dict:
    """캘린더 한 행. 거래일이면 현지 개장·마감 시각, 아니면 둘 다 NULL.

    001 schema의 CHECK `is_trading_day = (open_at IS NOT NULL AND close_at IS NOT NULL)`을
    만족하는 모양은 이것 하나뿐이다 — 일일 생성과 과거 유도가 같은 함수로 행을 만든다.
    """
    tz, open_t, close_t = MARKET_HOURS[market]
    return {
        "market": market,
        "cal_date": cal_date,
        "is_trading_day": trading,
        "open_at": datetime.combine(cal_date, open_t, tz) if trading else None,
        "close_at": datetime.combine(cal_date, close_t, tz) if trading else None,
    }


def calendar_rows(start: date, days: int = 365) -> list[dict]:
    """KR·US 캘린더. 주말만 비거래일 — 공휴일 목록은 실데이터 원천 확정 시 반영."""
    rows = []
    for offset in range(days):
        cal_date = start + timedelta(days=offset)
        trading = cal_date.weekday() < 5
        for market in MARKET_HOURS:
            rows.append(_calendar_row(market, cal_date, trading))
    return rows


def resolve_calendar_range(
    from_date: date | None, to_date: date | None, only: set[str], mock: bool, today: date
) -> tuple[date, date] | None:
    """`--from/--to`를 과거 달력 유도 구간으로 해석한다. 둘 다 없으면 None(일일 동작).

    <p><b>KIS를 부르기 전에 거절할 것은 여기서 거절한다.</b> 1,000콜 넘게 받은 뒤에 인자가
    틀렸다고 알려 주면 그 시간과 앱키 한도를 버린다.

    - 둘 중 하나만 주면 거절 — 구간의 한쪽을 기본값에 맡기면 무엇을 의도했는지 읽히지 않는다
    - `--only daily_price` 단독이면 None — 일봉 소급 구간이고 `resolve_daily_window`가 해석한다
      (009 FR-002). 한쪽만 주는 것도 거기서 판단한다
    - 그 밖에 `--only calendar`가 아니면 거절 — 달력과 일봉은 구간의 뜻이 다르고(달력은 오늘
      이전만, 일봉은 오늘까지), 매크로는 구간 소급이 없다. 섞으면 한쪽이 조용히 다른 구간을 받는다
    - `--mock`과 함께면 거절 — 목 일봉에서 휴장일을 유도하면 주말만 쉬는 달력이 나온다
    - **`--to`가 오늘 이후면 거절** — 아직 거래되지 않은 날의 휴장 여부는 과거 데이터에 없다.
      미래 구간은 휴장일 동기화(tasks T004a~c)가 맡는다
    """
    if from_date is None and to_date is None:
        return None
    if only in ({"daily_price"}, {"fx_rate"}, {"benchmark"}):
        return None
    if only != {"calendar"}:
        raise SystemExit(
            "--from/--to는 --only calendar(과거 달력 유도, 009 FR-001) · "
            "daily_price(일봉 소급, FR-002) · fx_rate(환율 소급, FR-003) 중 하나와만 쓴다"
        )
    if from_date is None or to_date is None:
        raise SystemExit("--from과 --to는 함께 준다 (과거 달력 유도 구간)")
    if mock:
        raise SystemExit("--mock으로는 휴장일을 유도할 수 없다 — 목 일봉은 주말만 쉰다")
    if to_date < from_date:
        raise SystemExit(f"--to({to_date})가 --from({from_date})보다 앞이다")
    if to_date >= today:
        raise SystemExit(
            f"--to({to_date})는 오늘({today})보다 앞이어야 한다 — 거래되지 않은 날은 "
            "유도할 수 없다. 미래 휴장일은 휴장일 동기화가 맡는다 (009 tasks T004)"
        )
    return from_date, to_date


def resolve_benchmark_range(
    from_date: date | None, to_date: date | None, only: set[str], mock: bool, today: date
) -> tuple[date, date] | None:
    """`--only benchmark`의 구간. 벤치마크가 아니면 None. KIS를 부르기 전에 거절한다.

    <p><b>왜 매크로와 나눴는가.</b> `--only macro`는 매핑 변수 넷을 **함께** 받는다.
    지수를 2016년부터 채우려고 `--days 3700`을 주면 ECOS와 수출입은행까지 그 구간을 다시
    부른다 — 수출입은행은 하루 상한이 1,000콜인데 영업일만 세도 2,400콜이라 그날 환율
    소급(T006)과 새벽 체인이 함께 굶는다. 게다가 매핑 변수 넷을 통째로 덮어쓰게 되는데,
    그 표에는 아직 사람 확인을 기다리는 목 잔재 96행이 섞여 있다(009 tasks 참고).

    <p>그래서 지수만 받는 문을 따로 낸다. 받는 곳은 KIS 해외 일봉 하나이고 1콜당 100행이라
    10년 구간이 서른 콜이 채 안 된다.

    - 다른 `--only` 대상과 섞지 않는다 — 구간의 뜻이 달라진다
    - `--from`은 필수, `--to`는 생략하면 오늘이다(오늘 행은 새벽 체인이 upsert로 갱신한다)
    - `--mock`과는 쓰지 않는다 — 목 매크로에 벤치마크가 없다
    """
    if "benchmark" not in only:
        return None
    if only != {"benchmark"}:
        raise SystemExit("--only benchmark는 다른 대상과 섞지 않는다 (009 FR-004)")
    if mock:
        raise SystemExit("--mock에는 벤치마크가 없다 — 지수 소급은 실모드로만 돈다")
    if from_date is None:
        raise SystemExit("--only benchmark는 --from을 준다 (지수 소급 구간의 시작일)")
    end = to_date or today
    if end < from_date:
        raise SystemExit(f"--to({end})가 --from({from_date})보다 앞이다")
    if end > today:
        raise SystemExit(f"--to({end})는 오늘({today})보다 뒤일 수 없다")
    return from_date, end


def _load_benchmark(cur, start: date, end: date) -> int:
    """지수(SPY)만 구간으로 받아 `macro_daily`에 넣는다 (009 FR-004 · tasks T008).

    <p><b>매핑 변수를 건드리지 않는다.</b> `with_change_pct`에 벤치마크 계열만 넘기므로
    `rate`·`oil`·`fx`·`gold` 행은 조회도 갱신도 하지 않는다.

    <p><b>실패해도 세우지 않는다.</b> 0건이면 경고만 남긴다 — 벤치마크와 매핑 변수는 실패
    무게가 다르다(`real_macro_rows` 주석). 다만 이 명령은 손으로 부르는 소급이라 결과를
    행 수로 돌려주어 호출부가 확인할 수 있게 한다.

    <p>거래하지 않은 날에는 행을 만들지 않고, US 거래일인데 행이 없는 날은 결손으로 세어
    남긴다. **보간하지 않는다**(FR-044).
    """
    app_key, app_secret = os.environ.get("KIS_APP_KEY"), os.environ.get("KIS_APP_SECRET")
    if not app_key or not app_secret:
        raise SystemExit("KIS_APP_KEY/KIS_APP_SECRET 없음 — 지수 일봉 원천이다(009 FR-004)")

    client = KisClient(app_key, app_secret)
    series: dict[str, list[tuple[date, float]]] = {}
    for variable, symbol in KIS_BENCHMARK_SYMBOLS.items():
        points = fetch_overseas_daily(client, symbol, start, end)
        if not points:
            log.warning(
                "KIS %s(%s) %s~%s 0건 — 벤치마크라 세우지 않는다. 결손으로 남긴다",
                variable, symbol, start, end,
            )
            continue
        log.info("KIS %s(%s) %s~%s %d행", variable, symbol, start, end, len(points))
        series[variable] = points

    rows = with_change_pct(series)
    if rows:
        cur.executemany(UPSERT_MACRO, rows)
    log.info("macro_daily 벤치마크 upsert %d행 (%s ~ %s)", len(rows), start, end)
    report_benchmark_gaps(cur, start, end)
    return len(rows)


def observed_trading_days(
    price_rows: list[dict], company_market: dict[int, str]
) -> dict[str, set[date]]:
    """KIS 일봉 행 → 시장별로 **한 종목이라도 거래한 날**의 집합.

    <p><b>교집합이 아니라 합집합이다.</b> 한 종목의 거래정지가 그날을 휴장일로 만들면 안 된다
    — 005930은 2018-04-30·05-02·05-03에 액면분할로 거래가 멈췄지만 KRX는 열려 있었다.
    `price_rows`는 `real_daily_prices`가 거래량 0인 행을 이미 걸러 낸 것이다.
    """
    days: dict[str, set[date]] = {market: set() for market in MARKET_HOURS}
    for row in price_rows:
        days[company_market[row["company_id"]]].add(row["trade_date"])
    return days


def check_derived_calendar(
    start: date,
    end: date,
    trading_days: dict[str, set[date]],
    succeeded: dict[str, int],
    universe: dict[str, int],
) -> None:
    """유도 결과를 적재해도 되는지 판정한다. 어긋나면 SystemExit — 한 행도 넣지 않는다.

    적재가 DO NOTHING이라 **잘못 들어간 휴장일은 다음 실행이 고치지 못한다.** 그래서 이 판정이
    유도의 유일한 방어다(상수 주석 참고).
    """
    for market in MARKET_HOURS:
        total = universe.get(market, 0)
        got = succeeded.get(market, 0)
        if total == 0 or got / total < DERIVE_MIN_TICKER_SHARE:
            raise SystemExit(
                f"{market} 종목 {got}/{total}만 받았다 — 절반 미만이면 휴장일을 판정할 수 없다"
            )
        days = trading_days.get(market) or set()
        if not days:
            raise SystemExit(f"{market} {start}~{end}에 거래일이 하나도 없다 — KIS 응답을 확인하라")
        head = (min(days) - start).days
        tail = (end - max(days)).days
        if head > DERIVE_EDGE_TOLERANCE_DAYS or tail > DERIVE_EDGE_TOLERANCE_DAYS:
            raise SystemExit(
                f"{market} 구간 끝이 비어 있다 — 첫 거래일 {min(days)}(+{head}일), "
                f"마지막 거래일 {max(days)}(-{tail}일). 원천 데이터가 구간을 덮지 않는다"
            )
        closures: dict[int, int] = {}
        day = start
        while day <= end:
            if day.weekday() < 5 and day not in days:
                closures[day.year] = closures.get(day.year, 0) + 1
            day += timedelta(days=1)
        limit = MAX_WEEKDAY_CLOSURES_PER_YEAR[market]
        over = {year: n for year, n in closures.items() if n > limit}
        if over:
            raise SystemExit(
                f"{market} 평일 휴장일이 연 {limit}일을 넘는다 {over} — 휴장일이 늘어난 것이 "
                "아니라 데이터가 빠진 것이다"
            )


def derived_calendar_rows(
    start: date, end: date, trading_days: dict[str, set[date]]
) -> list[dict]:
    """구간의 모든 날짜 × KR·US. 관측된 거래일이면 거래일, 아니면 휴장일(주말 포함)."""
    rows = []
    day = start
    while day <= end:
        for market in MARKET_HOURS:
            rows.append(_calendar_row(market, day, day in trading_days[market]))
        day += timedelta(days=1)
    return rows


def real_daily_prices(
    client: KisClient, companies: list[tuple[int, str, str]], end: date, days: int
) -> tuple[list[dict], list[int], list[str]]:
    """KIS 일봉 → (행, 성공한 company_id, 실패한 종목 라벨).

    <b>한 종목이 실패해도 전체를 멈추지 않는다.</b> 48종목 백필 도중 하나가 상장폐지·티커
    변경으로 0건이면, 나머지 47종목까지 버리는 것이 손해다. 대신 실패 목록을 돌려주고
    호출부가 요약을 찍는다 — 조용히 넘어가면 그 종목만 옛 목 데이터로 남는다.

    호출 사이에 {@link DAILY_CALL_SLEEP}만큼 쉰다. 같은 앱키를 현재가 수집기가 함께 쓰므로,
    백필이 한도를 다 먹으면 사이트의 현재가가 멈춘다.

    <b>거래량 0인 행은 버린다</b>({@link is_traded}) — 개장 전에 돌리면 KIS가 오늘 행을
    전일 종가·거래량 0으로 채워 보낸다. 그대로 넣으면 차트 끝에 가짜 점이 붙고 최근 두
    종가가 같아져 등락률이 `0.00%`로 죽는다. 판정은 `price_kis`가 알고, 적용은 여기서 한다.
    """
    start = end - timedelta(days=days)
    rows: list[dict] = []
    succeeded: list[int] = []
    failed: list[str] = []

    for company_id, market, code in companies:
        label = f"{market}:{code}"
        try:
            points = fetch_daily(client, market, code, start, end)
        except Exception:
            log.exception("일봉 실패 %s - 건너뛴다", label)
            failed.append(label)
            continue

        traded = [p for p in points if is_traded(p[2])]
        if len(traded) < len(points):
            log.info("일봉 %s 거래량 0인 %d행 제외 (개장 전 자리표시자)",
                     label, len(points) - len(traded))
        if not traded:
            log.warning("일봉 0건 %s - 티커, 거래소 코드를 확인하라", label)
            failed.append(label)
            continue

        for trade_date, close_local, volume in traded:
            rows.append({
                "company_id": company_id,
                "trade_date": trade_date,
                "close_local": round(Decimal(close_local), 4),
                "volume": volume,
            })
        succeeded.append(company_id)
        log.info("일봉 %s %d행 (%s ~ %s)", label, len(traded), traded[0][0], traded[-1][0])
        time_mod.sleep(DAILY_CALL_SLEEP)

    return rows, succeeded, failed


def mock_daily_prices(companies: list[tuple[int, str, str]], end: date, days: int) -> list[dict]:
    """시드 고정 랜덤워크 일봉 — 재실행 시 같은 값(멱등 upsert와 합쳐 결정적)."""
    rows = []
    for company_id, market, code in companies:
        rng = random.Random(f"daily:{market}:{code}")  # 코드별 결정적 시드
        price = 70000.0 if market == "KR" else 130.0
        for offset in range(days, -1, -1):
            trade_date = end - timedelta(days=offset)
            if trade_date.weekday() >= 5:
                continue
            price = max(price * (1 + rng.uniform(-0.02, 0.02)), 1.0)
            rows.append({
                "company_id": company_id,
                "trade_date": trade_date,
                "close_local": round(Decimal(price), 4),
                "volume": rng.randrange(10_000, 5_000_000),
            })
    return rows


def mock_macro_rows(end: date, days: int) -> list[dict]:
    rows = []
    for variable in MACRO_VARIABLES:
        rng = random.Random(f"macro:{variable}")
        prev = None
        for offset in range(days, -1, -1):
            obs_date = end - timedelta(days=offset)
            if obs_date.weekday() >= 5:
                continue
            value = MOCK_MACRO_BASE[variable] * (1 + rng.uniform(-0.01, 0.01))
            change_pct = None if prev is None else round((value - prev) / prev * 100, 6)
            rows.append({
                "variable": variable,
                "obs_date": obs_date,
                "value": round(Decimal(value), 6),
                "change_pct": change_pct,
            })
            prev = value
    return rows


def parse_ecos_time(raw: str) -> date | None:
    """ECOS `TIME` → 관측일. 주기마다 자릿수가 다르다: 일 `YYYYMMDD`, 월 `YYYYMM`,
    분기 `YYYYQn`. 월·분기는 **해당 기간의 첫날**로 접는다.

    한 형식만 파싱하면 나머지가 조용히 사라진다 — 월별 유가를 `%Y%m%d`로 읽던
    동안 oil·gold가 에러 없이 0건이었다(2026-09-03).
    """
    raw = raw.strip()
    if len(raw) == 8:
        fmt = "%Y%m%d"
    elif len(raw) == 6 and raw.isdigit():
        fmt = "%Y%m"
    elif len(raw) == 6 and raw[4] in "Qq":
        quarter = int(raw[5])
        return date(int(raw[:4]), quarter * 3 - 2, 1)
    elif len(raw) == 4:
        fmt = "%Y"
    else:
        return None
    try:
        return datetime.strptime(raw, fmt).date()
    except ValueError:
        return None


def parse_ecos_rows(payload: dict) -> list[tuple[date, float]]:
    """ECOS 응답 → [(관측일, 값)]. 에러 응답(RESULT.CODE)은 RuntimeError,
    TIME/DATA_VALUE 결측·비정상 행은 건너뛴다(방어적 파싱)."""
    result = payload.get("RESULT") or {}
    if result.get("CODE"):
        raise RuntimeError(f"ECOS 오류 {result['CODE']}: {result.get('MESSAGE', '')}")
    points = []
    for row in (payload.get("StatisticSearch") or {}).get("row") or []:
        raw_time, raw_value = row.get("TIME"), row.get("DATA_VALUE")
        if not raw_time or raw_value in (None, ""):
            continue
        obs_date = parse_ecos_time(raw_time)
        if obs_date is None:
            continue
        try:
            points.append((obs_date, float(raw_value)))
        except ValueError:
            continue
    return points


CYCLE_TIME_FORMAT = {"D": "%Y%m%d", "M": "%Y%m", "Q": "%Y%m", "A": "%Y"}


def fetch_ecos_series(
    api_key: str, variable: str, start: date, end: date
) -> list[tuple[date, float]]:
    """ECOS 시계열 하나. **0건이면 예외로 세운다.**

    ECOS는 코드가 틀려도 200에 `INFO-200 해당하는 데이터가 없습니다`를 준다. 조용히
    빈 목록을 돌려주면 macro_daily에 그 변수만 없는 채로 배치가 성공하고, 간접 매핑이
    영원히 안 걸리는 이유를 아무도 못 찾는다(2026-09-03 oil·gold가 그랬다).
    """
    stat_code, cycle, item_code = ECOS_SERIES[variable]
    fmt = CYCLE_TIME_FORMAT[cycle]  # 조회 구간도 주기 자릿수를 따른다
    url = "/".join([
        ECOS_API_URL, api_key, "json", "kr", "1", str((end - start).days + 1),
        stat_code, cycle, start.strftime(fmt), end.strftime(fmt), item_code,
    ])
    request = urllib.request.Request(url, headers={"User-Agent": "penguin-milk-collector"})
    with urllib.request.urlopen(request, timeout=30) as response:
        points = parse_ecos_rows(json.loads(response.read()))
    if not points:
        raise RuntimeError(
            f"ECOS {variable}: {stat_code}/{cycle}/{item_code} {start}~{end} 0건 — "
            f"통계·항목 코드나 주기를 확인하라 (StatisticItemList로 조회)"
        )
    return points


def fetch_fx_series(auth_key: str, start: date, end: date) -> list[tuple[date, float]]:
    """수출입은행 고시 소급 — 날짜별 fetch_rate 호출(fx_koreaexim 재사용).
    비영업일은 빈 배열 → None → 그 날짜 스킵(행 없음). 주말은 호출 자체를 생략.

    <p><b>날짜 하나의 실패로 그날 매크로 전체를 버리지 않는다.</b> 이 함수는 550일 창의
    영업일 약 390개를 새벽마다 전부 부른다. 예전 판은 예외를 그대로 올려보냈는데, 그러면
    390번 중 한 번의 네트워크 딸꾹질이 `real_macro_rows` 밖으로 나가 rate·oil·gold·fx가
    함께 버려지고, `set -eu` 아래의 새벽 체인이 첫 단계에서 끝나 **그날 뉴스가 통째로
    안 만들어진다.** 2026-09-10에 2026-04-22를 받다가 연결 리셋과
    `SSL: CERTIFICATE_VERIFY_FAILED`가 잇따라 그렇게 됐다(체인 종료코드 1).

    <p>같은 파일의 `real_daily_prices`가 이미 종목마다 이 모양이다. 실패한 날짜는 건너뛰고
    목록으로 모아 마지막에 한 줄로 남긴다 — 조용히 넘어가면 구멍이 생긴 것을 아무도 모른다.
    빠진 날짜는 다음 실행이 같은 창을 다시 부르며 채운다.
    """
    points = []
    failed: list[str] = []
    for offset in range((end - start).days + 1):
        search_date = start + timedelta(days=offset)
        if search_date.weekday() >= 5:
            continue
        try:
            rate = fetch_rate(auth_key, search_date.strftime("%Y%m%d"))
        except Exception:
            log.exception("환율 실패 %s - 건너뛴다", search_date)
            failed.append(search_date.isoformat())
            continue
        finally:
            time_mod.sleep(FX_CALL_SLEEP)
        if rate is not None:
            points.append((search_date, float(rate)))
    if failed:
        log.warning(
            "환율 %d일 실패 - 이번 실행에서 빠진다. 다음 실행이 같은 창을 다시 부른다: %s",
            len(failed), ", ".join(failed[:20]) + (" 외" if len(failed) > 20 else ""),
        )
    return points


def with_change_pct(series: dict[str, list[tuple[date, float]]]) -> list[dict]:
    """변수별 직전 관측일 대비 % — 첫 관측일 NULL, 결측일은 건너뛴 채 직전 관측 기준
    (mock 로직과 동일 규약)."""
    rows = []
    for variable, points in series.items():
        prev = None
        for obs_date, value in sorted(points):
            rows.append({
                "variable": variable,
                "obs_date": obs_date,
                "value": round(Decimal(value), 6),
                "change_pct": None if prev is None else round((value - prev) / prev * 100, 6),
            })
            prev = value
    return rows


def real_macro_rows(end: date, days: int, benchmark_symbols: dict | None = None) -> list[dict]:
    """매핑 변수 넷을 각자의 원천에서 받아 macro_daily 행으로. 원천이 셋이다:
    ECOS(rate) · KIS 해외 ETF(oil·gold) · 수출입은행(fx).

    벤치마크는 `benchmark_symbols`로 따로 받는다 — 실패했을 때 하는 일이 다르다.
    """
    ecos_key = os.environ.get("ECOS_API_KEY")
    if not ecos_key:
        raise SystemExit(
            "ECOS_API_KEY 없음 — https://ecos.bok.or.kr 오픈API에서 무료 발급 후 주입, "
            "또는 --mock으로 실행"
        )
    exim_key = os.environ.get("KOREAEXIM_API_KEY")
    if not exim_key:
        raise SystemExit(
            "KOREAEXIM_API_KEY 없음 — 수출입은행 오픈API에서 발급 후 주입, 또는 --mock으로 실행"
        )
    app_key, app_secret = os.environ.get("KIS_APP_KEY"), os.environ.get("KIS_APP_SECRET")
    if not app_key or not app_secret:
        raise SystemExit(
            "KIS_APP_KEY/KIS_APP_SECRET 없음 — 유가·금값 일봉 원천이다(T065). "
            "또는 --mock으로 실행"
        )

    start = end - timedelta(days=days)
    series = {v: fetch_ecos_series(ecos_key, v, start, end) for v in ECOS_SERIES}

    client = KisClient(app_key, app_secret)
    for variable, symbol in KIS_MACRO_SYMBOLS.items():
        points = fetch_overseas_daily(client, symbol, start, end)
        if not points:
            raise RuntimeError(
                f"KIS {variable}({symbol}) {start}~{end} 0건 — 티커·거래소 코드를 확인하라"
            )
        series[variable] = points

    for variable, symbol in (benchmark_symbols or {}).items():
        points = fetch_overseas_daily(client, symbol, start, end)
        if not points:
            # 세우지 않는다 — 이 명령은 새벽 체인의 첫 단계다. 여기서 죽으면 그날 뉴스가 없다.
            log.warning(
                "KIS %s(%s) %s~%s 0건 — 벤치마크라 체인을 세우지 않는다. 결손으로 남긴다",
                variable, symbol, start, end,
            )
            continue
        series[variable] = points

    series["fx"] = fetch_fx_series(exim_key, start, end)
    return with_change_pct(series)


def report_benchmark_gaps(cur, start: date, end: date, symbols=None) -> dict[str, list[date]]:
    """US 거래일인데 벤치마크 행이 없는 날을 세어 로그에 남긴다 (009 FR-004).

    <p><b>읽기만 한다.</b> 결손을 메우지 않는 것이 이 함수의 요점이다 — 값을 지어내면
    채점이 있지도 않은 기준선과 견주게 되고, 그 사실이 로그에도 남지 않는다.

    <p>세우지도 않는다. 이 조회는 새벽 체인의 첫 단계 안에 있고 벤치마크는 매핑 변수와
    무게가 다르다(`real_macro_rows` 주석). 결손이 많다는 것은 알려야 할 사실이지 그날
    뉴스를 통째로 버릴 이유가 아니다.
    """
    found: dict[str, list[date]] = {}
    for variable in symbols or KIS_BENCHMARK_SYMBOLS:
        cur.execute(SELECT_BENCHMARK_GAPS, {
            "variable": variable, "market": BENCHMARK_MARKET, "start": start, "end": end,
        })
        gaps = [row[0] for row in cur.fetchall()]
        found[variable] = gaps
        if gaps:
            log.warning(
                "macro_daily %s 결손 %d일 (%s 거래일인데 행이 없다, 채우지 않는다): %s",
                variable, len(gaps), BENCHMARK_MARKET,
                ", ".join(str(day) for day in gaps[:20]),
            )
        else:
            log.info("macro_daily %s 결손 0일 (%s ~ %s)", variable, start, end)
    return found


def _load_macro(cur, today: date, days: int, mock: bool) -> int:
    """매핑 변수 넷 + 벤치마크를 적재하고 벤치마크 결손을 센다. 새벽 체인 ①의 뒷부분이다.

    <p>`main()`에 인라인으로 있던 것을 뺐다. 결손 집계가 붙으면서 "적재하고 끝"이 아니게
    되었는데, `main()` 안에 있으면 그 단계가 실제로 도는지 테스트할 방법이 DB와 네트워크를
    함께 세우는 것뿐이다. `_load_fx_backfill`·`_load_derived_calendar`와 같은 모양이다.
    """
    rows = (
        mock_macro_rows(today, days) if mock
        else real_macro_rows(today, days, KIS_BENCHMARK_SYMBOLS)
    )
    cur.executemany(UPSERT_MACRO, rows)
    log.info("macro_daily upsert %d행", len(rows))
    # 목 매크로에는 벤치마크가 없다. 그대로 세면 US 거래일 전부가 결손으로 찍혀
    # 진짜 구멍이 그 안에 묻힌다.
    if not mock:
        report_benchmark_gaps(cur, today - timedelta(days=days), today)
    return len(rows)


def plan_window_replacement(
    rows: list[dict], succeeded: list[int], existing: dict[int, int]
) -> tuple[list[int], list[tuple[int, int, int]]]:
    """구간을 통째로 갈아도 되는 종목과, 줄어들어서 건너뛸 종목을 가른다.

    <p><b>줄어드는 교체를 막는 것이 이 함수의 전부다.</b> `DELETE` 후 `INSERT`인데 KIS
    페이징이 중간의 빈 응답에서 멈추면 짧지만 성공한 결과가 나온다. 그대로 지우면 550일이
    100일이 되고 1Y 차트 범위가 조용히 사라진다. 새벽마다 도는 경로라 한 번의 딸꾹질이
    그대로 굳는다.

    <p>받은 행이 더 적으면 지우지 않는다 — 받은 날짜는 upsert로 갱신되고 나머지 과거는
    남는다. 목 데이터의 공휴일 행이 살아남을 수는 있지만 1년치를 잃는 것보다 낫다.

    @param existing 종목별 현재 구간 행 수 (DB 조회 결과)
    @return (지워도 되는 company_id, 건너뛴 것 [(company_id, 받은 수, 기존 수)])
    """
    fetched: dict[int, int] = {}
    for row in rows:
        fetched[row["company_id"]] = fetched.get(row["company_id"], 0) + 1

    replaceable: list[int] = []
    skipped: list[tuple[int, int, int]] = []
    for company_id in succeeded:
        got, have = fetched.get(company_id, 0), existing.get(company_id, 0)
        if got >= have:
            replaceable.append(company_id)
        else:
            skipped.append((company_id, got, have))
    return replaceable, skipped


class DailyWindow(NamedTuple):
    """일봉이 받을 구간. `start`는 파생이지만 **여기서만 계산한다**.

    적재가 지우는 창(`DELETE_DAILY_WINDOW`)의 시작일이 조회 시작일과 어긋나면 요청하지 않은
    구간까지 지운다 — 소급으로 넣은 과거 행을 다음 실행이 먹는다. 호출부가 같은 뺄셈을 다시
    하면 언젠가 한쪽만 바뀌므로 세 값을 함께 돌려준다.
    """

    start: date
    end: date
    days: int


def resolve_daily_window(
    from_date: date | None, to_date: date | None, days: int, today: date
) -> DailyWindow:
    """`--from/--to`가 있으면 그 구간, 없으면 오늘부터 `days`.

    <p><b>`days`를 함께 돌려주는 것이 핵심이다.</b> 수집(`real_daily_prices`)과 목 생성
    (`mock_daily_prices`)이 둘 다 `(end, days)` 꼴을 쓰고 안에서 `start = end - days`를
    계산한다. 같은 구간을 그 꼴로도 주면 그 함수들을 손대지 않아도 된다 — 009 FR-002는
    구간 소급을 요구할 뿐 수집기를 새로 만들라고 하지 않는다.

    `--to`만 주는 것은 거절한다. 그러면 시작일이 `--days`에서 오는데, 끝을 옮기면서 길이는
    기본값에 맡기는 조합은 무엇을 의도했는지 읽히지 않는다.
    """
    if from_date is None and to_date is None:
        return DailyWindow(today - timedelta(days=days), today, days)
    if from_date is None:
        raise SystemExit("--to는 --from과 함께 쓴다 (시작일 없이 끝만 옮기지 않는다)")
    end = to_date or today
    if end < from_date:
        raise SystemExit(f"--to({end})가 --from({from_date})보다 앞이다")
    return DailyWindow(from_date, end, (end - from_date).days)


def replace_daily_window(
    cur, rows: list[dict], succeeded: list[int], window: DailyWindow
) -> list[tuple[int, int, int]]:
    """받아 온 종목의 `[window.start, window.end]`를 비우고 `rows`를 넣는다.

    호출자의 트랜잭션 안에서 돈다. 커밋은 호출자가 한다.

    <p><b>창 밖의 행은 어떤 경우에도 건드리지 않는다.</b> 소급을 여러 구간으로 나눠 돌리면
    뒤 구간에 이미 행이 있다. 세는 창과 지우는 창이 같은 `BETWEEN`이라야 줄어드는 교체
    가드(`plan_window_replacement`)가 같은 대상을 비교한다.

    실패한 종목의 기존 행은 건드리지 않는다 — 지우면 그 종목 차트가 통째로 사라진다.

    @return 줄어들어서 지우지 않고 덮어쓰기만 한 종목 [(company_id, 받은 수, 기존 수)]
    """
    existing: dict[int, int] = {}
    for company_id in succeeded:
        cur.execute(COUNT_DAILY_WINDOW, (company_id, window.start, window.end))
        existing[company_id] = cur.fetchone()[0]

    replaceable, skipped = plan_window_replacement(rows, succeeded, existing)
    for company_id in replaceable:
        cur.execute(DELETE_DAILY_WINDOW, (company_id, window.start, window.end))
    for company_id, got, have in skipped:
        log.warning(
            "company_id=%s 받은 행(%d)이 기존(%d)보다 적다 - 구간을 지우지 않고 "
            "덮어쓰기만 한다. KIS 응답이 잘렸을 수 있으니 확인하라",
            company_id, got, have,
        )
    cur.executemany(UPSERT_DAILY_PRICE, rows)
    return skipped


def _warn_short_history(rows: list[dict], succeeded: list[int]) -> None:
    """1Y 탭을 그리기에 거래일이 모자란 종목을 알린다.

    조용히 넘어가면 화면에서만 드러난다 — 1Y를 눌렀을 때 이동평균선이 앞부분에서 끊긴
    차트가 나오고, 왜 그런지는 코드를 읽어야 안다.
    """
    counts: dict[int, int] = {}
    for row in rows:
        counts[row["company_id"]] = counts.get(row["company_id"], 0) + 1
    short = [cid for cid in succeeded if counts.get(cid, 0) < MIN_TRADING_DAYS_FOR_1Y]
    if short:
        log.warning(
            "거래일 %d일 미만 %d종목 - 1Y 탭의 MA60이 앞부분에서 끊긴다 (company_id: %s)",
            MIN_TRADING_DAYS_FOR_1Y, len(short),
            ", ".join(str(cid) for cid in short[:10]) + ("..." if len(short) > 10 else ""),
        )


# ── 과거 환율 소급 (009 FR-003) ──────────────────────────────────────────────────


def resolve_fx_range(
    from_date: date | None, to_date: date | None, only: set[str], mock: bool, today: date
) -> tuple[date, date] | None:
    """`--only fx_rate`의 구간. fx_rate가 아니면 None. 수출입은행을 부르기 전에 거절한다.

    - 구간 없이 fx_rate만 주면 거절 — 오늘 고시는 실시간 데몬의 일이고 이 경로는 소급 전용이다
    - 다른 대상과 섞으면 거절(달력 해석기가 이미 거르지만 구간이 없을 때도 막는다)
    - `--mock`이면 거절 — 목 환율을 운영 표에 넣을 이유가 없다
    - `--to`가 오늘 이후면 거절 — 오늘 11:00 고시는 데몬이 넣는다. 겹치면 경합이 생긴다
    """
    if "fx_rate" not in only:
        return None
    if only != {"fx_rate"}:
        raise SystemExit("fx_rate는 다른 --only 대상과 섞지 않는다 (009 FR-003)")
    if from_date is None or to_date is None:
        raise SystemExit("--only fx_rate는 --from과 --to를 함께 준다 (과거 환율 소급 전용)")
    if mock:
        raise SystemExit("--mock으로는 환율을 소급하지 않는다")
    if to_date < from_date:
        raise SystemExit(f"--to({to_date})가 --from({from_date})보다 앞이다")
    if to_date >= today:
        raise SystemExit(
            f"--to({to_date})는 오늘({today})보다 앞이어야 한다 — 오늘 고시는 실시간 데몬 몫이다"
        )
    return from_date, to_date


def fx_as_of_epoch(day: date) -> int:
    """그날 11:00 KST 고시 시각의 epoch 초. `INSERT_FX_RATE`의 `to_timestamp(%s)`에 넣는다."""
    announced = datetime.combine(day, time(fx_koreaexim.ANNOUNCE_HOUR, 0), tzinfo=fx_koreaexim.KST)
    return int(announced.timestamp())


def plan_fx_dates(
    start: date,
    end: date,
    existing: set[date],
    no_announcement: set[date],
    kr_trading: dict[date, bool],
) -> list[date]:
    """부를 날짜 목록 — 평일만, **최근 날짜부터**.

    - 이미 `fx_rate`에 행이 있는 날은 부르지 않는다(seed 행 포함). 재개의 기준은 DB다
    - 고시 없음 기록에 있는 날은 **달력도 휴장일일 때만** 건너뛴다. 기록 파일이 틀려도 거래일을
      영영 안 부르는 일이 없게 한다
    - 최근부터 부르는 이유: 하루 상한에 걸려 멈춰도 과거 모의투자가 먼저 쓸 구간부터 채워진다
    """
    days = []
    day = end
    while day >= start:
        if (
            day.weekday() < 5
            and day not in existing
            and not (day in no_announcement and kr_trading.get(day) is False)
        ):
            days.append(day)
        day -= timedelta(days=1)
    return days


class FxCollected(NamedTuple):
    rows: list[tuple[int, str, str]]
    no_announcement: list[date]
    suspicious_empty: list[date]
    calls: int
    stop: str | None


def collect_fx_rates(
    days: list[date],
    lookup,
    kr_trading: dict[date, bool],
    max_calls: int,
    flush,
    max_consecutive_empty: int = FX_MAX_CONSECUTIVE_EMPTY,
    commit_every: int = FX_COMMIT_EVERY,
) -> FxCollected:
    """날짜마다 고시를 받아 행과 고시 없음을 모은다. 네트워크·DB는 `lookup`·`flush`로 받는다.

    응답 처리
    - 고시값 → 행 `(epoch, rate, 'koreaexim')`
    - 빈 배열 + KR 휴장일 → 고시 없음(정상). 기록해 두면 다음 실행이 다시 부르지 않는다
    - 빈 배열 + KR 거래일(또는 달력에 없는 날) → 의심. 행도 기록도 남기지 않아 다음 실행이 다시
      부른다. **연속 `max_consecutive_empty`번이면 멈춘다** — 사이에 낀 휴일은 연속을 끊지 않는다
    - 오류(RESULT≠1·빈 본문·HTTP 4xx·연결 실패) → 그 자리에서 멈춘다

    `flush(rows, no_announcement)`는 `commit_every`번 조회마다와 끝에서 부른다. 멈춘 경우에도
    그때까지 받은 것은 flush한다.
    """
    rows: list[tuple[int, str, str]] = []
    no_announcement: list[date] = []
    suspicious: list[date] = []
    pending_rows: list[tuple[int, str, str]] = []
    pending_no: list[date] = []
    calls = 0
    streak = 0
    stop = None

    for day in days:
        if calls >= max_calls:
            stop = f"하루 상한 {max_calls}회 도달"
            break
        result = lookup(day)
        calls += 1
        if result.status == fx_koreaexim.FX_RATE:
            row = (fx_as_of_epoch(day), result.rate, FX_SOURCE)
            rows.append(row)
            pending_rows.append(row)
            streak = 0
        elif result.status == fx_koreaexim.FX_EMPTY:
            if kr_trading.get(day) is False:
                no_announcement.append(day)
                pending_no.append(day)
            else:
                suspicious.append(day)
                streak += 1
                if streak >= max_consecutive_empty:
                    stop = f"거래일 빈 응답 {streak}회 연속 (마지막 {day})"
                    break
        else:
            stop = f"수출입은행 오류 {day}: {result.detail}"
            break
        if calls % commit_every == 0:
            flush(pending_rows, pending_no)
            pending_rows, pending_no = [], []
        time_mod.sleep(FX_CALL_SLEEP)

    flush(pending_rows, pending_no)
    return FxCollected(rows, no_announcement, suspicious, calls, stop)


def read_no_announcement(path: str | None) -> set[date]:
    """고시 없음 기록 파일 → 날짜 집합. 파일이 없거나 줄이 깨졌어도 **데이터는 안전하다**.

    이 파일은 호출을 줄이는 용도뿐이다. 잃어버리면 휴일을 다시 부를 뿐이고, 틀린 날짜가 들어
    있어도 `plan_fx_dates`가 달력 휴장일일 때만 건너뛰므로 거래일을 놓치지 않는다.
    """
    if not path or not os.path.exists(path):
        return set()
    days = set()
    with open(path, encoding="utf-8") as f:
        for line in f:
            text = line.strip()
            if not text:
                continue
            try:
                days.add(date.fromisoformat(text))
            except ValueError:
                log.warning("고시 없음 기록의 깨진 줄을 무시한다: %r", text)
    return days


def append_no_announcement(path: str | None, days: list[date]) -> None:
    """고시 없음 날짜를 추가만 한다. DB 커밋 뒤에 부른다 — 순서가 뒤집혀도 잃는 것은 호출뿐이다."""
    if not path or not days:
        return
    with open(path, "a", encoding="utf-8") as f:
        for day in days:
            f.write(f"{day.isoformat()}\n")
        f.flush()
        os.fsync(f.fileno())


def _load_fx_backfill(
    conn, cur, start: date, end: date, max_calls: int, state_file: str | None
) -> None:
    """과거 환율 소급 (009 FR-003). 끝나면 요약을 로그로 남기고, 오류로 멈췄으면 종료 코드 1."""
    auth_key = os.environ.get("KOREAEXIM_API_KEY")
    if not auth_key:
        raise SystemExit("KOREAEXIM_API_KEY 없음 — 과거 환율 소급 원천이다")

    cur.execute(
        "SELECT DISTINCT (as_of AT TIME ZONE 'Asia/Seoul')::date FROM fx_rate "
        "WHERE (as_of AT TIME ZONE 'Asia/Seoul')::date BETWEEN %s AND %s",
        (start, end),
    )
    existing = {row[0] for row in cur.fetchall()}
    cur.execute(
        "SELECT cal_date, is_trading_day FROM market_calendar "
        "WHERE market = 'KR' AND cal_date BETWEEN %s AND %s",
        (start, end),
    )
    kr_trading = dict(cur.fetchall())
    no_announcement = read_no_announcement(state_file)
    days = plan_fx_dates(start, end, existing, no_announcement, kr_trading)
    cur.execute("SELECT count(*) FROM fx_rate")
    before = cur.fetchone()[0]
    conn.commit()
    log.info(
        "fx_rate 소급 시작 — %s ~ %s · 기존 %d일 · 고시 없음 기록 %d일 · 부를 날 %d · 상한 %d",
        start, end, len(existing), len(no_announcement), len(days), max_calls,
    )

    def flush(rows, no_days):
        if rows:
            cur.executemany(INSERT_FX_RATE, rows)
        conn.commit()
        append_no_announcement(state_file, no_days)

    collected = collect_fx_rates(
        days, lambda day: fx_koreaexim.lookup_rate(auth_key, day.strftime("%Y%m%d")),
        kr_trading, max_calls, flush,
    )
    cur.execute("SELECT count(*) FROM fx_rate")
    after = cur.fetchone()[0]
    conn.commit()
    remaining = len(days) - collected.calls
    log.info(
        "fx_rate 소급 끝 — 호출 %d · 고시 %d · 새 행 %d · 고시 없음 %d · "
        "거래일 빈 응답 %d · 남은 날 %d",
        collected.calls, len(collected.rows), after - before, len(collected.no_announcement),
        len(collected.suspicious_empty), remaining,
    )
    if collected.suspicious_empty:
        log.warning(
            "거래일인데 고시가 없던 날(다음 실행이 다시 부른다): %s",
            ", ".join(d.isoformat() for d in collected.suspicious_empty[:20]),
        )
    if collected.rows:
        newest = max(r[0] for r in collected.rows)
        oldest = min(r[0] for r in collected.rows)
        log.info(
            "받은 고시 구간 %s ~ %s",
            datetime.fromtimestamp(oldest, fx_koreaexim.KST).date(),
            datetime.fromtimestamp(newest, fx_koreaexim.KST).date(),
        )
    if collected.stop and not collected.stop.startswith("하루 상한"):
        raise SystemExit(f"fx_rate 소급 중단 — {collected.stop} (받은 것까지 커밋했다)")
    if collected.stop:
        log.info("%s — 남은 %d일은 다음 실행이 이어서 받는다", collected.stop, remaining)


COUNT_CALENDAR_RANGE = (
    "SELECT market, count(*) FROM market_calendar WHERE cal_date BETWEEN %s AND %s GROUP BY market"
)


def _load_derived_calendar(cur, start: date, end: date) -> None:
    """KIS 일봉에서 과거 거래일 달력을 유도해 **없는 날짜만** 넣는다 (009 FR-001).

    <p><b>일봉을 적재하지 않는다.</b> 조회만 하고 거래일 판정에 쓴 뒤 버린다. 일봉 소급
    적재는 FR-002이고 여기서 섞지 않는다 — `real_daily_prices`를 부르는 것은 같은 조회·필터
    (거래량 0 제외)를 쓰기 위해서다.
    """
    cur.execute("SELECT id, market, code FROM company ORDER BY id")
    companies = cur.fetchall()
    company_market = {company_id: market for company_id, market, _ in companies}
    universe = {m: sum(1 for _, market, _ in companies if market == m) for m in MARKET_HOURS}

    log.info("과거 달력 유도 시작 — %s ~ %s, 종목 %s", start, end, universe)
    price_rows, succeeded_ids, failed = real_daily_prices(
        make_client(), companies, end, (end - start).days
    )
    succeeded = {market: 0 for market in MARKET_HOURS}
    for company_id in succeeded_ids:
        succeeded[company_market[company_id]] += 1
    if failed:
        log.warning("일봉 실패 종목 %d개 (합집합에서 빠진다): %s", len(failed), ", ".join(failed))

    trading_days = observed_trading_days(price_rows, company_market)
    check_derived_calendar(start, end, trading_days, succeeded, universe)

    rows = derived_calendar_rows(start, end, trading_days)
    cur.execute(COUNT_CALENDAR_RANGE, (start, end))
    before = dict(cur.fetchall())
    cur.executemany(INSERT_CALENDAR_IF_ABSENT, rows)
    cur.execute(COUNT_CALENDAR_RANGE, (start, end))
    after = dict(cur.fetchall())
    for market in MARKET_HOURS:
        closed = sum(
            1 for r in rows
            if r["market"] == market and not r["is_trading_day"] and r["cal_date"].weekday() < 5
        )
        log.info(
            "market_calendar %s 유도 - 구간 %d일 · 거래일 %d · 평일 휴장 %d · "
            "기존 행 %d(보존) · 새로 넣은 행 %d",
            market, (end - start).days + 1, len(trading_days[market]), closed,
            before.get(market, 0), after.get(market, 0) - before.get(market, 0),
        )


# ── 미래 구간 휴장일 동기화 (009 FR-001 T004c) ─────────────────────────────────
#
# 원천은 `{시장: (조회한 날짜, 휴장이라고 본 날짜)}` 모양으로 맞춘다. **"조회한 날짜"를
# 따로 들고 다니는 것이 이 설계의 핵심이다** — 원천이 말하지 않은 날을 "거래일이라고
# 했다"로 읽으면, 응답이 일부만 온 날에 그 구간이 통째로 열려 버린다.

Source = dict[str, tuple[set[date], set[date]]]


def _weekdays(start: date, end: date) -> set[date]:
    """구간의 평일. 주말은 어느 원천도 다루지 않고 이미 비거래일이다."""
    span = (end - start).days
    return {d for i in range(span + 1) if (d := start + timedelta(days=i)).weekday() < 5}


def file_holiday_source(start: date, end: date, path=None) -> Source:
    """커밋된 `market_holidays.csv` → 원천 (009 plan R1-b의 US 단독 원천, KR 교차 확인).

    **파일이 담지 않는 해는 조회 범위에서 뺀다.** 2028년까지 있는 파일에 2029년을 물으면
    "휴장일 0건"이 오는데, 그것을 "전부 거래일"로 읽으면 그 해가 통째로 열린다.
    """
    loaded = load_holidays(path)
    out: Source = {}
    for market, days in loaded.items():
        years = {day.year for day in days}
        if not years:
            continue
        covered = {d for d in _weekdays(start, end) if min(years) <= d.year <= max(years)}
        if covered:
            out[market] = (covered, {d for d in days if d in covered})
    return out


def kis_holiday_source(start: date, end: date, client) -> Source:
    """KIS 국내휴장일조회 → KR 원천. 빈 응답은 "전부 거래일"이 아니라 "모른다"다."""
    opened = fetch_kr_holidays(client, start, end)
    covered = {day for day in opened if day.weekday() < 5}
    if not covered:
        return {}
    return {"KR": (covered, {day for day in covered if not opened[day]})}


def merge_holiday_sources(*sources: Source) -> Source:
    """원천 여럿을 합친다. **휴장이 이긴다** — 하나라도 휴장이라 하면 휴장이다.

    KR에서 KIS와 `holidays`가 4건 갈린다(2027-05-03 · 2027-07-19 · 2028-04-12 ·
    2028-10-05, 전부 대체공휴일과 선거일이다). KIS는 확정된 달력을 주고 라이브러리는 법
    규칙으로 앞날을 계산하므로, 가까워져야 지정되는 날은 KIS에 늦게 들어온다.
    **거래일로 잘못 넣는 쪽이 되돌리기 어렵다**(plan R1-b).
    """
    merged: Source = {}
    for source in sources:
        for market, (covered, closed) in source.items():
            have_covered, have_closed = merged.get(market, (set(), set()))
            merged[market] = (have_covered | covered, have_closed | closed)
    return merged


def plan_holiday_sync(
    existing: dict[tuple[str, date], bool], sources: Source
) -> tuple[list[tuple[str, date]], list[tuple[str, date]]]:
    """(거래일 → 휴장일로 고칠 행, 사람이 볼 검토 목록).

    검토 목록은 **저장된 휴장일을 원천이 거래일이라고 부르는 날**이다. 적용하지 않는다 —
    원천에서 날짜가 빠진 것이 오류일 수 있고, 시드와 T005 소급 적재가 넣은 휴장일을
    원천이 알지 못할 수도 있다.
    """
    apply_rows, review = [], []
    for (market, day), trading in sorted(existing.items()):
        source = sources.get(market)
        if source is None or day not in source[0]:
            continue  # 원천이 말하지 않은 시장·날짜는 건드리지 않는다
        closed = day in source[1]
        if trading and closed:
            apply_rows.append((market, day))
        elif not trading and not closed:
            review.append((market, day))
    return apply_rows, review


def check_holiday_sync(apply_rows: list[tuple[str, date]]) -> None:
    """상한을 넘으면 **한 행도 적용하지 않고** 멈춘다.

    365일 구간에서 시장별 연간 상한을 넘는 교정이 나오는 것은 휴장일이 늘어난 것이
    아니라 원천 응답이 잘못 온 것이다. `check_derived_calendar`가 과거 유도에서 쓰는
    판단과 같다.
    """
    for market, limit in MAX_HOLIDAY_SYNC_UPDATES.items():
        count = sum(1 for m, _ in apply_rows if m == market)
        if count > limit:
            raise RuntimeError(
                f"{market} 휴장일 동기화가 {count}일을 닫으려 한다 — 연 {limit}일을 넘으므로 "
                "원천 응답이 잘못 온 것으로 보고 한 행도 적용하지 않는다"
            )


def sync_future_holidays(cur, today: date, client=None, holiday_file=None) -> tuple[int, int]:
    """오늘~+365일의 미래 휴장일을 원천과 맞춘다. (적용한 행 수, 검토 대상 수).

    `client`가 없으면 KR은 커밋된 파일만 본다 — KIS 키가 없는 환경에서도 US가 돌아간다.
    """
    end = today + timedelta(days=HOLIDAY_SYNC_HORIZON_DAYS)
    sources = [file_holiday_source(today, end, holiday_file)]
    if client is not None:
        sources.append(kis_holiday_source(today, end, client))
    merged = merge_holiday_sources(*sources)
    if not merged:
        log.warning("휴장일 동기화 - 원천을 하나도 읽지 못했다. 기존 행을 그대로 둔다")
        return 0, 0

    cur.execute(SELECT_CALENDAR_RANGE, (today, end))
    existing = {(market, cal_date): trading for market, cal_date, trading in cur.fetchall()}

    apply_rows, review = plan_holiday_sync(existing, merged)
    check_holiday_sync(apply_rows)
    if apply_rows:
        cur.executemany(UPDATE_CALENDAR_TO_CLOSED, [
            {"market": market, "cal_date": day, "floor": today} for market, day in apply_rows
        ])
    for market, limit in sorted(MAX_HOLIDAY_SYNC_UPDATES.items()):
        closed = sum(1 for m, _ in apply_rows if m == market)
        log.info(
            "휴장일 동기화 %s - %s ~ %s · 원천이 답한 평일 %d · 거래일→휴장일 %d (상한 %d)",
            market, today, end, len(merged.get(market, (set(), set()))[0]), closed, limit,
        )
    if review:
        # 적용하지 않는다. 사람이 보라고 남기는 줄이다 — 원천과 저장된 행이 어긋난 곳이다.
        log.warning(
            "휴장일 동기화 검토 대상 %d건 (저장은 휴장인데 원천은 거래일이라 한다, 적용하지 "
            "않았다): %s", len(review), ", ".join(f"{m} {d}" for m, d in review[:20]),
        )
    return len(apply_rows), len(review)


def _run_holiday_sync(cur, today: date) -> None:
    """새벽 체인에서 부르는 껍데기. **어떤 실패도 위로 올리지 않는다.**

    `pipeline-daily.sh`의 ①은 `set -eu` 아래라 여기서 예외가 나가면 체인이 멈추고
    그날 뉴스가 통째로 안 만들어진다. 달력 적재는 이미 끝났고 동기화는 그 위의 교정이라,
    실패하면 기존 행이 그대로 남을 뿐이다 — 멈출 만한 무게가 아니다.

    `SystemExit`까지 잡는 것은 `make_client`가 키가 없을 때 그것을 던지기 때문이다.
    """
    client = None
    try:
        client = make_client()
    except SystemExit as e:
        log.warning("휴장일 동기화 - KIS 키가 없어 KR은 커밋된 파일만 본다 (%s)", e)
    except Exception:
        log.exception("휴장일 동기화 - KIS 클라이언트를 만들지 못했다. KR은 파일만 본다")
    try:
        sync_future_holidays(cur, today, client=client)
    except Exception:
        log.exception("휴장일 동기화 실패 - 기존 행을 그대로 두고 체인을 계속한다")


def main() -> None:
    parser = argparse.ArgumentParser(description="배치 수집 — 캘린더·일봉·매크로")
    parser.add_argument("--only", default="calendar,daily_price,macro",
                        help="쉼표 구분: calendar,daily_price,macro · 환율 소급은 fx_rate "
                             "단독 · 지수 소급은 benchmark 단독")
    parser.add_argument("--mock", action="store_true", help="목 데이터 생성 (원천 API 미계약)")
    parser.add_argument("--days", type=int, default=550, help="일봉·매크로 소급 일수 (약 1.5년)")
    parser.add_argument("--from", dest="from_date", default=None, metavar="YYYY-MM-DD",
                        help="구간 시작일. --only calendar(과거 달력 유도, 009 FR-001) 또는 "
                             "--only daily_price(일봉 소급, 009 FR-002) 하나와만 쓴다")
    parser.add_argument("--to", dest="to_date", default=None, metavar="YYYY-MM-DD",
                        help="구간 종료일. calendar·fx_rate는 필수이고 오늘보다 앞이어야 한다. "
                             "daily_price는 생략하면 오늘")
    parser.add_argument("--max-calls", type=int, default=FX_BACKFILL_MAX_CALLS,
                        help="fx_rate 소급의 수출입은행 호출 상한 (기본 500, 009 FR-003)")
    parser.add_argument("--no-announcement-file", default=None, metavar="PATH",
                        help="fx_rate 소급의 고시 없음 기록 파일. 없어도 데이터는 안전하다")
    parser.add_argument(
        "--probe", default=None, metavar="CODE",
        help="종목 하나의 일봉 최근 10행만 찍고 종료 — DB를 건드리지 않는다. "
             "국내 엔드포인트가 미검증이라 전체 백필 전에 응답 모양을 눈으로 확인한다",
    )
    args = parser.parse_args()
    only = set(args.only.split(","))

    logging.basicConfig(level=logging.INFO)
    today = date.today()
    from_date = date.fromisoformat(args.from_date) if args.from_date else None
    to_date = date.fromisoformat(args.to_date) if args.to_date else None
    # 구간 인자의 뜻은 --only가 정한다. 달력 해석기가 조합 전체를 먼저 거르고(섞음·매크로
    # 거절), `--only daily_price`일 때만 일봉 창에 구간을 넘긴다. 둘 다 KIS를 부르기 전이다.
    calendar_range = resolve_calendar_range(from_date, to_date, only, args.mock, today)
    fx_range = resolve_fx_range(from_date, to_date, only, args.mock, today)
    benchmark_range = resolve_benchmark_range(from_date, to_date, only, args.mock, today)
    daily_range = (from_date, to_date) if only == {"daily_price"} else (None, None)
    window = resolve_daily_window(*daily_range, args.days, today)

    # --probe는 DB도 PG_DSN도 필요 없다. 키만 있으면 응답을 볼 수 있어야 한다.
    if args.probe:
        market = "KR" if args.probe.isdigit() else "US"
        points = fetch_daily(make_client(), market, args.probe, today - timedelta(days=30), today)
        # 출력은 ASCII 기호만 쓴다 - Windows 콘솔이 cp949라 em dash 하나에 죽는다.
        print(f"{market}:{args.probe} - {len(points)}행")
        for trade_date, close_local, volume in points[-10:]:
            print(f"  {trade_date}  종가 {close_local:>12,.2f}  거래량 {volume:>12,}")
        if not points:
            print("0건 - price_kis.py 상단의 경로, TR ID, 필드명 상수를 KIS 문서와 대조하라")
        return

    if not config.PG_DSN:
        raise SystemExit("PG_DSN 없음")

    with pg.connect(config.PG_DSN) as conn, conn.cursor() as cur:
        if fx_range is not None:
            _load_fx_backfill(
                conn, cur, *fx_range, args.max_calls, args.no_announcement_file
            )
            return
        if benchmark_range is not None:
            _load_benchmark(cur, *benchmark_range)
            conn.commit()
            return
        if "calendar" in only and calendar_range is not None:
            _load_derived_calendar(cur, *calendar_range)
        elif "calendar" in only:
            rows = calendar_rows(today)
            cur.executemany(INSERT_CALENDAR_IF_ABSENT, rows)
            log.info("market_calendar 없는 날짜만 삽입 %d행 시도 (기존 행·휴장일 보존)", len(rows))
            # 적재 **뒤에** 돈다. 없는 날짜를 넣는 것과 이미 있는 행을 고치는 것은 서로
            # 다른 일이고, 순서가 바뀌면 방금 넣은 거래일 행이 동기화를 지나치게 된다.
            #
            # `--mock`에서는 건너뛴다. 목 달력에 실제 휴장일을 섞으면 그 환경의 달력이
            # 어느 쪽 규칙을 따르는지 알 수 없게 된다(`resolve_calendar_range`가 과거
            # 유도에서 `--mock`을 거절하는 것과 같은 이유다). 운영 pm은 실모드로 돈다.
            if not args.mock:
                _run_holiday_sync(cur, today)

        if "daily_price" in only:
            cur.execute("SELECT id, market, code FROM company ORDER BY id")
            companies = cur.fetchall()
            if args.mock:
                rows = mock_daily_prices(companies, window.end, window.days)
                cur.executemany(UPSERT_DAILY_PRICE, rows)
                log.info("daily_price upsert %d행 (목)", len(rows))
            else:
                rows, succeeded, failed = real_daily_prices(
                    make_client(), companies, window.end, window.days
                )
                # 받아 온 종목만 구간을 비우고 다시 넣는다. 실패한 종목의 기존 행은 건드리지
                # 않는다 — 지우면 그 종목 차트가 통째로 사라진다.
                #
                # **줄어드는 교체는 하지 않는다**(COUNT_DAILY_WINDOW 주석). 받은 행이 지금
                # 있는 것보다 적으면 지우지 않고 덮어쓰기만 한다 — 받은 날짜는 갱신되고
                # 나머지 과거는 남는다. 목 데이터의 공휴일 행이 살아남을 수는 있지만,
                # 1년치 차트를 잃는 것보다 낫다.
                replace_daily_window(cur, rows, succeeded, window)
                log.info(
                    "daily_price 실데이터 %d행 · 성공 %d종목 · 실패 %d종목",
                    len(rows), len(succeeded), len(failed),
                )
                if failed:
                    log.warning("실패 종목(옛 데이터가 그대로 남는다): %s", ", ".join(failed))
                _warn_short_history(rows, succeeded)

        if "macro" in only:
            _load_macro(cur, today, args.days, args.mock)

        conn.commit()


if __name__ == "__main__":
    main()
