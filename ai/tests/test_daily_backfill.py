"""`daily_price` 실데이터 백필 — `batch_daily.real_daily_prices`. 네트워크·DB 없음.

이 함수가 차트·거래량·MA·52주 최고 대비의 유일한 원천을 만든다. 여기서 한 행이 잘못
들어가면 화면 네 곳이 함께 틀린다 — 실제로 `52주 최고 대비 +168.8%`가 그렇게 나왔다.
"""

from datetime import date, timedelta
from decimal import Decimal

import pytest

from collector import batch_daily

D = date
plan = batch_daily.plan_window_replacement


@pytest.fixture(autouse=True)
def _no_sleep(monkeypatch):
    """호출 간 예의(0.3초)는 실제 API에만 필요하다 — 테스트를 48배 느리게 만들 이유가 없다."""
    monkeypatch.setattr(batch_daily.time_mod, "sleep", lambda _: None)


def fake_fetch(table: dict):
    """{(market, code): [(날짜, 종가, 거래량)] 또는 Exception} → fetch_daily 대역."""
    def _fetch(_client, market, code, _start, _end):
        result = table[(market, code)]
        if isinstance(result, Exception):
            raise result
        return result
    return _fetch


COMPANIES = [(1, "KR", "005930"), (2, "US", "NVDA")]


def test_rows_match_the_upsert_parameters(monkeypatch):
    """행의 키가 `UPSERT_DAILY_PRICE`의 이름 있는 파라미터와 정확히 같아야 한다."""
    monkeypatch.setattr(batch_daily, "fetch_daily", fake_fetch({
        ("KR", "005930"): [(D(2026, 9, 4), 270000.0, 15_000_000)],
        ("US", "NVDA"): [(D(2026, 9, 4), 230.36, 135_352_420)],
    }))

    rows, ok, failed = batch_daily.real_daily_prices(None, COMPANIES, D(2026, 9, 8), 550)

    assert ok == [1, 2] and failed == []
    assert rows[0] == {
        "company_id": 1,
        "trade_date": D(2026, 9, 4),
        "close_local": Decimal("270000.0000"),
        "volume": 15_000_000,
    }
    # 소수 종가도 4자리로 눌러 담는다 — daily_price.close_local 스케일과 맞춘다
    assert rows[1]["close_local"] == Decimal("230.3600")


def test_zero_volume_placeholder_is_dropped(monkeypatch):
    """★ 개장 전 자리표시자를 버린다.

    KIS는 미국장 개장 전 조회에 **전일 종가·거래량 0**인 오늘 행을 끼워 준다
    (2026-09-08 03:00 ET, NVDA 실측). 그대로 넣으면 최근 두 종가가 같아져
    `SeedRunner`가 만드는 등락률이 `0.00%`로 죽는다 — 미국 4종목이 전부 그랬다.
    """
    monkeypatch.setattr(batch_daily, "fetch_daily", fake_fetch({
        ("KR", "005930"): [(D(2026, 9, 7), 269500.0, 18_000_000)],
        ("US", "NVDA"): [
            (D(2026, 9, 3), 228.45, 134_681_610),
            (D(2026, 9, 4), 230.36, 135_352_420),
            (D(2026, 9, 8), 230.36, 0),          # ← 개장 전 자리표시자
        ],
    }))

    rows, ok, _ = batch_daily.real_daily_prices(None, COMPANIES, D(2026, 9, 8), 550)

    nvda = [r for r in rows if r["company_id"] == 2]
    assert [r["trade_date"] for r in nvda] == [D(2026, 9, 3), D(2026, 9, 4)]
    assert ok == [1, 2]           # 한 행을 버렸을 뿐 종목은 성공이다


def test_symbol_with_only_placeholder_rows_counts_as_failed(monkeypatch):
    """거래량 0만 온 종목은 실패로 센다 — 성공으로 두면 호출부가 그 구간을 지워 버린다."""
    monkeypatch.setattr(batch_daily, "fetch_daily", fake_fetch({
        ("KR", "005930"): [(D(2026, 9, 7), 269500.0, 18_000_000)],
        ("US", "NVDA"): [(D(2026, 9, 8), 230.36, 0)],
    }))

    rows, ok, failed = batch_daily.real_daily_prices(None, COMPANIES, D(2026, 9, 8), 550)

    assert ok == [1]
    assert failed == ["US:NVDA"]
    assert all(r["company_id"] == 1 for r in rows)


