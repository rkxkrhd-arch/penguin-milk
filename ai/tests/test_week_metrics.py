"""S51 — 주차 재무는 **공시일 기준**이다 (009 FR-038 · SC-013).

이 도구가 지켜야 하는 것은 넷이다.

1. **주차 경계가 백엔드와 같다** — k번째 주차의 끝은 `min(start_on + 7k - 1, end_on)`.
2. **as-of는 공시일이다** — 2월 공시분과 5월 공시분이 둘 다 있을 때 3월 주차는 2월 것만 본다.
   회계기간이 3월 이전이라도 5월에 공시된 팩트는 3월 주차에 새면 안 된다.
3. **시세도 as-of다** — PER은 주차 종료일 이하의 마지막 종가로 계산하고, 그 뒤 종가를 보지 않는다.
4. **결손은 None이다** — 팩트가 없는 종목도 행은 남되 7종이 전부 None이고, 0은 어디에도 없다.

산식은 `collector.financial.compute_snapshot`의 것이라 여기서 다시 검증하지 않는다 —
그 함수의 테스트는 `test_financial_normalize.py`에 있다.
"""

from datetime import date
from pathlib import Path

import pytest

from backfill import week_metrics as wm
from collector.financial import FACT_METRICS, SNAPSHOT_COLUMNS, load_financial_tags

DICT_DIR = Path(__file__).parents[1] / "dictionaries"

# resolve_facts가 기대하는 모양 그대로 — (metric, source) → priority 오름차순 태그 목록.
TAGS = {
    ("revenue", "edgar"): ["us-gaap:Revenues"],
    ("operating_income", "edgar"): ["us-gaap:OperatingIncomeLoss"],
    ("net_income", "edgar"): ["us-gaap:NetIncomeLoss"],
    ("total_liabilities", "edgar"): ["us-gaap:Liabilities"],
    ("total_equity", "edgar"): ["us-gaap:StockholdersEquity"],
    ("ocf", "edgar"): ["us-gaap:NetCashProvidedByUsedInOperatingActivities"],
    ("shares_outstanding", "edgar"): ["dei:EntityCommonStockSharesOutstanding"],
    ("revenue", "dart"): ["매출액"],
}

# 2020-02-03(월) 시작, 12주, 2020-04-26(일) 끝 — 정확히 12 × 7일.
PRESET = {"id": 3, "start_on": date(2020, 2, 3), "end_on": date(2020, 4, 26), "weeks": 12}
US = [(1, "US", "ACME")]


def _fact(tag, period, value, disclosed):
    return {
        "metric": tag,
        "fiscal_period": period,
        "value": value,
        "disclosed_on": date.fromisoformat(disclosed),
    }


def _rows_for(preset, facts, closes, companies=US):
    return wm.build_week_rows(
        preset, companies, {companies[0][0]: facts}, {companies[0][0]: closes}, TAGS
    )


def _row(rows, week_no, company_id=1):
    return next(r for r in rows if r["week_no"] == week_no and r["company_id"] == company_id)


# ─────────────────────────── 주차 경계 ───────────────────────────


def test_week_end_on_first_and_last_week():
    assert wm.week_end_on(PRESET["start_on"], PRESET["end_on"], 1) == date(2020, 2, 9)
    assert wm.week_end_on(PRESET["start_on"], PRESET["end_on"], 12) == date(2020, 4, 26)


def test_week_end_on_middle_weeks_step_by_seven_days():
    ends = [wm.week_end_on(PRESET["start_on"], PRESET["end_on"], k) for k in range(1, 13)]
    assert all((b - a).days == 7 for a, b in zip(ends, ends[1:], strict=False))


def test_week_end_on_caps_last_week_at_end_on():
    """프리셋이 주 중간에 끝나면 마지막 주차의 끝은 end_on이다 — 그 뒤 날짜를 보면 안 된다."""
    start, end = date(2020, 2, 3), date(2020, 2, 19)  # 수요일에 끝난다
    assert wm.week_end_on(start, end, 2) == date(2020, 2, 16)
    assert wm.week_end_on(start, end, 3) == date(2020, 2, 19)


def test_week_end_on_rejects_week_zero():
    with pytest.raises(ValueError):
        wm.week_end_on(PRESET["start_on"], PRESET["end_on"], 0)


