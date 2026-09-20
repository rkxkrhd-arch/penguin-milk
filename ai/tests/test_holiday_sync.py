"""미래 구간 휴장일 동기화 (009 FR-001 T004c, plan §Phase 0 R1-b).

새벽 체인 ①의 달력 적재는 평일을 전부 거래일로 넣고 `DO NOTHING`이라 이미 있는 행을
고치지 않는다. 그래서 미래 휴장일이 거래일로 남는다 — pm에 2027년 17건이 그렇게 있다.
동기화는 그 뒤에 돌면서 **거래일 → 휴장일 방향만** 고친다.

이 파일이 지키는 선은 넷이다.

1. 거래일 → 휴장일만 적용한다. 반대 방향은 검토 목록으로만 남는다
2. 오늘 이전 행은 건드리지 않는다 — 과거는 T005가 KIS 일봉에서 유도한 관측값이 권위다
3. 원천 조회가 실패하면 기존 행을 그대로 둔다
4. 원천이 갈리면 휴장이 이긴다

앞 절반은 PostgreSQL 없이 도는 순수 검사, 뒤 절반은 실제 PostgreSQL에 임시 스키마를
만들어(conftest.scoped_schema) UPDATE의 동작을 확인한다 — `pytest -m integration`.
"""

from datetime import date, timedelta

import pytest

from collector.batch_daily import (
    INSERT_CALENDAR_IF_ABSENT,
    MAX_HOLIDAY_SYNC_UPDATES,
    UPDATE_CALENDAR_TO_CLOSED,
    calendar_rows,
    check_holiday_sync,
    file_holiday_source,
    kis_holiday_source,
    merge_holiday_sources,
    plan_holiday_sync,
    sync_future_holidays,
)
from filters.market_holidays import (
    NYSE_OFFICIAL,
    load_holidays,
    parse_holidays,
    render,
)

# 2027-01-01(금)은 KR·US 둘 다 휴장이고 pm에 거래일로 저장돼 있던 날이다.
NEW_YEAR = date(2027, 1, 1)
WEEKDAY = date(2027, 1, 4)    # 월요일, 평범한 거래일
SATURDAY = date(2027, 1, 2)


# ── 커밋된 원천 파일 ────────────────────────────────────────────────────────────


def test_parse_holidays_drops_comments_and_blank_lines():
    text = "# 주석\n\nmarket,cal_date,name\nUS,2027-01-01,New Year's Day\n"
    assert parse_holidays(text) == {"US": {NEW_YEAR: "New Year's Day"}}


def test_parse_holidays_drops_broken_rows_instead_of_raising():
    """한 줄을 못 읽으면 그 날이 거래일로 남을 뿐이다. 예외를 세우면 체인이 멈춘다."""
    text = (
        "market,cal_date,name\n"
        "US,not-a-date,깨진 날짜\n"
        ",2027-01-01,시장 없음\n"
        "US,,날짜 없음\n"
        "KR,2027-03-01,Independence Movement Day\n"
    )
    assert parse_holidays(text) == {"KR": {date(2027, 3, 1): "Independence Movement Day"}}


def test_load_holidays_returns_empty_when_file_is_missing(tmp_path):
    assert load_holidays(tmp_path / "없는파일.csv") == {}


def test_committed_file_us_rows_match_the_nyse_official_table():
    """커밋된 파일의 US 줄이 NYSE 공식 표와 같아야 한다.

    생성기의 대조는 `holidays`가 깔린 개발 환경에서만 도는데, 이 검사는 어디서나 돈다.
    누가 CSV를 손으로 고치면 여기서 걸린다.
    """
    committed = load_holidays()["US"]
    assert committed == NYSE_OFFICIAL


def test_committed_file_has_no_weekend_rows():
    """주말은 이미 비거래일이라 동기화가 할 일이 없다."""
    for market, days in load_holidays().items():
        weekend = sorted(d for d in days if d.weekday() >= 5)
        assert weekend == [], f"{market}에 주말 줄이 있다: {weekend}"


def test_render_round_trips_through_parse():
    rows = [("US", NEW_YEAR, "New Year's Day"), ("KR", date(2027, 3, 1), "삼일절")]
    assert parse_holidays(render(rows)) == {
        "US": {NEW_YEAR: "New Year's Day"},
        "KR": {date(2027, 3, 1): "삼일절"},
    }


# ── 원천 조립 ──────────────────────────────────────────────────────────────────


def _file_with(rows: list[tuple[str, date, str]], tmp_path):
    path = tmp_path / "market_holidays.csv"
    path.write_text(render(rows), encoding="utf-8")
    return path


