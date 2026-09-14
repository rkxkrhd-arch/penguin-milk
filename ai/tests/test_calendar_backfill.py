"""과거 거래일 달력 유도 — `batch_daily` (009 FR-001, plan §Phase 0 R1).

과거 휴장일은 KIS 일봉에서 유도한다. 그날 거래한 종목이 하나라도 있으면 거래일, 없으면
휴장일이다. 이 방식의 약점은 하나다: **원천이 비면 평일이 전부 휴장일이 된다.** 적재가
`DO NOTHING`이라 한 번 잘못 들어간 휴장일은 다음 실행이 고치지 못하므로, 여기서는 유도가
맞는 것만큼이나 **틀린 입력을 거절하는 것**을 잰다.

앞 절반은 PostgreSQL 없이 도는 순수 검사, 뒤 절반은 실제 PostgreSQL 임시 스키마에서
적재 동작을 본다 — `pytest -m integration`.
"""

from datetime import UTC, date, datetime, timedelta

import pytest

from collector import batch_daily as bd

TODAY = date(2026, 9, 14)
MARKET_OF = {1: "KR", 2: "KR", 3: "US", 4: "US"}
UNIVERSE = {"KR": 2, "US": 2}
ALL_OK = {"KR": 2, "US": 2}


def weekdays(start: date, end: date, skip: set[date] = frozenset()) -> set[date]:
    out, d = set(), start
    while d <= end:
        if d.weekday() < 5 and d not in skip:
            out.add(d)
        d += timedelta(days=1)
    return out


def price_rows(company_id: int, days: set[date]) -> list[dict]:
    return [
        {"company_id": company_id, "trade_date": d, "close_local": 1, "volume": 1}
        for d in days
    ]


# ── 구간 인자 해석 — KIS를 부르기 전에 거절한다 ────────────────────────────────


def test_no_range_keeps_the_daily_chain_behaviour():
    assert bd.resolve_calendar_range(None, None, {"calendar", "macro"}, False, TODAY) is None


def test_range_is_returned_for_calendar_only():
    start, end = date(2016, 8, 1), date(2025, 12, 31)
    assert bd.resolve_calendar_range(start, end, {"calendar"}, False, TODAY) == (start, end)


@pytest.mark.parametrize(
    "from_date,to_date,only,mock",
    [
        (date(2016, 8, 1), None, {"calendar"}, False),               # 한쪽만
        (None, date(2025, 12, 31), {"calendar"}, False),              # 한쪽만
        (date(2016, 8, 1), date(2025, 12, 31), {"calendar", "daily_price"}, False),  # 섞음
        (date(2016, 8, 1), date(2025, 12, 31), {"daily_price", "macro"}, False),
        (date(2016, 8, 1), date(2025, 12, 31), {"macro"}, False),
        (date(2016, 8, 1), date(2025, 12, 31), {"calendar"}, True),   # 목으로는 유도 불가
        (date(2025, 12, 31), date(2016, 8, 1), {"calendar"}, False),  # 역구간
        (date(2026, 9, 1), TODAY, {"calendar"}, False),               # 오늘 포함 — 미래는 유도 불가
        (date(2026, 9, 1), date(2026, 12, 31), {"calendar"}, False),  # 미래
    ],
)
def test_invalid_ranges_are_refused_before_calling_kis(from_date, to_date, only, mock):
    with pytest.raises(SystemExit):
        bd.resolve_calendar_range(from_date, to_date, only, mock, TODAY)


@pytest.mark.parametrize(
    "from_date,to_date",
    [(date(2016, 8, 1), date(2025, 3, 2)), (date(2016, 8, 1), None), (None, date(2025, 3, 2))],
)
def test_daily_price_range_is_left_to_the_daily_window(from_date, to_date):
    """`--only daily_price` 단독의 구간은 일봉 소급(009 FR-002)이다. 달력 유도로 해석하지 않고,
    한쪽만 준 경우의 판단도 `resolve_daily_window`에 맡긴다."""
    assert bd.resolve_calendar_range(from_date, to_date, {"daily_price"}, False, TODAY) is None


# ── 관측 → 거래일 ─────────────────────────────────────────────────────────────


def test_trading_days_are_the_union_across_tickers():
    """한 종목의 거래정지가 그날을 휴장일로 만들면 안 된다 — 005930의 2018 액면분할 사흘."""
    halted = {date(2018, 4, 30), date(2018, 5, 2), date(2018, 5, 3)}
    closed = {date(2018, 5, 1), date(2018, 5, 7)}
    span = weekdays(date(2018, 4, 23), date(2018, 5, 11), skip=closed)
    rows = price_rows(1, span - halted) + price_rows(2, span)   # 1번만 거래정지

    days = bd.observed_trading_days(rows, MARKET_OF)

    assert halted <= days["KR"]
    assert date(2018, 5, 1) not in days["KR"]   # 둘 다 거래 없음 = 휴장
    assert days["US"] == set()


