"""market_calendar 일일 갱신이 기존 휴장일을 지우지 않는다 (S15P21E103-233 회귀).

새벽 체인 ①은 매일 `calendar_rows(today)`(오늘부터 365일, 평일 = 거래일)를 적재한다.
적재가 DO UPDATE였던 동안 시드가 넣은 휴장일이 다음 새벽에 거래일로 바뀌었다 —
2026-09-14 pm 실측에서 추석·한글날·성탄절·미국 노동절·추수감사절이 전부 거래일이었다.

앞 절반은 PostgreSQL 없이 도는 순수 검사, 뒤 절반은 실제 PostgreSQL에 임시 스키마를 만들어
(conftest.scoped_schema) 적재 SQL의 충돌 동작을 확인한다 — `pytest -m integration`.
"""

import re
from datetime import date, timedelta

import pytest

from collector.batch_daily import INSERT_CALENDAR_IF_ABSENT, MARKET_HOURS, calendar_rows

# 2026-09-24(목)은 추석, 2026-09-07(월)은 미국 노동절 — pm에서 거래일로 바뀌어 있던 날들.
KR_HOLIDAY = date(2026, 9, 24)
US_HOLIDAY = date(2026, 9, 7)
WEEKDAY = date(2026, 9, 8)    # 화요일
SATURDAY = date(2026, 9, 12)


def test_insert_sql_never_updates_existing_rows():
    """충돌 시 아무것도 하지 않아야 한다 — DO UPDATE가 되돌아오면 휴장일이 다시 지워진다."""
    sql = " ".join(INSERT_CALENDAR_IF_ABSENT.split())
    assert re.search(r"ON CONFLICT \(market, cal_date\) DO NOTHING", sql)
    assert "DO UPDATE" not in sql
    assert "EXCLUDED" not in sql


def test_calendar_rows_generate_weekdays_as_trading_days_with_hours():
    rows = calendar_rows(WEEKDAY, days=1)
    assert {r["market"] for r in rows} == set(MARKET_HOURS)
    for r in rows:
        assert r["is_trading_day"] is True
        assert r["open_at"] is not None and r["close_at"] is not None
        assert r["open_at"] < r["close_at"]


def test_calendar_rows_generate_weekends_as_closed_with_null_hours():
    rows = calendar_rows(SATURDAY, days=2)  # 토·일
    assert len(rows) == 4
    for r in rows:
        assert r["is_trading_day"] is False
        assert r["open_at"] is None and r["close_at"] is None


def test_calendar_rows_satisfy_schema_check_invariant():
    """001 schema: is_trading_day = (open_at IS NOT NULL AND close_at IS NOT NULL)."""
    for r in calendar_rows(WEEKDAY, days=14):
        assert r["is_trading_day"] == (r["open_at"] is not None and r["close_at"] is not None)


# ── 실제 PostgreSQL — 적재 SQL의 충돌 동작 ──────────────────────────────────────


def _closed(market: str, day: date) -> dict:
    return {"market": market, "cal_date": day, "is_trading_day": False,
            "open_at": None, "close_at": None}


def _fetch(cur, market: str, day: date):
    cur.execute(
        "SELECT is_trading_day, open_at, close_at FROM market_calendar "
        "WHERE market = %s AND cal_date = %s",
        (market, day),
    )
    return cur.fetchone()


def _count(cur) -> int:
    cur.execute("SELECT count(*) FROM market_calendar")
    return cur.fetchone()[0]


@pytest.mark.integration
def test_daily_calendar_load_preserves_existing_holidays(conn):
    """휴장일 행 존재 → 일일 캘린더 적재 → 그 날이 여전히 휴장일이다. KR·US 둘 다."""
    conn.execute("DELETE FROM market_calendar")  # 임시 스키마의 시드분 — 조건을 명확히 한다
    conn.executemany(
        INSERT_CALENDAR_IF_ABSENT, [_closed("KR", KR_HOLIDAY), _closed("US", US_HOLIDAY)]
    )

    # 새벽 체인과 같은 호출 — 휴장일 둘을 모두 덮는 구간을 "오늘부터 365일"로 적재한다
    conn.executemany(INSERT_CALENDAR_IF_ABSENT, calendar_rows(US_HOLIDAY - timedelta(days=3)))

    assert _fetch(conn, "KR", KR_HOLIDAY) == (False, None, None)
    assert _fetch(conn, "US", US_HOLIDAY) == (False, None, None)
    # 같은 날의 다른 시장은 생성기 값(평일 = 거래일)으로 새로 들어간다 — 시장별로 독립이다
    assert _fetch(conn, "US", KR_HOLIDAY)[0] is True
    assert _fetch(conn, "KR", US_HOLIDAY)[0] is True


@pytest.mark.integration
def test_daily_calendar_load_creates_new_weekdays_and_weekends(conn):
    """신규 날짜는 기존대로 들어간다 — 평일은 거래일에 개장·마감 시각, 주말은 비거래일에 NULL."""
    conn.execute("DELETE FROM market_calendar")
    start = US_HOLIDAY - timedelta(days=3)
    conn.executemany(INSERT_CALENDAR_IF_ABSENT, calendar_rows(start))

    assert _count(conn) == 365 * 2
    trading, o, c = _fetch(conn, "KR", WEEKDAY)
    assert trading is True and o is not None and c is not None
    assert _fetch(conn, "US", SATURDAY) == (False, None, None)


@pytest.mark.integration
def test_daily_calendar_load_is_idempotent_and_keeps_check_constraint(conn):
    """두 번 돌려도 행 수·값이 같다. CHECK 위반이면 INSERT 자체가 거절되므로 성공이 곧 증거다."""
    conn.execute("DELETE FROM market_calendar")
    conn.executemany(INSERT_CALENDAR_IF_ABSENT, [_closed("KR", KR_HOLIDAY)])
    start = US_HOLIDAY - timedelta(days=3)

    conn.executemany(INSERT_CALENDAR_IF_ABSENT, calendar_rows(start))
    first = _count(conn)
    conn.executemany(INSERT_CALENDAR_IF_ABSENT, calendar_rows(start))
    next_dawn = calendar_rows(start + timedelta(days=1))  # 다음 날 새벽 실행
    conn.executemany(INSERT_CALENDAR_IF_ABSENT, next_dawn)

    assert _count(conn) == first + 2  # 하루 밀린 실행이 새 날짜 하나(시장 2개)만 더한다
    assert _fetch(conn, "KR", KR_HOLIDAY) == (False, None, None)
    conn.execute(
        "SELECT count(*) FROM market_calendar "
        "WHERE is_trading_day <> (open_at IS NOT NULL AND close_at IS NOT NULL)"
    )
    assert conn.fetchone()[0] == 0
