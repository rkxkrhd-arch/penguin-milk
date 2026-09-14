"""일봉 소급 구간 — `batch_daily.resolve_daily_window` (009 FR-002). 네트워크·DB 없음.

`--days`는 "오늘부터 뒤로 N일"만 말할 수 있어서 2016년을 받을 수 없었다. `--from/--to`가
임의 구간을 열되, **기본 동작은 한 글자도 바뀌지 않아야 한다** — 새벽 체인 ①-b가 매일 그
경로로 돌고 그것이 차트의 유일한 원천이다.

여기서 재는 것은 넷이다. 기본값이 그대로인가, 구간이 정확히 그 구간인가, 적재가 지우는 창이
요청한 시작일과 같은가, 그리고 **지우는 창이 요청한 종료일에서 멈추는가.** 끝이 없으면
`--to`를 오늘보다 앞으로 준 소급이 그 뒤의 기존 일봉까지 지운다. 마지막 둘은 실제
PostgreSQL에서 본다(`pytest -m integration`).
"""

import sys
from datetime import date, timedelta

import pytest

from collector import batch_daily

resolve = batch_daily.resolve_daily_window
TODAY = date(2026, 9, 14)


# ── 기본 동작은 그대로다 ────────────────────────────────────────────────────────


def test_no_range_keeps_the_daily_chain_behaviour():
    """인자를 주지 않으면 오늘 기준 `--days`다 — 새벽 체인이 쓰는 그 값."""
    assert resolve(None, None, 550, TODAY) == (TODAY - timedelta(days=550), TODAY, 550)


def test_days_is_respected_when_no_range_is_given():
    assert resolve(None, None, 30, TODAY) == (TODAY - timedelta(days=30), TODAY, 30)


# ── 구간을 주면 그 구간이다 ────────────────────────────────────────────────────


@pytest.mark.parametrize(
    "start,end,expected_days",
    [
        (date(2026, 9, 7), date(2026, 9, 14), 7),        # 1주
        (date(2026, 8, 14), date(2026, 9, 14), 31),      # 1개월
        (date(2025, 9, 14), date(2026, 9, 14), 365),     # 1년
        (date(2016, 8, 1), date(2026, 9, 14), 3696),     # 전체 — 009 목표 구간
    ],
)
def test_range_length_is_the_distance_between_the_two_dates(start, end, expected_days):
    assert resolve(start, end, 550, TODAY) == (start, end, expected_days)


def test_window_start_round_trips_to_the_requested_from_date():
    """적재가 지우는 창(`end - days`)이 `--from`과 정확히 같아야 한다.

    이것이 어긋나면 `DELETE_DAILY_WINDOW`가 요청하지 않은 구간까지 지운다 — 소급으로 넣은
    과거 행을 다음 실행이 먹는다.
    """
    for start in [date(2016, 8, 1), date(2020, 2, 29), date(2026, 9, 13)]:
        window = resolve(start, TODAY, 550, TODAY)
        assert window.start == start
        assert window.end - timedelta(days=window.days) == window.start


def test_to_defaults_to_today():
    start = date(2016, 8, 1)
    assert resolve(start, None, 550, TODAY) == (start, TODAY, (TODAY - start).days)


def test_single_day_range_is_allowed():
    assert resolve(TODAY, TODAY, 550, TODAY) == (TODAY, TODAY, 0)


# ── 거절해야 하는 조합 ─────────────────────────────────────────────────────────


def test_to_without_from_is_refused():
    """끝만 옮기고 길이는 기본값에 맡기는 조합은 무엇을 의도했는지 읽히지 않는다."""
    with pytest.raises(SystemExit):
        resolve(None, date(2026, 9, 14), 550, TODAY)


def test_reversed_range_is_refused():
    with pytest.raises(SystemExit):
        resolve(date(2026, 9, 14), date(2026, 9, 7), 550, TODAY)


# ── 수집이 요청받은 구간을 그대로 KIS에 넘기는가 ────────────────────────────────


