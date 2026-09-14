"""일봉 소급 구간 — `batch_daily.resolve_daily_window` (009 FR-002). 네트워크·DB 없음.

`--days`는 "오늘부터 뒤로 N일"만 말할 수 있어서 2016년을 받을 수 없었다. `--from/--to`가
임의 구간을 열되, **기본 동작은 한 글자도 바뀌지 않아야 한다** — 새벽 체인 ①-b가 매일 그
경로로 돌고 그것이 차트의 유일한 원천이다.

여기서 재는 것은 셋이다. 기본값이 그대로인가, 구간이 정확히 그 구간인가, 그리고 적재가
지우는 창이 요청한 시작일과 같은가. 마지막 것이 어긋나면 소급으로 넣은 과거 행을 다음
실행이 지운다.
"""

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
