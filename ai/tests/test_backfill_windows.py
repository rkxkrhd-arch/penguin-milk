"""확정 창 셋과 T016 표본 (009 FR-005-A · FR-008, tasks T014·T016).

창의 날짜가 문서·실행 명령·검증 세 군데에 흩어져 있으면 한쪽이 하루만 어긋나도
**검증이 채우지 않은 구간을 통과시킨다.** 정의는 하나이고 여기서 그것을 고정한다.
"""

from datetime import date, timedelta

import pytest

from backfill import verify
from backfill import windows as W

REF = date(2026, 9, 16)


def test_every_window_is_twelve_weeks():
    """창의 길이가 서로 다르면 창별 크레딧·소요 비교가 뜻을 잃는다."""
    assert [w.days for w in W.windows(REF)] == [84, 84, 84, 84]
    assert W.total_days(REF) == 336


def test_event_windows_start_on_a_monday_and_end_on_a_sunday():
    """사건 창의 관례다. 주차 진행(US4)이 주 단위라 창도 주에 맞춰 떨어진다.

    **최근 창은 여기에 넣지 않는다.** 그것은 기준일에 붙어 있어(실행일 직전 84일) 요일이
    기준일을 따라 움직인다. 사건 창처럼 못 박힌 날짜가 아니다.
    """
    for window in (W.W1, W.W2, W.W4):
        assert window.start.weekday() == 0, window
        assert window.end.weekday() == 6, window


def test_the_event_windows_are_the_dates_the_team_settled_on():
    """S15P21E103-238에서 정한 날짜다. 일반 지식으로 다시 추정하지 않는다."""
    assert (W.W1.start, W.W1.end) == (date(2020, 2, 3), date(2020, 4, 26))
    assert (W.W2.start, W.W2.end) == (date(2022, 2, 7), date(2022, 5, 1))
    # SVB는 2026-09-17에 더했다. 관례(월요일 시작 · 사건 17~21일 전)를 따라 잡았다.
    assert (W.W4.start, W.W4.end) == (date(2023, 2, 20), date(2023, 5, 14))


def test_each_event_window_leaves_room_before_the_event():
    """사건 앞 구간이 있어야 "그때 무엇을 보고 판단했는가"가 성립한다(T014)."""
    for window, event in ((W.W1, date(2020, 2, 24)),
                          (W.W2, date(2022, 2, 24)),
                          (W.W4, date(2023, 3, 10))):
        lead = (event - window.start).days
        assert 14 <= lead <= 21, (window, lead)


def test_the_recent_window_ends_on_the_reference_day():
    window = W.w3(REF)
    assert window.end == REF
    assert window.start == REF - timedelta(days=83)


def test_no_window_reaches_below_the_gdelt_title_floor():
    """2019년 10월보다 앞서면 제목이 0퍼센트라 관련성 게이트가 볼 텍스트가 없다(FR-009-A)."""
    for window in W.windows(REF):
        assert window.start >= W.USABLE_FLOOR, window


def test_windows_come_in_the_order_they_are_filled():
    """사건 구간을 먼저 채운다. 최근 창은 일일 배치가 이미 채우고 있어 마지막이다."""
    assert [w.key for w in W.windows(REF)] == ["W1", "W2", "W4", "W3"]


def test_contains_covers_both_ends():
    assert W.W1.contains(date(2020, 2, 3)) and W.W1.contains(date(2020, 4, 26))
    assert not W.W1.contains(date(2020, 2, 2))
    assert not W.W1.contains(date(2020, 4, 27))


# ── T016 표본 ──────────────────────────────────────────────────────────────────


def test_the_sample_is_thirty_days_and_repeats():
    """시드가 고정이라 오늘 실패한 날짜를 내일 그대로 다시 볼 수 있다."""
    first = verify.sample_dates(REF)
    assert len(first) == 30
    assert first == verify.sample_dates(REF)
    assert first == sorted(first)
    assert len(set(first)) == 30  # 같은 날짜를 두 번 뽑지 않는다


def test_the_sample_covers_every_window():
    picked = verify.sample_dates(REF)
    for window in W.windows(REF):
        assert any(window.contains(d) for d in picked), window


def test_every_sampled_day_is_inside_a_window():
    picked = verify.sample_dates(REF)
    for day in picked:
        assert any(w.contains(day) for w in W.windows(REF)), day


def test_the_control_sample_sits_between_the_windows():
    """창 밖 날짜는 시세가 있고 뉴스만 없어야 한다 — 결손이 아니라 설계다."""
    for day in verify.outside_dates(REF):
        assert W.W1.end < day < W.W2.start
        assert not any(w.contains(day) for w in W.windows(REF))


@pytest.mark.parametrize("sql", [
    verify.Q_CALENDAR, verify.Q_PRICE_COVERAGE, verify.Q_COMPANY_FIRST_DAY, verify.Q_FX_ASOF,
    verify.Q_SPX, verify.Q_SPX_GAPS, verify.Q_DAY_STATUS, verify.Q_TOPICS,
    verify.Q_ONE_YEAR, verify.Q_INTEGRITY,
])
def test_the_verification_never_writes(sql):
    """검증이 데이터를 고치면 그 뒤로는 무엇이 사실인지 알 수 없다."""
    upper = " ".join(sql.split()).upper()
    for forbidden in ("INSERT ", "UPDATE ", "DELETE ", "TRUNCATE", "DROP ", "CREATE "):
        assert forbidden not in upper, forbidden
    assert upper.startswith("SELECT")


def test_the_fx_check_asks_for_the_last_quote_before_the_next_day():
    """as-of는 그날 고시가 없으면 **직전 고시**다. 보간하지 않는다(FR-039)."""
    sql = " ".join(verify.Q_FX_ASOF.split())
    assert "ORDER BY as_of DESC LIMIT 1" in sql
    assert "Asia/Seoul" in sql  # 고시 시각은 KST 11:00이다


def test_the_spx_gap_query_reads_the_us_calendar():
    sql = " ".join(verify.Q_SPX_GAPS.split())
    assert "c.market = 'US'" in sql and "is_trading_day" in sql


def test_the_price_check_knows_about_late_listings():
    """상장이 늦은 종목은 그 전 날짜에 행이 없는 것이 정상이다.

    RIVN은 2021-11 상장이라 W1(2020)에 행이 있으면 오히려 틀린 것이다. 이것을 안 보면
    2020년 표본이 전부 "종목이 모자란 날"로 찍힌다(2026-09-16 첫 실행에서 실제로 그랬다).
    """
    sql = " ".join(verify.Q_COMPANY_FIRST_DAY.split())
    assert "min(d.trade_date)" in sql
    assert "LEFT JOIN" in sql  # 한 행도 없는 종목도 나와야 한다