def test_rows_carry_the_week_end_as_as_of_on():
    rows = _rows_for(PRESET, [], [])
    assert len(rows) == 12
    assert _row(rows, 1)["as_of_on"] == date(2020, 2, 9)
    assert _row(rows, 12)["as_of_on"] == date(2020, 4, 26)


# ─────────────────────────── SC-013 공시일 기준 ───────────────────────────


def _revenue_facts():
    """2019Q4는 2월 20일에, 2020Q1은 5월 5일에 공시됐다. 전년 동기는 훨씬 전에 공시됐다."""
    return [
        _fact("us-gaap:Revenues", "2018Q4", 100.0, "2019-02-20"),
        _fact("us-gaap:Revenues", "2019Q1", 200.0, "2019-05-05"),
        _fact("us-gaap:Revenues", "2019Q4", 120.0, "2020-02-20"),  # +20% YoY
        _fact("us-gaap:Revenues", "2020Q1", 300.0, "2020-05-05"),  # +50% YoY, 5월에 공시
    ]


# 3월 15일과 5월 10일이 각각 주차 끝이 되도록 시작일을 잡는다.
PRESET_SPRING = {"id": 4, "start_on": date(2020, 3, 9), "end_on": date(2020, 5, 10), "weeks": 9}


def test_march_week_sees_only_the_february_disclosure():
    rows = _rows_for(PRESET_SPRING, _revenue_facts(), [])
    march = _row(rows, 1)
    assert march["as_of_on"] == date(2020, 3, 15)
    assert march["revenue_yoy"] == pytest.approx(0.20)


def test_may_week_switches_to_the_may_disclosure():
    rows = _rows_for(PRESET_SPRING, _revenue_facts(), [])
    may = _row(rows, 9)
    assert may["as_of_on"] == date(2020, 5, 10)
    assert may["revenue_yoy"] == pytest.approx(0.50)


def test_fiscal_period_before_the_week_does_not_leak_if_disclosed_later():
    """2020Q1은 회계기간이 3월 이전이지만 5월에 공시됐다 — 3월 주차의 값을 바꾸면 안 된다."""
    without_q1 = [f for f in _revenue_facts() if f["fiscal_period"] != "2020Q1"]
    march_with = _row(_rows_for(PRESET_SPRING, _revenue_facts(), []), 1)
    march_without = _row(_rows_for(PRESET_SPRING, without_q1, []), 1)
    assert march_with["revenue_yoy"] == march_without["revenue_yoy"] == pytest.approx(0.20)


def test_all_weeks_share_one_fact_list_and_differ_only_by_as_of():
    """팩트는 한 번 읽고 주차마다 as-of만 바꾼다 — 공시 전 주차는 전부 2월 값이다."""
    rows = _rows_for(PRESET_SPRING, _revenue_facts(), [])
    before_may = [r for r in rows if r["as_of_on"] < date(2020, 5, 5)]
    assert before_may and all(r["revenue_yoy"] == pytest.approx(0.20) for r in before_may)


# ─────────────────────────── 시세 as-of ───────────────────────────


def _valuation_facts():
    return [
        _fact("us-gaap:NetIncomeLoss", "2019FY", 50.0, "2020-02-20"),
        _fact("us-gaap:StockholdersEquity", "2019Q4", 400.0, "2020-02-20"),
        _fact("dei:EntityCommonStockSharesOutstanding", "2019Q4", 10.0, "2020-02-20"),
        _fact("us-gaap:Liabilities", "2019Q4", 200.0, "2020-02-20"),
    ]


def test_per_uses_last_close_on_or_before_week_end_not_a_later_one():
    closes = [
        (date(2020, 3, 13), 100.0),  # 금요일 — 3/15 주차의 마지막 거래일
        (date(2020, 3, 16), 999.0),  # 다음 주 월요일 — 보이면 안 된다
    ]
    row = _row(_rows_for(PRESET_SPRING, _valuation_facts(), closes), 1)
    assert row["per"] == pytest.approx(100.0 * 10 / 50)
    assert row["pbr"] == pytest.approx(100.0 * 10 / 400)


def test_last_close_picks_the_latest_not_the_last_listed():
    closes = [(date(2020, 3, 12), 90.0), (date(2020, 3, 10), 80.0)]
    assert wm.last_close_on_or_before(closes, date(2020, 3, 15)) == 90.0
    assert wm.last_close_on_or_before(closes, date(2020, 3, 9)) is None