def test_one_symbol_failing_does_not_stop_the_rest(monkeypatch):
    """48종목 중 하나가 티커 변경으로 죽어도 나머지 47종목을 버리지 않는다."""
    monkeypatch.setattr(batch_daily, "fetch_daily", fake_fetch({
        ("KR", "005930"): RuntimeError("KIS 호출 실패"),
        ("US", "NVDA"): [(D(2026, 9, 4), 230.36, 135_352_420)],
    }))

    rows, ok, failed = batch_daily.real_daily_prices(None, COMPANIES, D(2026, 9, 8), 550)

    assert ok == [2]
    assert failed == ["KR:005930"]
    assert len(rows) == 1


def test_empty_response_counts_as_failed(monkeypatch):
    monkeypatch.setattr(batch_daily, "fetch_daily", fake_fetch({
        ("KR", "005930"): [],
        ("US", "NVDA"): [(D(2026, 9, 4), 230.36, 135_352_420)],
    }))

    _, ok, failed = batch_daily.real_daily_prices(None, COMPANIES, D(2026, 9, 8), 550)

    assert ok == [2] and failed == ["KR:005930"]


def test_requested_window_covers_the_one_year_tab(monkeypatch):
    """기본 550일이 1Y 탭(250거래일 + MA60 룩백 60)을 덮어야 한다."""
    seen: dict[str, D] = {}

    def _fetch(_client, market, code, start, end):
        seen["start"], seen["end"] = start, end
        return [(end, 100.0, 1)]

    monkeypatch.setattr(batch_daily, "fetch_daily", _fetch)
    batch_daily.real_daily_prices(None, [(1, "KR", "005930")], D(2026, 9, 8), 550)

    span = (seen["end"] - seen["start"]).days
    # 주말·공휴일을 빼고도 310거래일이 남아야 한다 — 달력일의 약 5/7이 거래일이다
    assert span * 5 / 7 > batch_daily.MIN_TRADING_DAYS_FOR_1Y


def _row(company_id: int, day: int) -> dict:
    return {"company_id": company_id, "trade_date": D(2026, 9, day), "close_local": 1, "volume": 1}


def test_window_is_replaced_when_fetch_is_not_smaller():
    """받은 것이 기존 이상이면 구간을 갈아도 안전하다 — 목 공휴일 행을 걷어내는 목적."""
    rows = [_row(1, d) for d in range(1, 6)]          # 5행
    replaceable, skipped = plan(rows, [1], {1: 5})

    assert replaceable == [1] and skipped == []


def test_shrinking_replacement_is_refused():
    """★ 받은 것이 기존보다 적으면 지우지 않는다.

    KIS 페이징은 중간의 빈 응답에서 멈춘다. 짧지만 성공한 결과를 그대로 반영하면
    `DELETE`가 550일을 100일로 줄여 **1Y 차트 범위가 조용히 사라진다.** 매일 새벽 도는
    경로라 한 번의 딸꾹질이 그대로 굳는다. 지우지 않고 덮어쓰기만 하면 받은 날짜는
    갱신되고 나머지 과거는 남는다.
    """
    rows = [_row(1, d) for d in range(1, 4)]          # 3행만 받았는데
    replaceable, skipped = plan(rows, [1], {1: 370})  # DB에는 370행

    assert replaceable == []
    assert skipped == [(1, 3, 370)]


def test_first_backfill_into_empty_table_replaces():
    """처음 넣을 때는 기존이 0이라 항상 교체된다 — 가드가 초기 백필을 막지 않는다."""
    replaceable, skipped = plan([_row(1, 1)], [1], {1: 0})

    assert replaceable == [1] and skipped == []


def test_each_company_is_judged_on_its_own():
    """한 종목이 잘렸다고 나머지까지 덮어쓰기로 떨어뜨리지 않는다."""
    rows = [_row(1, d) for d in range(1, 6)] + [_row(2, 1)]
    replaceable, skipped = plan(rows, [1, 2], {1: 5, 2: 300})

    assert replaceable == [1]
    assert skipped == [(2, 1, 300)]


def test_short_history_is_reported(monkeypatch, caplog):
    """거래일이 모자란 종목은 조용히 넘어가지 않는다 — 1Y에서 MA60이 끊긴다."""
    monkeypatch.setattr(batch_daily, "fetch_daily", fake_fetch({
        ("KR", "005930"): [(D(2026, 9, 4) - timedelta(days=i), 70000.0, 1) for i in range(5)],
    }))

    rows, ok, _ = batch_daily.real_daily_prices(None, [(1, "KR", "005930")], D(2026, 9, 8), 550)
    with caplog.at_level("WARNING", logger="batch_daily"):
        batch_daily._warn_short_history(rows, ok)

    assert "1Y" in caplog.text