def test_file_source_covers_only_the_years_the_file_spans(tmp_path):
    """파일에 없는 해까지 "거래일이다"라고 말하면 안 된다 — 모르는 구간이다."""
    path = _file_with([("US", NEW_YEAR, "New Year's Day")], tmp_path)
    covered, closed = file_holiday_source(date(2027, 1, 1), date(2028, 12, 31), path)["US"]

    assert NEW_YEAR in covered and NEW_YEAR in closed
    assert date(2027, 6, 1) in covered          # 파일이 담는 해
    assert date(2028, 6, 1) not in covered      # 담지 않는 해


def test_file_source_never_covers_weekends(tmp_path):
    path = _file_with([("US", NEW_YEAR, "New Year's Day")], tmp_path)
    covered, _ = file_holiday_source(date(2027, 1, 1), date(2027, 1, 31), path)["US"]
    assert all(d.weekday() < 5 for d in covered)


def test_file_source_skips_a_market_with_no_rows(tmp_path):
    path = _file_with([("US", NEW_YEAR, "New Year's Day")], tmp_path)
    assert "KR" not in file_holiday_source(date(2027, 1, 1), date(2027, 1, 31), path)


class _FakeKis:
    """`opnd_yn`만 돌려주는 KIS 대역. 페이지는 24일씩 끊는다."""

    def __init__(self, closed: set[date], pages: int = 24, blank_after: int | None = None):
        self.closed, self.pages, self.blank_after = closed, pages, blank_after
        self.calls = 0

    def get(self, path, tr_id, params):
        self.calls += 1
        if self.blank_after is not None and self.calls > self.blank_after:
            return {"output": []}
        start = date(
            int(params["BASS_DT"][:4]), int(params["BASS_DT"][4:6]), int(params["BASS_DT"][6:])
        )
        return {"output": [
            {
                "bass_dt": (start + timedelta(days=i)).strftime("%Y%m%d"),
                "opnd_yn": "N" if (start + timedelta(days=i)) in self.closed else "Y",
            }
            for i in range(self.pages)
        ]}


def test_kis_source_reads_opnd_yn_and_drops_weekends():
    client = _FakeKis(closed={NEW_YEAR})
    covered, closed = kis_holiday_source(date(2027, 1, 1), date(2027, 1, 31), client)["KR"]

    assert closed == {NEW_YEAR}
    assert WEEKDAY in covered
    assert all(d.weekday() < 5 for d in covered)


def test_kis_source_is_absent_when_the_api_answers_nothing():
    """조회 실패는 "전부 거래일"이 아니라 "모른다"다."""
    silent = _FakeKis(set(), blank_after=0)
    assert kis_holiday_source(date(2027, 1, 1), date(2027, 1, 31), silent) == {}


def test_kis_source_stops_instead_of_looping_when_pages_stop_advancing():
    """같은 날짜만 되돌려 주는 응답에 무한 루프가 되면 새벽 체인이 밤새 돈다."""
    client = _FakeKis(closed=set(), pages=1)   # 한 페이지에 하루만 → 기준일이 하루씩만 전진
    kis_holiday_source(date(2027, 1, 1), date(2030, 1, 1), client)
    assert client.calls <= 40


def test_merge_lets_a_closure_win_over_a_trading_day():
    """plan R1-b: 둘 중 하나라도 휴장이라 하면 휴장이다.

    거래일로 잘못 넣는 쪽이 되돌리기 어렵다 — 그날 주문을 받으면 체결이 남는다.
    """
    disputed = date(2027, 5, 3)   # 노동절 대체. `holidays`는 휴장, KIS는 거래일이라 했다
    kis = {"KR": ({disputed, WEEKDAY}, set())}
    committed = {"KR": ({disputed}, {disputed})}

    covered, closed = merge_holiday_sources(kis, committed)["KR"]
    assert closed == {disputed}
    assert covered == {disputed, WEEKDAY}


# ── 무엇을 고치고 무엇을 남기는가 ───────────────────────────────────────────────


def _existing(**rows) -> dict[tuple[str, date], bool]:
    return {("US", day): trading for day, trading in rows.get("us", [])} | {
        ("KR", day): trading for day, trading in rows.get("kr", [])
    }


def test_plan_fixes_a_trading_day_the_source_calls_closed():
    existing = _existing(us=[(NEW_YEAR, True), (WEEKDAY, True)])
    sources = {"US": ({NEW_YEAR, WEEKDAY}, {NEW_YEAR})}

    apply_rows, review = plan_holiday_sync(existing, sources)
    assert apply_rows == [("US", NEW_YEAR)]
    assert review == []


def test_plan_never_reopens_a_closed_day_and_lists_it_for_review():
    """원천에서 날짜가 빠진 것이 오류일 수 있다. 여는 쪽은 사람이 본다."""
    existing = _existing(us=[(NEW_YEAR, False)])
    sources = {"US": ({NEW_YEAR}, set())}

    apply_rows, review = plan_holiday_sync(existing, sources)
    assert apply_rows == []
    assert review == [("US", NEW_YEAR)]


