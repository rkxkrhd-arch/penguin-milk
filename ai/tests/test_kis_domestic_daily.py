"""KIS 국내 일봉 페이징 — `daily_price` 실데이터 원천. 네트워크 없음.

해외(`test_kis_daily.py`)와 같은 100행 상한을 받지만 파라미터 모양이 다르다: `BYMD` 대신
`FID_INPUT_DATE_1/2` 구간을 주고, 응답 필드도 `xymd/clos`가 아니라 `stck_bsop_date/stck_clpr`다.
필드명을 하나 틀리면 **예외가 아니라 0건**이 되고, 그러면 그 종목만 조용히 옛 데이터로 남는다.
"""

from datetime import date, timedelta

import pytest

from collector import price_kis

D = date


class FakeDomesticClient:
    """`output2`를 날짜 내림차순 100행씩 돌려주는 가짜 KIS 국내 API."""

    def __init__(self, bars: dict, page: int = 100):
        self.bars = bars              # {date: (종가, 거래량)}
        self.page = page
        self.calls: list[dict] = []

    def get(self, path, tr_id, params):
        self.calls.append(params)
        assert path == price_kis.DOMESTIC_DAILY_PATH
        assert tr_id == price_kis.DOMESTIC_DAILY_TR_ID
        cutoff = _parse(params["FID_INPUT_DATE_2"])
        floor = _parse(params["FID_INPUT_DATE_1"])
        rows = sorted((d for d in self.bars if floor <= d <= cutoff), reverse=True)[: self.page]
        return {"output2": [
            {
                "stck_bsop_date": d.strftime("%Y%m%d"),
                "stck_clpr": f"{self.bars[d][0]:.0f}",
                "acml_vol": str(self.bars[d][1]),
            }
            for d in rows
        ]}


def _parse(raw: str) -> D:
    return D(int(raw[:4]), int(raw[4:6]), int(raw[6:]))


def business_bars(start: D, end: D, base: float = 70000.0) -> dict:
    """영업일마다 (종가, 거래량). 거래량은 0이 아니어야 적재 대상이 된다."""
    out, day, i = {}, start, 0
    while day <= end:
        if day.weekday() < 5:
            out[day] = (base + i * 100, 1_000_000 + i)
            i += 1
        day += timedelta(days=1)
    return out


def test_returns_close_and_volume_ascending():
    bars = business_bars(D(2026, 8, 3), D(2026, 9, 4))
    points = price_kis.fetch_domestic_daily(FakeDomesticClient(bars), "005930",
                                            D(2026, 8, 3), D(2026, 9, 4))
    assert [(d, c, v) for d, (c, v) in sorted(bars.items())] == points
    assert points == sorted(points)  # 오름차순 — 차트가 그대로 그린다


def test_pages_back_beyond_hundred_rows():
    """1Y 탭은 250거래일 + MA60 룩백 60 = 310행이 필요하다 — 반드시 페이징을 탄다."""
    bars = business_bars(D(2025, 3, 7), D(2026, 9, 4))
    client = FakeDomesticClient(bars)
    points = price_kis.fetch_domestic_daily(client, "005930", D(2025, 3, 7), D(2026, 9, 4))

    assert len(points) == len(bars)
    assert len(client.calls) >= 4
    assert points[0][0] == min(bars) and points[-1][0] == max(bars)


def test_range_is_clipped_to_start_and_end():
    bars = business_bars(D(2026, 6, 1), D(2026, 9, 4))
    points = price_kis.fetch_domestic_daily(FakeDomesticClient(bars), "005930",
                                            D(2026, 8, 10), D(2026, 8, 20))
    assert points
    assert all(D(2026, 8, 10) <= d <= D(2026, 8, 20) for d, _, _ in points)


def test_stops_when_no_older_data():
    """상장 이전으로는 못 간다 — 같은 지점이 반복되면 멈춘다(무한 루프 금지)."""
    bars = business_bars(D(2026, 8, 24), D(2026, 8, 28))
    client = FakeDomesticClient(bars)
    points = price_kis.fetch_domestic_daily(client, "005930", D(2020, 1, 1), D(2026, 8, 28))

    assert len(points) == 5
    assert len(client.calls) <= 3


def test_unknown_code_returns_empty():
    assert price_kis.fetch_domestic_daily(FakeDomesticClient({}), "999999",
                                          D(2026, 8, 1), D(2026, 9, 2)) == []


@pytest.mark.parametrize("bad", [
    {"stck_bsop_date": "", "stck_clpr": "70000", "acml_vol": "1"},
    {"stck_bsop_date": "20260901", "acml_vol": "1"},                    # 종가 없음
    {"stck_bsop_date": "not-a-date", "stck_clpr": "70000", "acml_vol": "1"},
])
def test_malformed_rows_are_skipped(bad):
    class OneRow:
        def get(self, path, tr_id, params):
            return {"output2": [bad]}

    assert price_kis.fetch_domestic_daily(OneRow(), "005930", D(2026, 8, 1), D(2026, 9, 2)) == []


def test_requests_adjusted_price():
    """수정주가로 받아야 액면분할 구간이 현재가와 같은 축에 놓인다 — 원주가면 계단이 생긴다."""
    client = FakeDomesticClient(business_bars(D(2026, 8, 3), D(2026, 8, 7)))
    price_kis.fetch_domestic_daily(client, "005930", D(2026, 8, 3), D(2026, 8, 7))

    assert client.calls[0]["FID_ORG_ADJ_PRC"] == price_kis.DOMESTIC_ADJUSTED_PRICE
    assert client.calls[0]["FID_PERIOD_DIV_CODE"] == "D"


def test_zero_volume_rows_survive_the_fetch():
    """조회는 응답을 그대로 옮긴다 — 거래일 판정은 `batch_daily`가 한다(is_traded 주석)."""
    bars = {D(2026, 9, 4): (270000.0, 15_000_000), D(2026, 9, 8): (270000.0, 0)}
    points = price_kis.fetch_domestic_daily(FakeDomesticClient(bars), "005930",
                                            D(2026, 9, 1), D(2026, 9, 8))
    assert [v for _, _, v in points] == [15_000_000, 0]


def test_fetch_daily_routes_by_market():
    """국내/해외 분기를 호출부가 알 필요가 없다."""
    kr = FakeDomesticClient(business_bars(D(2026, 8, 3), D(2026, 8, 7)))
    points = price_kis.fetch_daily(kr, "KR", "005930", D(2026, 8, 3), D(2026, 8, 7))

    assert len(points) == 5
    assert kr.calls[0]["FID_INPUT_ISCD"] == "005930"   # 국내 파라미터로 나갔다