def test_collector_asks_kis_for_exactly_the_resolved_window(monkeypatch):
    """`real_daily_prices`가 `(end, days)`를 `start = end - days`로 풀어 조회한다.

    `resolve_daily_window`와 짝이 맞는지를 여기서 본다 — 둘이 따로 계산하면 언젠가 갈린다.
    """
    monkeypatch.setattr(batch_daily.time_mod, "sleep", lambda _: None)
    seen = {}

    def spy(_client, market, code, start, end):
        seen[(market, code)] = (start, end)
        return [(end, 100.0, 1_000)]

    monkeypatch.setattr(batch_daily, "fetch_daily", spy)

    requested_from, requested_to = date(2016, 8, 1), date(2026, 9, 14)
    window = resolve(requested_from, requested_to, 550, TODAY)
    batch_daily.real_daily_prices(None, [(1, "KR", "005930")], window.end, window.days)

    assert seen[("KR", "005930")] == (requested_from, requested_to)


# ── CLI 조합 — KIS·DB를 부르기 전에 거절한다 ────────────────────────────────────


@pytest.mark.parametrize(
    "argv",
    [
        ["--only", "calendar,daily_price", "--from", "2016-08-01", "--to", "2025-03-02"],
        ["--only", "daily_price,macro", "--from", "2016-08-01"],
        ["--only", "macro", "--from", "2016-08-01", "--to", "2025-03-02"],
        ["--only", "daily_price", "--to", "2025-03-02"],
    ],
)
def test_range_combinations_are_refused_before_any_io(monkeypatch, argv):
    """달력과 일봉은 구간의 뜻이 달라 섞지 않고, 매크로에는 구간이 없다. PG_DSN을 비워 두어
    거절이 DB 연결보다 먼저라는 것도 함께 본다 — 거절이 늦으면 `PG_DSN 없음`으로 끝난다."""
    monkeypatch.setattr(sys, "argv", ["batch_daily", *argv])
    monkeypatch.setattr(batch_daily.config, "PG_DSN", "")
    with pytest.raises(SystemExit) as exc:
        batch_daily.main()
    assert "PG_DSN" not in str(exc.value)


# ── 창 교체 — 실제 PostgreSQL ────────────────────────────────────────────────────


def _weekdays(start: date, end: date) -> list[date]:
    days = (end - start).days + 1
    return [start + timedelta(d) for d in range(days) if (start + timedelta(d)).weekday() < 5]


def _put(cur, company_id: int, days: list[date], close: float) -> None:
    cur.executemany(
        batch_daily.UPSERT_DAILY_PRICE,
        [
            {"company_id": company_id, "trade_date": d, "close_local": close, "volume": 1}
            for d in days
        ],
    )


def _rows(cur, company_id: int, where: str, args: tuple) -> list[tuple]:
    cur.execute(
        "SELECT trade_date, close_local FROM daily_price "
        f"WHERE company_id = %s AND {where} ORDER BY trade_date",
        (company_id, *args),
    )
    return cur.fetchall()


def _company(cur) -> int:
    cur.execute("DELETE FROM daily_price")
    cur.execute("SELECT id FROM company ORDER BY id LIMIT 1")
    return cur.fetchone()[0]


