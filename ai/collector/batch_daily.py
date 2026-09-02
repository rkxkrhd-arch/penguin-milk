"""배치 수집기 (T039, FR-002) — market_calendar·daily_price·macro_daily upsert.

사용: python -m collector.batch_daily [--only calendar,daily_price,macro] [--mock]

- market_calendar: 오늘부터 1년, KR·US. open/close는 현지 개장 시간을 zoneinfo로 만든
  aware datetime — 서머타임은 TIMESTAMPTZ가 흡수한다(001 스키마 주석).
- daily_price: 종목별 일봉 (기본 550일 ≈ 1.5년). --mock = 시드 고정 랜덤워크.
- macro_daily: 금리·유가·환율·금값 4변수, change_pct = 직전 관측일 대비 %(첫날 NULL).
  실모드(T063, S15P21E103-129 결정 2): rate·oil·gold = 한국은행 ECOS StatisticSearch,
  fx = 수출입은행(collector.fx_koreaexim 재사용, searchdate 소급).
- 멱등: 전부 자연키 upsert (ON CONFLICT DO UPDATE) — 재실행 안전 (FR-027).

daily_price 실데이터 원천(KIS 일봉)은 키·계약 확정 후 — --mock만 동작.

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
from zoneinfo import ZoneInfo

from collector.fx_koreaexim import fetch_rate
from common import config, pg

log = logging.getLogger("batch_daily")

MARKET_HOURS = {  # (tz, open, close) — 현지 시각, DST는 zoneinfo가 처리
    "KR": (ZoneInfo("Asia/Seoul"), time(9, 0), time(15, 30)),
    "US": (ZoneInfo("America/New_York"), time(9, 30), time(16, 0)),
}
MACRO_VARIABLES = ("rate", "oil", "fx", "gold")  # 001 macro_daily CHECK
MOCK_MACRO_BASE = {"rate": 3.5, "oil": 78.0, "fx": 1390.0, "gold": 2650.0}

ECOS_API_URL = "https://ecos.bok.or.kr/api/StatisticSearch"
FX_CALL_SLEEP = 0.1  # 수출입은행 일 1,000회 한도 — 550콜이면 여유지만 호출 간 예의
# ECOS 통계코드·항목코드 후보 — 무료 키 미발급으로 전부 미검증.
# 키 발급 후 실호출로 확정 필요 (S15P21E103-129)
ECOS_SERIES = {  # variable: (통계코드, 주기, 항목코드)
    "rate": ("722Y001", "D", "0101000"),  # 한국은행 기준금리 — 키 발급 후 실호출로 확정 필요 (S15P21E103-129)
    "oil": ("902Y003", "D", "A0011"),     # 국제유가(두바이유) — 키 발급 후 실호출로 확정 필요 (S15P21E103-129)
    "gold": ("902Y003", "D", "A0021"),    # 국제 금 가격 — 키 발급 후 실호출로 확정 필요 (S15P21E103-129)
}

UPSERT_CALENDAR = """
INSERT INTO market_calendar (market, cal_date, is_trading_day, open_at, close_at)
VALUES (%(market)s, %(cal_date)s, %(is_trading_day)s, %(open_at)s, %(close_at)s)
ON CONFLICT (market, cal_date) DO UPDATE SET
    is_trading_day = EXCLUDED.is_trading_day,
    open_at = EXCLUDED.open_at, close_at = EXCLUDED.close_at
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


def calendar_rows(start: date, days: int = 365) -> list[dict]:
    """KR·US 캘린더. 주말만 비거래일 — 공휴일 목록은 실데이터 원천 확정 시 반영."""
    rows = []
    for offset in range(days):
        cal_date = start + timedelta(days=offset)
        trading = cal_date.weekday() < 5
        for market, (tz, open_t, close_t) in MARKET_HOURS.items():
            rows.append({
                "market": market,
                "cal_date": cal_date,
                "is_trading_day": trading,
                "open_at": datetime.combine(cal_date, open_t, tz) if trading else None,
                "close_at": datetime.combine(cal_date, close_t, tz) if trading else None,
            })
    return rows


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
        try:
            points.append((datetime.strptime(raw_time, "%Y%m%d").date(), float(raw_value)))
        except ValueError:
            continue
    return points


def fetch_ecos_series(api_key: str, variable: str, start: date, end: date) -> list[tuple[date, float]]:
    stat_code, cycle, item_code = ECOS_SERIES[variable]
    url = "/".join([
        ECOS_API_URL, api_key, "json", "kr", "1", str((end - start).days + 1),
        stat_code, cycle, start.strftime("%Y%m%d"), end.strftime("%Y%m%d"), item_code,
    ])
    request = urllib.request.Request(url, headers={"User-Agent": "penguin-milk-collector"})
    with urllib.request.urlopen(request, timeout=30) as response:
        return parse_ecos_rows(json.loads(response.read()))


def fetch_fx_series(auth_key: str, start: date, end: date) -> list[tuple[date, float]]:
    """수출입은행 고시 소급 — 날짜별 fetch_rate 호출(fx_koreaexim 재사용).
    비영업일은 빈 배열 → None → 그 날짜 스킵(행 없음). 주말은 호출 자체를 생략."""
    points = []
    for offset in range((end - start).days + 1):
        search_date = start + timedelta(days=offset)
        if search_date.weekday() >= 5:
            continue
        rate = fetch_rate(auth_key, search_date.strftime("%Y%m%d"))
        if rate is not None:
            points.append((search_date, float(rate)))
        time_mod.sleep(FX_CALL_SLEEP)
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


def real_macro_rows(end: date, days: int) -> list[dict]:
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
    start = end - timedelta(days=days)
    series = {v: fetch_ecos_series(ecos_key, v, start, end) for v in ECOS_SERIES}
    series["fx"] = fetch_fx_series(exim_key, start, end)
    return with_change_pct(series)


def main() -> None:
    parser = argparse.ArgumentParser(description="배치 수집 — 캘린더·일봉·매크로")
    parser.add_argument("--only", default="calendar,daily_price,macro",
                        help="쉼표 구분: calendar,daily_price,macro")
    parser.add_argument("--mock", action="store_true", help="목 데이터 생성 (원천 API 미계약)")
    parser.add_argument("--days", type=int, default=550, help="일봉·매크로 소급 일수 (약 1.5년)")
    args = parser.parse_args()
    only = set(args.only.split(","))

    logging.basicConfig(level=logging.INFO)
    if not config.PG_DSN:
        raise SystemExit("PG_DSN 없음")
    today = date.today()

    with pg.connect(config.PG_DSN) as conn, conn.cursor() as cur:
        if "calendar" in only:
            rows = calendar_rows(today)
            cur.executemany(UPSERT_CALENDAR, rows)
            log.info("market_calendar upsert %d행", len(rows))

        if "daily_price" in only:
            if not args.mock:
                raise SystemExit(
                    "daily_price 실데이터 원천 미계약 — --mock으로 실행 (KIS 일봉은 키 발급 후)"
                )
            cur.execute("SELECT id, market, code FROM company ORDER BY id")
            rows = mock_daily_prices(cur.fetchall(), today, args.days)
            cur.executemany(UPSERT_DAILY_PRICE, rows)
            log.info("daily_price upsert %d행", len(rows))

        if "macro" in only:
            rows = mock_macro_rows(today, args.days) if args.mock else real_macro_rows(today, args.days)
            cur.executemany(UPSERT_MACRO, rows)
            log.info("macro_daily upsert %d행", len(rows))

        conn.commit()


if __name__ == "__main__":
    main()
