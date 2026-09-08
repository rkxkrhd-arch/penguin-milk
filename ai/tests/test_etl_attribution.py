"""FR-004 거래일 귀속 — 장 마감 후·주말·공휴일 (T077 일부).

대상: `jobs/etl_news.py`의 순수 함수부(Spark 없이 임포트 가능해야 한다).

**왜 이 파일이 생겼나.** 구현이 `published_at.date()`만 봐서 "장 마감 후"를 처리하지
않았는데, 도크스트링에는 처리한다고 적혀 있었고 `_demo`의 자체 점검도 날짜 경계만
확인해 통과했다. 그 결과 05:30 KST에 도는 일일 배치가 `--date 오늘`로 물어보면 아직
발행되지 않은 기사를 찾게 되어 **2026-09-02~09-08 내내 토픽을 0건 만들었다.**
간밤 기사는 전부 전날에 귀속돼 있었다.
"""

import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "jobs"))

from etl_news import attribute_trading_day  # noqa: E402

# 2026-09-07(월)·09-08(화)은 거래일, 09-05·06은 주말.
TRADING = {date(2026, 9, 4), date(2026, 9, 7), date(2026, 9, 8)}


def _closes(hour: int, minute: int = 0) -> dict:
    """거래일 → 마감 에폭 초. KR은 06:30 UTC, US는 20:00 UTC다."""
    return {
        d: int(datetime(d.year, d.month, d.day, hour, minute, tzinfo=timezone.utc).timestamp())
        for d in TRADING
    }


KR = _closes(6, 30)
US = _closes(20, 0)


def _at(y, m, d, h, mi=0):
    return datetime(y, m, d, h, mi, tzinfo=timezone.utc)


# --- 장 마감 경계 ---


def test_before_close_stays_same_day():
    assert attribute_trading_day(_at(2026, 9, 7, 5, 0), "kr", TRADING, KR) == date(2026, 9, 7)


def test_after_close_moves_to_next_trading_day():
    # 이것이 일일 배치 공백의 핵심이다 — 09-07 장 마감 뒤 기사는 09-08의 "오늘의 토픽"이다.
    assert attribute_trading_day(_at(2026, 9, 7, 10, 0), "kr", TRADING, KR) == date(2026, 9, 8)


def test_exactly_at_close_moves_to_next_trading_day():
    # 반개구간 — 003 MarketHours가 주문 마감을 같은 규칙으로 판정한다.
    assert attribute_trading_day(_at(2026, 9, 7, 6, 30), "kr", TRADING, KR) == date(2026, 9, 8)


def test_market_close_differs_by_market():
    """같은 시각이라도 시장이 다르면 판정이 갈린다. 09-07 12:00 UTC는 KR 마감 뒤,
    US 마감(20:00 UTC) 전이다."""
    noon = _at(2026, 9, 7, 12, 0)
    assert attribute_trading_day(noon, "kr", TRADING, KR) == date(2026, 9, 8)
    assert attribute_trading_day(noon, "us", TRADING, US) == date(2026, 9, 7)


# --- 주말·공휴일 (기존 동작이 그대로인지) ---


def test_weekend_rolls_forward():
    saturday = _at(2026, 9, 5, 23, 0)
    assert attribute_trading_day(saturday, "kr", TRADING, KR) == date(2026, 9, 7)


def test_weekend_after_close_still_next_trading_day():
    """주말은 거래일이 아니므로 마감 시각을 볼 것도 없다."""
    sunday = _at(2026, 9, 6, 2, 0)
    assert attribute_trading_day(sunday, "kr", TRADING, KR) == date(2026, 9, 7)


# --- 캘린더 결손 하위 호환 ---


def test_without_closes_falls_back_to_date_only():
    """`closes`를 안 넘기면 예전 동작. 캘린더 결손으로 기사를 통째로 잃는 것보다 낫다."""
    after_close = _at(2026, 9, 7, 10, 0)
    assert attribute_trading_day(after_close, "kr", TRADING) == date(2026, 9, 7)


def test_missing_close_for_one_day_falls_back_for_that_day():
    partial = dict(KR)
    del partial[date(2026, 9, 7)]
    assert attribute_trading_day(_at(2026, 9, 7, 10, 0), "kr", TRADING, partial) == date(2026, 9, 7)


# --- 반환 타입 (T077 — UDF가 문자열로 바꿔 넘기는 값의 원본) ---


def test_returns_date_not_datetime():
    """`StringType()` UDF에 `datetime`을 흘리면 PySpark가 `str(date)`가 아니라
    `GregorianCalendar[...]` repr을 담아 `== date_str` 비교가 영영 안 맞는다
    (2026-09-06 백필에서 5개국·3일 산출물이 통째로 0이었다)."""
    out = attribute_trading_day(_at(2026, 9, 7, 5, 0), "kr", TRADING, KR)
    assert type(out) is date
    assert out.isoformat() == "2026-09-07"


def test_calendar_gap_returns_a_date_within_14_days():
    """거래일 집합이 비면 14일 전진 후 그대로 돌려준다 — 예외로 배치를 세우지 않는다."""
    out = attribute_trading_day(_at(2026, 9, 7, 5, 0), "kr", set(), {})
    assert type(out) is date
    assert out == date(2026, 9, 7) + timedelta(days=14)
