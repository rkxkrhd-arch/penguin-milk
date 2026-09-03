"""KIS 현재가(`fetch_quote`) 회귀. 네트워크 없음.

응답 모양은 2026-09-03 실키 검증에서 뜬 값을 그대로 옮겼다:
- 국내: `output.stck_prpr`(현재가)·`stck_sdpr`(기준가=전일종가)·`prdy_vrss`(전일대비)
- 미국: `output.last`·`base`, 틀린 거래소는 오류가 아니라 rt_cd=0 + 전 필드 빈 문자열
"""

import pytest

from collector import price_kis


@pytest.fixture(autouse=True)
def _clear_exchange_cache():
    price_kis._US_EXCHANGE_CACHE.clear()
    yield
    price_kis._US_EXCHANGE_CACHE.clear()


class FakeClient:
    """국내/해외 현재가를 흉내내는 가짜 KIS. 호출 인자를 기록한다."""

    def __init__(self, kr: dict | None = None, us: dict | None = None):
        self.kr = kr or {}                     # {종목코드: output}
        self.us = us or {}                     # {(거래소, 심볼): output}
        self.calls: list[dict] = []

    def get(self, path, tr_id, params):
        self.calls.append(params)
        if "domestic" in path:
            return {"rt_cd": "0", "output": self.kr.get(params["FID_INPUT_ISCD"], {})}
        # 미상장 조합도 200 + rt_cd=0으로 오고, 값만 전부 빈 문자열이다
        empty = dict.fromkeys(("rsym", "base", "last", "diff", "rate", "sign"), "")
        return {"rt_cd": "0", "output": self.us.get((params["EXCD"], params["SYMB"]), empty)}


SAMSUNG = {"stck_prpr": "253500", "stck_sdpr": "250500", "prdy_vrss": "3000",
           "prdy_vrss_sign": "2"}
NVDA = {"rsym": "DNASNVDA", "base": "217.4400", "last": "224.4100", "diff": "6.9700"}
JPM = {"rsym": "DNYSJPM", "base": "354.9500", "last": "356.2200", "diff": "1.2700"}


def test_domestic_quote():
    client = FakeClient(kr={"005930": SAMSUNG})
    message = price_kis.fetch_quote(client, "KR", "005930")
    assert message["price"] == "253500"
    assert message["prevClose"] == "250500"
    assert message["market"] == "KR" and message["code"] == "005930"
    assert client.calls[0]["FID_COND_MRKT_DIV_CODE"] == "J"


def test_domestic_prev_close_survives_a_down_day():
    """하락일. 기준가를 쓰지 않고 `prdy_vrss`를 빼면 전일종가가 반대로 나온다."""
    down = {"stck_prpr": "250500", "stck_sdpr": "253500", "prdy_vrss": "3000",
            "prdy_vrss_sign": "5"}
    message = price_kis.fetch_quote(FakeClient(kr={"005930": down}), "KR", "005930")
    assert message["prevClose"] == "253500"


def test_domestic_unknown_code_returns_none():
    assert price_kis.fetch_quote(FakeClient(), "KR", "999999") is None


def test_us_quote_uses_last_and_base():
    client = FakeClient(us={("NAS", "NVDA"): NVDA})
    message = price_kis.fetch_quote(client, "US", "NVDA")
    assert message["price"] == "224.4100" and message["prevClose"] == "217.4400"
    assert client.calls[0]["EXCD"] == "NAS"  # 나스닥이 첫 후보 — 개별주 대부분이 여기다


def test_us_falls_through_to_the_right_exchange():
    client = FakeClient(us={("NYS", "JPM"): JPM})
    message = price_kis.fetch_quote(client, "US", "JPM")
    assert message["price"] == "356.2200"
    assert [c["EXCD"] for c in client.calls] == ["NAS", "NYS"]


def test_us_exchange_is_cached_between_polls():
    """60초 폴링마다 후보를 처음부터 훑으면 NYSE 종목은 매 주기 한도를 2배로 태운다."""
    client = FakeClient(us={("NYS", "JPM"): JPM})
    price_kis.fetch_quote(client, "US", "JPM")
    client.calls.clear()
    assert price_kis.fetch_quote(client, "US", "JPM")["price"] == "356.2200"
    assert [c["EXCD"] for c in client.calls] == ["NYS"]


def test_us_stale_cache_is_dropped():
    """캐시가 빗나가면 다음 주기엔 다시 탐색해야 한다 — 영원히 None을 뱉으면 안 된다."""
    price_kis._US_EXCHANGE_CACHE["JPM"] = "AMS"
    client = FakeClient(us={("NYS", "JPM"): JPM})
    assert price_kis.fetch_quote(client, "US", "JPM") is None
    assert "JPM" not in price_kis._US_EXCHANGE_CACHE
    assert price_kis.fetch_quote(client, "US", "JPM")["price"] == "356.2200"


def test_us_unknown_symbol_tries_every_exchange_then_gives_up():
    client = FakeClient()
    assert price_kis.fetch_quote(client, "US", "ZZZZ") is None
    assert [c["EXCD"] for c in client.calls] == ["NAS", "NYS", "AMS"]


def test_us_asof_carries_the_fifteen_minute_delay():
    """무료 시세는 15분 지연(FR-001) — asOf가 현재 시각이면 뒤쪽 판정이 앞당겨진다."""
    kr = price_kis.fetch_quote(FakeClient(kr={"005930": SAMSUNG}), "KR", "005930")
    us = price_kis.fetch_quote(FakeClient(us={("NAS", "NVDA"): NVDA}), "US", "NVDA")
    assert kr["asOf"] - us["asOf"] >= price_kis.US_DELAY_SECONDS - 5