def test_markets_do_not_leak_into_each_other():
    rows = price_rows(1, {date(2025, 11, 27)}) + price_rows(3, {date(2025, 10, 6)})
    days = bd.observed_trading_days(rows, MARKET_OF)
    assert days == {"KR": {date(2025, 11, 27)}, "US": {date(2025, 10, 6)}}


# ── 유도 행 ──────────────────────────────────────────────────────────────────


def test_derived_rows_cover_every_date_for_both_markets():
    start, end = date(2025, 10, 1), date(2025, 10, 10)
    rows = bd.derived_calendar_rows(start, end, {"KR": set(), "US": set()})
    assert len(rows) == 10 * 2
    assert {(r["market"], r["cal_date"]) for r in rows} == {
        (m, start + timedelta(days=i)) for i in range(10) for m in ("KR", "US")
    }


def test_derived_rows_mark_holidays_weekends_and_trading_days():
    """2025 추석 연휴(10-03·06·07·08)와 한글날(10-09)은 KR 휴장·US 거래, 주말은 둘 다 휴장."""
    start, end = date(2025, 10, 1), date(2025, 10, 10)
    kr_closed = {date(2025, 10, d) for d in (3, 6, 7, 8, 9)}
    trading = {"KR": weekdays(start, end, skip=kr_closed), "US": weekdays(start, end)}
    rows = {(r["market"], r["cal_date"]): r for r in bd.derived_calendar_rows(start, end, trading)}

    assert rows[("KR", date(2025, 10, 2))]["is_trading_day"] is True    # KR 거래일
    assert rows[("KR", date(2025, 10, 6))]["is_trading_day"] is False   # KR 휴장일
    assert rows[("US", date(2025, 10, 6))]["is_trading_day"] is True    # US 거래일
    assert rows[("KR", date(2025, 10, 4))]["is_trading_day"] is False   # 주말
    assert rows[("US", date(2025, 10, 5))]["is_trading_day"] is False   # 주말


def test_derived_rows_satisfy_schema_check_and_local_hours():
    """CHECK `is_trading_day = (open_at AND close_at)` — 휴장일에 시각이 남으면 INSERT 거절."""
    day = date(2025, 10, 2)
    rows = bd.derived_calendar_rows(day, day, {"KR": {day}, "US": set()})
    for r in rows:
        assert r["is_trading_day"] == (r["open_at"] is not None and r["close_at"] is not None)
    kr = next(r for r in rows if r["market"] == "KR")
    assert kr["open_at"].astimezone(UTC) == datetime(2025, 10, 2, 0, 0, tzinfo=UTC)
    assert kr["close_at"].astimezone(UTC) == datetime(2025, 10, 2, 6, 30, tzinfo=UTC)


def test_us_hours_follow_daylight_saving():
    """US 개장 09:30 ET — 서머타임이면 13:30 UTC, 아니면 14:30 UTC. 과거 연도도 zoneinfo가 푼다."""
    summer, winter = date(2017, 7, 5), date(2017, 12, 5)
    rows = bd.derived_calendar_rows(summer, summer, {"KR": set(), "US": {summer}})
    rows += bd.derived_calendar_rows(winter, winter, {"KR": set(), "US": {winter}})
    opens = {r["cal_date"]: r["open_at"].astimezone(UTC).hour
             for r in rows if r["market"] == "US" and r["is_trading_day"]}
    assert opens == {summer: 13, winter: 14}


# ── 적재 전 판정 — 틀린 입력은 한 행도 넣지 않는다 ──────────────────────────────


def realistic_year(year: int) -> dict[str, set[date]]:
    start, end = date(year, 1, 1), date(year, 12, 31)
    kr_holidays = {date(year, m, d) for m, d in [(1, 1), (3, 1), (5, 5), (6, 6), (8, 15),
                                                  (10, 3), (10, 9), (12, 25), (12, 31)]}
    us_holidays = {date(year, m, d) for m, d in [(1, 1), (7, 4), (12, 25)]}
    return {"KR": weekdays(start, end, kr_holidays), "US": weekdays(start, end, us_holidays)}


def test_realistic_year_is_accepted():
    bd.check_derived_calendar(date(2025, 1, 1), date(2025, 12, 31), realistic_year(2025),
                              ALL_OK, UNIVERSE)


def test_too_few_tickers_is_refused():
    with pytest.raises(SystemExit):
        bd.check_derived_calendar(date(2025, 1, 1), date(2025, 12, 31), realistic_year(2025),
                                  {"KR": 0, "US": 2}, UNIVERSE)


def test_empty_market_is_refused():
    """KIS가 한 시장을 통째로 비워 보내면 평일이 전부 휴장일이 된다."""
    trading = realistic_year(2025)
    trading["US"] = set()
    with pytest.raises(SystemExit):
        bd.check_derived_calendar(date(2025, 1, 1), date(2025, 12, 31), trading, ALL_OK, UNIVERSE)


def test_uncovered_start_is_refused():
    """원천이 구간 앞을 덮지 않으면(상장 전·결손) 그 앞부분이 전부 휴장일이 된다."""
    trading = realistic_year(2025)
    trading["KR"] = {d for d in trading["KR"] if d >= date(2025, 3, 1)}
    with pytest.raises(SystemExit):
        bd.check_derived_calendar(date(2025, 1, 1), date(2025, 12, 31), trading, ALL_OK, UNIVERSE)