def test_plan_leaves_weekends_out_of_the_review_list():
    """주말은 휴장이지만 원천의 휴장일 목록에는 없다. 검토 대상이 아니다."""
    existing = _existing(us=[(SATURDAY, False)])
    sources = {"US": ({WEEKDAY}, set())}   # covered에 주말이 없다

    assert plan_holiday_sync(existing, sources) == ([], [])


def test_plan_ignores_days_and_markets_the_source_did_not_answer_for():
    existing = _existing(us=[(NEW_YEAR, True)], kr=[(NEW_YEAR, True)])
    sources = {"US": ({WEEKDAY}, {WEEKDAY})}   # US는 다른 날만 답했고 KR은 아예 없다

    assert plan_holiday_sync(existing, sources) == ([], [])


def test_plan_is_idempotent_once_the_rows_are_already_closed():
    existing = _existing(us=[(NEW_YEAR, False)])
    sources = {"US": ({NEW_YEAR}, {NEW_YEAR})}

    assert plan_holiday_sync(existing, sources) == ([], [])


def test_guard_refuses_a_run_that_would_close_more_than_a_year_of_holidays():
    """원천이 잘못 온 경우를 막는다. 한 행도 적용하지 않고 멈춘다."""
    cap = MAX_HOLIDAY_SYNC_UPDATES["US"]
    too_many = [("US", date(2027, 1, 1) + timedelta(days=i)) for i in range(cap + 1)]

    with pytest.raises(RuntimeError, match="US"):
        check_holiday_sync(too_many)


def test_guard_allows_a_full_year_of_real_holidays():
    cap = MAX_HOLIDAY_SYNC_UPDATES["US"]
    check_holiday_sync([("US", date(2027, 1, 1) + timedelta(days=i)) for i in range(cap)])


def test_plan_does_not_review_a_closed_day_the_source_range_misses():
    """파일이 담지 않는 해의 휴장일까지 검토 목록에 올리면 목록이 잡음으로 덮인다."""
    existing = _existing(us=[(date(2029, 1, 1), False)])
    sources = {"US": ({WEEKDAY}, set())}

    assert plan_holiday_sync(existing, sources) == ([], [])


class _FakeCursor:
    """`sync_future_holidays`가 SQL을 실제로 보내는지만 보는 대역."""

    def __init__(self, rows):
        self.rows, self.updates = rows, []

    def execute(self, sql, params=None):
        pass

    def fetchall(self):
        return self.rows

    def executemany(self, sql, rows):
        self.updates += list(rows)


def test_sync_applies_nothing_when_the_source_would_close_more_than_the_cap(tmp_path):
    """가드가 `sync_future_holidays` 안에서 실제로 불리는지 본다.

    `check_holiday_sync`를 따로 부르는 테스트만 있으면 호출 한 줄이 사라져도 통과한다.
    """
    today = date(2027, 1, 1) - timedelta(days=30)
    # 주말은 어느 원천도 다루지 않으므로 평일만 센다 — 주말을 섞으면 상한에 못 닿는다.
    weekdays = (date(2027, 1, 4) + timedelta(days=i) for i in range(120))
    too_many = [d for d in weekdays if d.weekday() < 5][: MAX_HOLIDAY_SYNC_UPDATES["US"] + 1]
    path = _file_with([("US", day, "가짜 휴장일") for day in too_many], tmp_path)
    cur = _FakeCursor([("US", day, True) for day in too_many])

    with pytest.raises(RuntimeError, match="US"):
        sync_future_holidays(cur, today, client=None, holiday_file=path)
    assert cur.updates == []


# ── 실제 PostgreSQL ────────────────────────────────────────────────────────────


def _row(cur, market: str, day: date):
    cur.execute(
        "SELECT is_trading_day, open_at, close_at FROM market_calendar "
        "WHERE market = %s AND cal_date = %s",
        (market, day),
    )
    return cur.fetchone()


def _fingerprint(cur) -> str:
    cur.execute(
        "SELECT md5(string_agg(market || cal_date || is_trading_day || "
        "coalesce(open_at::text,'-') || coalesce(close_at::text,'-'), '|' "
        "ORDER BY market, cal_date)) FROM market_calendar"
    )
    return cur.fetchone()[0]


def _seed(cur, rows: list[tuple[str, date, bool]]) -> None:
    cur.executemany(INSERT_CALENDAR_IF_ABSENT, [
        r for market, day, trading in rows
        for r in [next(
            x for x in calendar_rows(day, days=1) if x["market"] == market
        ) | ({} if trading else {"is_trading_day": False, "open_at": None, "close_at": None})]
    ])


