"""T065 — KIS 해외 일봉 페이징. 네트워크 없음.

1콜 100행 상한이라 σ₂₀ 워밍업(20 관측)이나 3개월 백필은 반드시 페이징을 탄다.
페이징이 멈추지 않으면 배치가 영원히 안 끝나고, 너무 일찍 멈추면 σ가 얕아진다.
"""

from datetime import date

import pytest

from collector import price_kis

D = date


class FakeClient:
    """`output2`를 날짜 내림차순 100행씩 돌려주는 가짜 KIS. 호출 인자를 기록한다."""

    def __init__(self, closes: dict, exchange: str = "AMS", page: int = 100):
        self.closes = closes          # {date: 종가}
        self.exchange = exchange
        self.page = page
        self.calls: list[dict] = []

    def get(self, path, tr_id, params):
        self.calls.append(params)
        if params["EXCD"] != self.exchange:
            return {"output2": []}
        cutoff = D(
            int(params["BYMD"][:4]), int(params["BYMD"][4:6]), int(params["BYMD"][6:])
        )
        rows = sorted((d for d in self.closes if d <= cutoff), reverse=True)[: self.page]
        return {"output2": [
            {"xymd": d.strftime("%Y%m%d"), "clos": f"{self.closes[d]:.4f}"} for d in rows
        ]}


def business_series(start: D, end: D, base: float = 100.0) -> dict:
    out, day, i = {}, start, 0
    while day <= end:
        if day.weekday() < 5:
            out[day] = base + i
            i += 1
        day += __import__("datetime").timedelta(days=1)
    return out


def test_single_page_when_range_is_short():
    closes = business_series(D(2026, 8, 1), D(2026, 9, 2))
    client = FakeClient(closes)
    points = price_kis.fetch_overseas_daily(client, "USO", D(2026, 8, 1), D(2026, 9, 2))
    assert points == sorted(closes.items())
    # 구간 시작(8/1)이 주말이면 그 앞을 한 번 더 확인하고 빈 응답에 멈춘다
    assert len(client.calls) <= 2


def test_pages_back_beyond_hundred_rows():
    """250 영업일이면 100행 페이지로 3콜 이상 — 전부 모여야 σ₂₀이 얕아지지 않는다."""
    closes = business_series(D(2025, 9, 1), D(2026, 9, 2))
    client = FakeClient(closes)
    points = price_kis.fetch_overseas_daily(client, "USO", D(2025, 9, 1), D(2026, 9, 2))
    assert len(points) == len(closes)
    assert points == sorted(closes.items())
    assert len(client.calls) >= 3
    assert points[0][0] == min(closes) and points[-1][0] == max(closes)


def test_stops_when_no_older_data():
    """상장 이전으로는 못 간다 — 응답이 같은 지점을 반복하면 멈춘다(무한 루프 금지)."""
    closes = business_series(D(2026, 8, 24), D(2026, 8, 28))
    client = FakeClient(closes)
    points = price_kis.fetch_overseas_daily(client, "USO", D(2020, 1, 1), D(2026, 8, 28))
    assert len(points) == 5
    assert len(client.calls) <= 3


def test_range_is_clipped_to_start_and_end():
    closes = business_series(D(2026, 7, 1), D(2026, 9, 2))
    client = FakeClient(closes)
    points = price_kis.fetch_overseas_daily(client, "USO", D(2026, 8, 10), D(2026, 8, 20))
    assert all(D(2026, 8, 10) <= d <= D(2026, 8, 20) for d, _ in points)
    assert points


def test_finds_exchange_then_reuses_it():
    """거래소 탐색은 첫 페이지에서 한 번만 — 페이지마다 3콜씩 태우면 한도가 아깝다."""
    closes = business_series(D(2025, 9, 1), D(2026, 9, 2))
    client = FakeClient(closes, exchange="NYS")
    price_kis.fetch_overseas_daily(client, "USO", D(2025, 9, 1), D(2026, 9, 2))
    used = [c["EXCD"] for c in client.calls]
    assert used[0] == "AMS" and "NYS" in used      # 후보를 순서대로 시도
    assert used.count("AMS") == 1                  # 찾은 뒤에는 다시 안 본다


def test_unknown_symbol_returns_empty():
    client = FakeClient({}, exchange="AMS")
    assert price_kis.fetch_overseas_daily(client, "NOPE", D(2026, 8, 1), D(2026, 9, 2)) == []


@pytest.mark.parametrize("bad", [{"xymd": "", "clos": "1"}, {"xymd": "20260901"},
                                 {"xymd": "not-a-date", "clos": "1"}])
def test_malformed_rows_are_skipped(bad):
    class OneRow:
        def get(self, path, tr_id, params):
            return {"output2": [bad]}

    assert price_kis.fetch_overseas_daily(OneRow(), "USO", D(2026, 8, 1), D(2026, 9, 2)) == []
