"""S15P21E103-278 — 분할 보정. 주식수를 종가와 같은 기준으로 올린다.

`daily_price`는 액면분할이 **소급 반영된** 값이고 EDGAR 주식수는 공시 당시 그대로다. 둘을 그냥
곱하면 뒤에 분할한 종목의 시가총액이 그 배수만큼 작아지고 PER·PBR이 함께 틀린다. 2020년 2월
NVDA가 PER 1.6으로 들어갔던 것이 그것이다(실제는 60 근처).

여기서 지키는 것:
① 자르는 기준은 **공시일**이다 — as-of가 아니다,
② 분할이 없는 종목과 사전에 없는 종목은 값이 그대로다,
③ 실측 수치(NVDA 2020-02-21)가 되살아난다,
④ 사전 형식 위반은 DictionaryError로 거절한다.
"""

from datetime import date
from pathlib import Path

import pytest

from collector.financial import (
    adjusted_shares,
    compute_snapshot,
    load_stock_splits,
)
from common.dictionaries import DictionaryError

SPLITS_CSV = Path(__file__).parents[1] / "dictionaries" / "stock_splits.csv"

# NVDA는 2021-07-20에 4:1, 2024-06-10에 10:1로 나눴다. 둘 다 2020년 공시보다 뒤다.
NVDA_SPLITS = [(date(2021, 7, 20), 4.0), (date(2024, 6, 10), 10.0)]


def _shares(value: float, disclosed: date) -> dict:
    return {
        "metric": "dei:EntityCommonStockSharesOutstanding",
        "fiscal_period": "2019Q4",
        "value": value,
        "disclosed_on": disclosed,
    }


# ─────────────── 자르는 기준은 공시일이다 ───────────────


def test_splits_after_the_filing_are_multiplied_in():
    fact = _shares(612_000_000, date(2020, 2, 20))
    assert adjusted_shares(fact, NVDA_SPLITS) == pytest.approx(612_000_000 * 40)


def test_splits_before_the_filing_are_left_alone():
    """분할 뒤에 나온 공시는 이미 새 기준이다 — 다시 곱하면 두 번 센다."""
    fact = _shares(24_530_000_000, date(2024, 8, 28))
    assert adjusted_shares(fact, NVDA_SPLITS) == pytest.approx(24_530_000_000)


def test_only_the_splits_after_the_filing_count():
    """2021-08 공시는 4:1 뒤·10:1 앞이다 — 10만 곱해져야 한다."""
    fact = _shares(2_500_000_000, date(2021, 8, 20))
    assert adjusted_shares(fact, NVDA_SPLITS) == pytest.approx(2_500_000_000 * 10)


def test_no_splits_leaves_the_count_as_filed():
    fact = _shares(1_169_661_536, date(2020, 1, 28))
    assert adjusted_shares(fact, None) == pytest.approx(1_169_661_536)
    assert adjusted_shares(fact, []) == pytest.approx(1_169_661_536)


# ─────────────── 실측 재현 (2020-02-21 NVDA) ───────────────


def test_nvidia_market_cap_comes_back_to_the_real_scale():
    """보정 전에는 시총이 45억 달러로 나왔다. 실제 그날 시총은 1,790억 근처다.

    `daily_price`의 2020-02-21 종가 7.3024는 분할 40배가 소급 반영된 값이고, 그날 실제
    종가는 약 292달러였다. 주식수 612,000,000은 2020-02-20 공시 그대로다.
    """
    resolved = {
        "shares_outstanding": [_shares(612_000_000, date(2020, 2, 20))],
        "net_income": [
            {
                "metric": "us-gaap:NetIncomeLoss",
                "fiscal_period": "2019FY",
                "value": 2_796_000_000,
                "disclosed_on": date(2020, 2, 20),
            }
        ],
    }
    as_of = date(2020, 2, 23)

    before = compute_snapshot(resolved, price=7.3024, as_of=as_of)
    after = compute_snapshot(resolved, price=7.3024, as_of=as_of, splits=NVDA_SPLITS)

    assert before["per"] == pytest.approx(after["per"] / 40)
    # 2020년 2월 NVDA의 PER은 60 근처다. 보정 전에는 1.6이었다
    assert 50 < after["per"] < 80
    assert before["per"] < 2


def test_missing_shares_still_yields_none_not_zero():
    """주식수가 없으면 PER·PBR은 None이다 — 보정이 끼어들어 0을 만들지 않는다(SC-010)."""
    snap = compute_snapshot({}, price=7.3024, splits=NVDA_SPLITS)
    assert snap["per"] is None and snap["pbr"] is None
    assert not any(v == 0 for v in snap.values())


# ─────────────── 사전 ───────────────


def test_shipped_dictionary_loads_and_holds_the_two_split_tickers():
    splits = load_stock_splits(SPLITS_CSV)

    assert splits[("US", "NVDA")] == [(date(2021, 7, 20), 4.0), (date(2024, 6, 10), 10.0)]
    assert splits[("US", "TSLA")] == [(date(2020, 8, 31), 5.0), (date(2022, 8, 25), 3.0)]
    # 날짜 오름차순이어야 곱하는 순서를 생각하지 않아도 된다
    for rows in splits.values():
        assert rows == sorted(rows)


@pytest.mark.parametrize(
    ("body", "reason"),
    [
        ("market,code,ex_date,ratio\nUS,NVDA,2021-07-20,4\n", "헤더"),
        ("market,code,ex_date,ratio,note\nUS,NVDA,2021-07-20,4,\n", "빈 칸"),
        ("market,code,ex_date,ratio,note\nJP,NVDA,2021-07-20,4,x\n", "미지의 market"),
        ("market,code,ex_date,ratio,note\nUS,NVDA,2021-07,4,x\n", "ex_date 형식"),
        ("market,code,ex_date,ratio,note\nUS,NVDA,2021-07-20,넷,x\n", "ratio가 수가 아님"),
        ("market,code,ex_date,ratio,note\nUS,NVDA,2021-07-20,1,x\n", "ratio 1은 무의미"),
        ("market,code,ex_date,ratio,note\nUS,NVDA,2021-07-20,-4,x\n", "ratio 음수"),
        (
            "market,code,ex_date,ratio,note\nUS,NVDA,2021-07-20,4,x\nUS,NVDA,2021-07-20,10,y\n",
            "같은 날 중복",
        ),
    ],
)
def test_malformed_dictionary_is_rejected(tmp_path, body, reason):
    """조용히 넘어가면 그 종목만 보정이 빠져 PER이 배수만큼 틀린 채 남는다."""
    path = tmp_path / "stock_splits.csv"
    path.write_text(body, encoding="utf-8")

    with pytest.raises(DictionaryError):
        load_stock_splits(path)