@pytest.mark.integration
def test_sync_closes_a_future_trading_day_the_source_calls_a_holiday(conn, tmp_path):
    today = date(2027, 1, 1) - timedelta(days=30)
    _seed(conn, [("US", NEW_YEAR, True), ("US", WEEKDAY, True)])
    path = _file_with([("US", NEW_YEAR, "New Year's Day")], tmp_path)

    applied, review = sync_future_holidays(conn, today, client=None, holiday_file=path)

    assert (applied, review) == (1, 0)
    assert _row(conn, "US", NEW_YEAR) == (False, None, None)      # CHECK도 함께 통과한다
    assert _row(conn, "US", WEEKDAY)[0] is True


@pytest.mark.integration
def test_sync_leaves_rows_before_today_alone(conn, tmp_path):
    """과거는 T005가 KIS 일봉에서 유도한 관측값이 권위다."""
    past = date(2026, 1, 1)
    _seed(conn, [("US", past, True)])
    path = _file_with([("US", past, "New Year's Day")], tmp_path)

    applied, _ = sync_future_holidays(conn, date(2026, 6, 1), client=None, holiday_file=path)

    assert applied == 0
    assert _row(conn, "US", past)[0] is True


@pytest.mark.integration
def test_sync_does_not_reopen_a_closed_day(conn, tmp_path):
    today = date(2027, 1, 1) - timedelta(days=30)
    _seed(conn, [("US", NEW_YEAR, False)])
    path = _file_with([("US", WEEKDAY, "아무 날")], tmp_path)   # NEW_YEAR가 원천에 없다

    applied, review = sync_future_holidays(conn, today, client=None, holiday_file=path)

    assert (applied, review) == (0, 1)
    assert _row(conn, "US", NEW_YEAR) == (False, None, None)


@pytest.mark.integration
def test_sync_keeps_every_row_when_the_source_cannot_be_read(conn, tmp_path):
    today = date(2027, 1, 1) - timedelta(days=30)
    _seed(conn, [("US", NEW_YEAR, True), ("KR", NEW_YEAR, True)])
    before = _fingerprint(conn)

    applied, review = sync_future_holidays(
        conn, today, client=None, holiday_file=tmp_path / "없는파일.csv"
    )

    assert (applied, review) == (0, 0)
    assert _fingerprint(conn) == before


@pytest.mark.integration
def test_sync_run_twice_changes_nothing_the_second_time(conn, tmp_path):
    today = date(2027, 1, 1) - timedelta(days=30)
    _seed(conn, [("US", NEW_YEAR, True)])
    path = _file_with([("US", NEW_YEAR, "New Year's Day")], tmp_path)

    sync_future_holidays(conn, today, client=None, holiday_file=path)
    after_first = _fingerprint(conn)
    applied, _ = sync_future_holidays(conn, today, client=None, holiday_file=path)

    assert applied == 0
    assert _fingerprint(conn) == after_first


@pytest.mark.integration
def test_sync_survives_the_daily_insert_running_again(conn, tmp_path):
    """적재는 `DO NOTHING`이라 동기화가 닫은 날을 다시 열지 않아야 한다."""
    today = date(2027, 1, 1) - timedelta(days=30)
    _seed(conn, [("US", NEW_YEAR, True)])
    path = _file_with([("US", NEW_YEAR, "New Year's Day")], tmp_path)
    sync_future_holidays(conn, today, client=None, holiday_file=path)

    conn.executemany(INSERT_CALENDAR_IF_ABSENT, calendar_rows(today))

    assert _row(conn, "US", NEW_YEAR) == (False, None, None)


@pytest.mark.integration
def test_update_sql_refuses_a_row_before_the_floor(conn):
    """UPDATE 문장 자체가 과거로 넘어가지 않는다.

    호출부가 이미 오늘부터만 읽지만, 계획과 실행 사이에 행이 바뀔 수 있으므로 문장에도
    같은 조건을 건다. 이 검사가 없으면 그 조건을 지워도 아무 테스트가 깨지지 않는다.
    """
    past = date(2026, 1, 1)
    _seed(conn, [("US", past, True)])

    conn.execute(UPDATE_CALENDAR_TO_CLOSED,
                 {"market": "US", "cal_date": past, "floor": date(2026, 6, 1)})

    assert _row(conn, "US", past)[0] is True


@pytest.mark.integration
def test_sync_uses_kis_and_the_file_together_for_kr(conn, tmp_path):
    """KIS가 거래일이라 해도 파일이 휴장이라 하면 휴장이다."""
    today = date(2027, 5, 3) - timedelta(days=30)
    disputed = date(2027, 5, 3)
    _seed(conn, [("KR", disputed, True)])
    path = _file_with([("KR", disputed, "Alternative holiday for Labor Day")], tmp_path)

    applied, _ = sync_future_holidays(
        conn, today, client=_FakeKis(closed=set()), holiday_file=path
    )

    assert applied == 1
    assert _row(conn, "KR", disputed) == (False, None, None)