@pytest.mark.integration
def test_backfill_ending_before_existing_rows_keeps_them(conn):
    """★ 운영 사고 시나리오. 기존 일봉이 2025-03-03부터 있을 때 2016-08-01 ~ 2025-03-02를
    소급해도 2025-03-03 이후 행은 한 줄도 바뀌지 않는다.

    받은 행이 창 안 기존 행보다 많아 교체가 허용되는 조건이다. 삭제 창에 끝이 없으면 여기서
    최근 행이 전부 지워진다.
    """
    cid = _company(conn)
    recent = _weekdays(date(2025, 3, 3), date(2026, 9, 11))
    _put(conn, cid, recent, 200.0)
    before = _rows(conn, cid, "trade_date >= %s", (date(2025, 3, 3),))

    window = resolve(date(2016, 8, 1), date(2025, 3, 2), 550, TODAY)
    fetched_days = _weekdays(date(2016, 8, 1), date(2025, 3, 2))
    fetched = [
        {"company_id": cid, "trade_date": d, "close_local": 100.0, "volume": 1}
        for d in fetched_days
    ]
    skipped = batch_daily.replace_daily_window(conn, fetched, [cid], window)

    assert skipped == []
    assert _rows(conn, cid, "trade_date >= %s", (date(2025, 3, 3),)) == before
    assert len(before) == len(recent)
    inside = _rows(conn, cid, "trade_date BETWEEN %s AND %s", (window.start, window.end))
    assert [d for d, _ in inside] == fetched_days


@pytest.mark.integration
def test_rows_before_the_window_survive_and_stale_rows_inside_are_replaced(conn):
    """창 앞의 행은 남고, 창 안에서 받지 못한 날짜(목 데이터의 공휴일 행)는 교체로 사라진다."""
    cid = _company(conn)
    _put(conn, cid, [date(2016, 7, 29)], 50.0)
    _put(conn, cid, [date(2020, 1, 1)], 999.0)  # 창 안의 가짜 거래일

    window = resolve(date(2019, 12, 30), date(2020, 1, 10), 550, TODAY)
    fetched_days = [d for d in _weekdays(window.start, window.end) if d != date(2020, 1, 1)]
    fetched = [
        {"company_id": cid, "trade_date": d, "close_local": 100.0, "volume": 1}
        for d in fetched_days
    ]
    batch_daily.replace_daily_window(conn, fetched, [cid], window)

    assert _rows(conn, cid, "trade_date < %s", (window.start,)) == [(date(2016, 7, 29), 50)]
    inside = _rows(conn, cid, "trade_date BETWEEN %s AND %s", (window.start, window.end))
    assert date(2020, 1, 1) not in [d for d, _ in inside]
    assert len(inside) == len(fetched_days)


@pytest.mark.integration
def test_shrinking_replacement_is_still_refused_inside_the_window(conn):
    """창 안 기존 행보다 적게 받으면 지우지 않고 덮어쓰기만 한다.

    창 밖 행 수는 비교에 들어가지 않는다.
    """
    cid = _company(conn)
    window = resolve(date(2024, 1, 1), date(2024, 1, 31), 550, TODAY)
    existing_days = _weekdays(window.start, window.end)
    _put(conn, cid, existing_days, 100.0)
    _put(conn, cid, _weekdays(date(2025, 3, 3), date(2025, 12, 31)), 200.0)  # 창 밖, 비교 대상 아님

    fetched = [
        {"company_id": cid, "trade_date": d, "close_local": 101.0, "volume": 1}
        for d in existing_days[:5]
    ]
    skipped = batch_daily.replace_daily_window(conn, fetched, [cid], window)

    assert skipped == [(cid, 5, len(existing_days))]
    inside = _rows(conn, cid, "trade_date BETWEEN %s AND %s", (window.start, window.end))
    assert len(inside) == len(existing_days)
    assert sum(1 for _, close in inside if close == 101) == 5


@pytest.mark.integration
def test_nightly_default_window_keeps_backfilled_history(conn):
    """새벽 체인의 기본 창(오늘부터 550일)이 소급으로 넣은 그 이전 행을 지우지 않는다."""
    cid = _company(conn)
    history = _weekdays(date(2016, 8, 1), date(2016, 8, 31))
    _put(conn, cid, history, 50.0)

    window = resolve(None, None, 550, TODAY)
    fetched = [
        {"company_id": cid, "trade_date": d, "close_local": 100.0, "volume": 1}
        for d in _weekdays(window.start, window.end)
    ]
    batch_daily.replace_daily_window(conn, fetched, [cid], window)

    assert [d for d, _ in _rows(conn, cid, "trade_date < %s", (window.start,))] == history