def test_uncovered_end_is_refused():
    trading = realistic_year(2025)
    trading["US"] = {d for d in trading["US"] if d <= date(2025, 11, 30)}
    with pytest.raises(SystemExit):
        bd.check_derived_calendar(date(2025, 1, 1), date(2025, 12, 31), trading, ALL_OK, UNIVERSE)


def test_uncovered_edge_in_a_short_range_is_refused():
    """짧은 구간은 앞이 보름 비어도 연간 상한에 걸리지 않는다 — 끝 검사만이 이것을 잡는다.

    위의 두 테스트는 결손이 커서 연간 상한이 먼저 걸린다. 끝 검사를 지워도 통과하므로
    이 검사가 실제로 일하는지는 여기서만 드러난다(가드를 지워 보고 확인했다).
    """
    start, end = date(2025, 11, 1), date(2025, 11, 30)
    thanksgiving = {date(2025, 11, 27)}
    trading = {"KR": weekdays(start, end), "US": weekdays(date(2025, 11, 17), end, thanksgiving)}
    with pytest.raises(SystemExit):
        bd.check_derived_calendar(start, end, trading, ALL_OK, UNIVERSE)
    trading["US"] = weekdays(start, end, thanksgiving)   # 끝을 채우면 통과한다
    bd.check_derived_calendar(start, end, trading, ALL_OK, UNIVERSE)


def test_mid_range_gap_beyond_yearly_limit_is_refused():
    """구간 중간이 한 달 비면 연간 평일 휴장일 상한을 넘는다 — 휴장일이 아니라 결손이다."""
    trading = realistic_year(2025)
    gap = weekdays(date(2025, 6, 1), date(2025, 6, 30))
    trading["KR"] -= gap
    with pytest.raises(SystemExit):
        bd.check_derived_calendar(date(2025, 1, 1), date(2025, 12, 31), trading, ALL_OK, UNIVERSE)


def test_yearly_limits_match_the_measured_range():
    """실측 KR 연 13~19 · US 연 9~11 위에 여유를 둔 값이어야 한다 — 실측 최대를 거절하면 안 된다."""
    assert bd.MAX_WEEKDAY_CLOSURES_PER_YEAR["KR"] > 19
    assert bd.MAX_WEEKDAY_CLOSURES_PER_YEAR["US"] > 11


# ── 실제 PostgreSQL — 적재가 기존 행을 훼손하지 않는가 ─────────────────────────


def _row(cur, market, day):
    cur.execute("SELECT is_trading_day, open_at, close_at FROM market_calendar "
                "WHERE market = %s AND cal_date = %s", (market, day))
    return cur.fetchone()


def _fingerprint(cur, start, end):
    cur.execute(
        "SELECT count(*), md5(string_agg(market || cal_date || is_trading_day || "
        "coalesce(open_at::text, '-') || coalesce(close_at::text, '-'), ',' "
        "ORDER BY market, cal_date)) FROM market_calendar WHERE cal_date BETWEEN %s AND %s",
        (start, end),
    )
    return cur.fetchone()


@pytest.mark.integration
def test_derived_load_keeps_existing_rows_and_is_idempotent(conn):
    """기존 행은 유도 값과 달라도 그대로 남고, 같은 적재를 두 번 해도 결과가 같다."""
    conn.execute("DELETE FROM market_calendar")
    start, end = date(2025, 10, 1), date(2025, 10, 10)
    kr_closed = {date(2025, 10, d) for d in (3, 6, 7, 8, 9)}
    trading = {"KR": weekdays(start, end, skip=kr_closed), "US": weekdays(start, end)}

    # 기존 행: KR 10-02를 일부러 휴장일로 넣어 둔다 (유도는 거래일이라고 말한다)
    existing = bd._calendar_row("KR", date(2025, 10, 2), False)
    conn.executemany(bd.INSERT_CALENDAR_IF_ABSENT, [existing])

    rows = bd.derived_calendar_rows(start, end, trading)
    conn.executemany(bd.INSERT_CALENDAR_IF_ABSENT, rows)
    first = _fingerprint(conn, start, end)
    conn.executemany(bd.INSERT_CALENDAR_IF_ABSENT, rows)

    assert _fingerprint(conn, start, end) == first                 # 재실행 동일
    assert first[0] == 10 * 2                                      # 날짜 × 시장
    assert _row(conn, "KR", date(2025, 10, 2)) == (False, None, None)  # 기존 행 보존
    assert _row(conn, "KR", date(2025, 10, 6)) == (False, None, None)  # 유도된 KR 휴장일
    assert _row(conn, "US", date(2025, 10, 6))[0] is True             # 같은 날 US 거래일
    conn.execute("SELECT count(*) FROM market_calendar "
                 "WHERE is_trading_day <> (open_at IS NOT NULL AND close_at IS NOT NULL)")
    assert conn.fetchone()[0] == 0                                 # CHECK 불변식
