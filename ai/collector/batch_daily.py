"""배치 수집기 (T039, FR-002) — market_calendar·daily_price·macro_daily upsert.

사용: python -m collector.batch_daily [--only calendar,daily_price,macro] [--mock]

- market_calendar: 오늘부터 1년, KR·US. open/close는 현지 개장 시간을 zoneinfo로 만든
  aware datetime — 서머타임은 TIMESTAMPTZ가 흡수한다(001 스키마 주석).
- daily_price: 종목별 일봉 (기본 550일 ≈ 1.5년). --mock = 시드 고정 랜덤워크.
- macro_daily: 금리·유가·환율·금값 4변수, change_pct = 전일 대비 %(첫날 NULL).
- 멱등: 전부 자연키 upsert (ON CONFLICT DO UPDATE) — 재실행 안전 (FR-027).

실데이터 원천(KIS 일봉·매크로 API)은 키·계약 확정 후 —
현재는 --mock만 동작한다(quickstart US2 시나리오 5·6 검증용).
"""

import argparse
import logging
import random
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

from common import config, pg

log = logging.getLogger("batch_daily")

MARKET_HOURS = {  # (tz, open, close) — 현지 시각, DST는 zoneinfo가 처리
    "KR": (ZoneInfo("Asia/Seoul"), time(9, 0), time(15, 30)),
    "US": (ZoneInfo("America/New_York"), time(9, 30), time(16, 0)),
}
MACRO_VARIABLES = ("rate", "oil", "fx", "gold")  # 001 macro_daily CHECK
MOCK_MACRO_BASE = {"rate": 3.5, "oil": 78.0, "fx": 1390.0, "gold": 2650.0}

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
            if not args.mock:
                raise SystemExit("macro 실데이터 원천 미계약 — --mock으로 실행")
            rows = mock_macro_rows(today, args.days)
            cur.executemany(UPSERT_MACRO, rows)
            log.info("macro_daily upsert %d행", len(rows))

        conn.commit()


if __name__ == "__main__":
    main()