def test_no_close_before_week_end_leaves_only_per_pbr_none():
    closes = [(date(2020, 3, 16), 100.0)]  # 주차 끝 뒤에만 종가가 있다
    row = _row(_rows_for(PRESET_SPRING, _valuation_facts(), closes), 1)
    assert row["per"] is None and row["pbr"] is None
    assert row["debt_ratio"] == pytest.approx(0.5)  # 시세가 없어도 다른 지표는 산다


# ─────────────────────────── 결손은 None ───────────────────────────


def test_company_without_facts_yields_a_row_of_all_none_never_zero():
    # 행을 남기는 이유: 화면이 "계산했는데 자료가 없다"와 "아직 계산하지 않았다"를
    # 구별해야 하고, Java가 (프리셋, 주차)로 읽기 때문이다. 값은 전부 None이고 0은 없다.
    rows = _rows_for(PRESET, [], [(date(2020, 2, 7), 100.0)])
    assert len(rows) == PRESET["weeks"]
    for row in rows:
        assert set(SNAPSHOT_COLUMNS) <= set(row)
        assert all(row[col] is None for col in SNAPSHOT_COLUMNS)
        assert not any(row[col] == 0 for col in SNAPSHOT_COLUMNS)


def test_row_keys_match_the_table_columns():
    row = _rows_for(PRESET, [], [])[0]
    assert set(row) == {"preset_id", "week_no", "company_id", "as_of_on", *SNAPSHOT_COLUMNS}
    assert row["preset_id"] == PRESET["id"]


def test_market_picks_the_tag_source():
    """KR 종목은 dart 태그로, US 종목은 edgar 태그로 해석한다 — 섞이면 둘 다 결손이 된다."""
    kr_facts = [
        _fact("매출액", "2019Q4", 120.0, "2020-02-20"),
        _fact("매출액", "2018Q4", 100.0, "2019-02-20"),
    ]
    # 3주차(as-of 2020-02-23)라야 2월 20일 공시가 보인다 — 1주차면 공시일 기준으로 아직 없다.
    rows = wm.build_week_rows(PRESET, [(7, "KR", "005930")], {7: kr_facts}, {}, TAGS)
    assert _row(rows, 3, company_id=7)["revenue_yoy"] == pytest.approx(0.20)
    us_rows = wm.build_week_rows(PRESET, [(8, "US", "X")], {8: kr_facts}, {}, TAGS)
    assert _row(us_rows, 3, company_id=8)["revenue_yoy"] is None


def test_unknown_market_is_an_error_not_a_silent_null():
    with pytest.raises(ValueError):
        wm.build_week_rows(PRESET, [(9, "JP", "7203")], {}, {}, TAGS)


def test_summary_counts_filled_and_empty_per_week():
    rows = wm.build_week_rows(
        PRESET_SPRING,
        [(1, "US", "A"), (2, "US", "B")],
        {1: _revenue_facts()},
        {},
        TAGS,
    )
    summary = wm.summarize(rows)
    assert summary[0] == (1, date(2020, 3, 15), 1, 1)
    assert len(summary) == PRESET_SPRING["weeks"]


# ─────────────────────────── SQL 모양 ───────────────────────────


def test_upsert_targets_the_primary_key_and_updates_every_metric():
    sql = " ".join(wm.UPSERT_WEEK_METRIC.split())
    assert "ON CONFLICT (preset_id, week_no, company_id) DO UPDATE SET" in sql
    for col in (*SNAPSHOT_COLUMNS, "as_of_on"):
        assert f"{col} = EXCLUDED.{col}" in sql


def test_facts_query_filters_by_disclosed_on():
    sql = " ".join(wm.SELECT_FACTS.split())
    assert "disclosed_on <= %(end_on)s" in sql
    assert "fiscal_period <=" not in sql  # 회계기간으로 거르면 SC-013이 깨진다


# ─────────────────────────── 사전 스모크 ───────────────────────────


def test_shipped_tags_csv_loads():
    tags = load_financial_tags(DICT_DIR / "financial_tags.csv")
    assert {m for m, s in tags if s == "edgar"} == FACT_METRICS
