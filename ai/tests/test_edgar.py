"""T043 — EDGAR companyfacts 수집 경로 (실호출 검증에서 나온 회귀 방지).

픽스처는 전부 2026-09 실호출(`https://data.sec.gov/api/xbrl/companyfacts/CIK*.json`)
응답에서 잘라낸 실제 행이다 — 값·날짜·accn을 손대지 않았다. 네트워크는 쓰지 않는다.

여기서 지키는 것:
① 52/53주 회계력(애플·엔비디아)에서 회계기간 라벨이 뭉개지지 않는다,
② 공시일(filed)과 회계기간(end)을 섞지 않는다 — 서류의 fy/fp는 쓰지 않는다,
③ 반기·9개월 YTD는 들어오지 않는다,
④ 같은 기간 재공시는 행으로 보존되고 최신 공시일이 이긴다.
"""

from datetime import date
from pathlib import Path

import pytest

from collector.financial import (
    _calendar_quarter,
    collect_edgar,
    compute_snapshot,
    edgar_cik_map,
    extract_edgar_facts,
    load_edgar_cik_extra,
    resolve_facts,
)
from common.dictionaries import DictionaryError

TAGS = {
    ("revenue", "edgar"): [
        "us-gaap:Revenues",
        "us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax",
    ],
    ("operating_income", "edgar"): ["us-gaap:OperatingIncomeLoss"],
    ("total_equity", "edgar"): ["us-gaap:StockholdersEquity"],
}


def _cf(tag: str, unit: str, entries: list[dict]) -> dict:
    ns, _, name = tag.partition(":")
    return {"facts": {ns: {name: {"units": {unit: entries}}}}}


# ─────────── 달력 분기 반올림 (52/53주 회계력) ───────────


@pytest.mark.parametrize(
    ("end", "expected"),
    [
        (date(2023, 7, 1), (2023, 2)),    # 애플 회계 3분기 말 — SEC frame도 CY2023Q2I
        (date(2023, 9, 30), (2023, 3)),   # 애플 회계연도 말
        (date(2022, 12, 31), (2022, 4)),  # 애플 회계 1분기 말
        (date(2026, 1, 25), (2025, 4)),   # 엔비디아 회계연도 말 — SEC frame CY2025
        (date(2026, 7, 26), (2026, 2)),   # 엔비디아 분기 말 — SEC frame CY2026Q2
        (date(2026, 4, 26), (2026, 1)),
        (date(2025, 12, 31), (2025, 4)),  # JPM처럼 달력과 맞는 기업은 그대로
        (date(2026, 3, 31), (2026, 1)),
    ],
)
def test_calendar_quarter_rounds_to_nearest_quarter_end(end, expected):
    assert _calendar_quarter(end) == expected


def test_apple_two_balance_dates_in_one_calendar_quarter_do_not_collide():
    """애플 10-Q(filed 2024-08-02)는 7/1과 9/30 자본을 함께 싣는다.

    달력 월로 자르면 둘 다 '2023Q3' + 같은 공시일 → 한 값이 조용히 사라졌다.
    """
    companyfacts = _cf(
        "us-gaap:StockholdersEquity",
        "USD",
        [
            {
                "end": "2023-07-01",
                "val": 60274000000,
                "accn": "0000320193-24-000081",
                "fy": 2024,
                "fp": "Q3",
                "form": "10-Q",
                "filed": "2024-08-02",
                "frame": "CY2023Q2I",
            },
            {
                "end": "2023-09-30",
                "val": 62146000000,
                "accn": "0000320193-24-000081",
                "fy": 2024,
                "fp": "Q3",
                "form": "10-Q",
                "filed": "2024-08-02",
            },
        ],
    )
    rows = extract_edgar_facts(companyfacts, {"us-gaap:StockholdersEquity"})
    assert {(r["fiscal_period"], r["value"]) for r in rows} == {
        ("2023Q2", 60274000000),
        ("2023Q3", 62146000000),
    }


# ─────────── 1월 결산 기업의 FY 라벨 (엔비디아) ───────────

NVDA_REVENUES = [
    # 회계 2027Q2(달력 2026Q2) 단독 분기 — 90일
    {
        "start": "2026-04-27",
        "end": "2026-07-26",
        "val": 96221000000,
        "fy": 2027,
        "fp": "Q2",
        "form": "10-Q",
        "filed": "2026-08-26",
        "frame": "CY2026Q2",
    },
    # 같은 서류의 6개월 YTD — 181일, 전년 동기 비교 단위가 아니라 버려야 한다
    {
        "start": "2026-01-26",
        "end": "2026-07-26",
        "val": 177837000000,
        "fy": 2027,
        "fp": "Q2",
        "form": "10-Q",
        "filed": "2026-08-26",
    },
    # 전년 동기 분기 — 90일
    {
        "start": "2025-04-28",
        "end": "2025-07-27",
        "val": 46743000000,
        "fy": 2026,
        "fp": "Q2",
        "form": "10-Q",
        "filed": "2025-08-27",
    },
    # 회계 2026년 연간 — 363일, 2026-01-25 마감. end.year로 붙이면 '2026FY'가 된다
    {
        "start": "2025-01-27",
        "end": "2026-01-25",
        "val": 215938000000,
        "fy": 2026,
        "fp": "FY",
        "form": "10-K",
        "filed": "2026-02-25",
        "frame": "CY2025",
    },
]


def test_nvidia_january_fiscal_year_labels_as_previous_calendar_year():
    rows = extract_edgar_facts(_cf("us-gaap:Revenues", "USD", NVDA_REVENUES), {"us-gaap:Revenues"})
    by = {r["fiscal_period"]: r for r in rows}
    assert set(by) == {"2026Q2", "2025Q2", "2025FY"}  # YTD 181일 행은 없다
    assert by["2025FY"]["value"] == 215938000000
    assert by["2026Q2"]["value"] == 96221000000


def test_latest_is_the_august_quarter_not_the_february_annual():
    """'2026FY' 라벨이면 _period_key (2026,5)라 8월 공시 분기를 2월 공시가 이겼다."""
    rows = extract_edgar_facts(_cf("us-gaap:Revenues", "USD", NVDA_REVENUES), {"us-gaap:Revenues"})
    snap = compute_snapshot(resolve_facts(rows, TAGS, "edgar"))
    # 96,221 / 46,743 - 1 — 최신 분기 대 전년 동기 분기
    assert snap["revenue_yoy"] == pytest.approx(96221 / 46743 - 1)


# ─────────── 공시일 vs 회계기간 ───────────


def test_disclosed_on_is_filed_and_filing_fy_fp_is_ignored():
    """같은 분기 데이터가 fy=2026 / fy=2027 두 서류에 실린다 — 서류의 fy를 믿으면 안 된다."""
    entries = [
        {
            "start": "2025-04-28",
            "end": "2025-07-27",
            "val": 46743000000,
            "accn": "0001045810-25-000209",
            "fy": 2026,
            "fp": "Q2",
            "form": "10-Q",
            "filed": "2025-08-27",
        },
        {
            "start": "2025-04-28",
            "end": "2025-07-27",
            "val": 46743000000,
            "accn": "0001045810-26-000075",
            "fy": 2027,
            "fp": "Q2",
            "form": "10-Q",
            "filed": "2026-08-26",
        },
    ]
    rows = extract_edgar_facts(_cf("us-gaap:Revenues", "USD", entries), {"us-gaap:Revenues"})
    # 회계기간은 하나, 공시일은 둘 — insert-only로 이전 공시를 남긴다(2차 as-of 대비)
    assert {r["fiscal_period"] for r in rows} == {"2025Q2"}
    assert {r["disclosed_on"] for r in rows} == {date(2025, 8, 27), date(2026, 8, 26)}


def test_as_of_uses_disclosed_on_not_period_end():
    rows = extract_edgar_facts(_cf("us-gaap:Revenues", "USD", NVDA_REVENUES), {"us-gaap:Revenues"})
    resolved = resolve_facts(rows, TAGS, "edgar")
    # 2026Q2는 기간상 끝났지만(7/26) 공시는 8/26 — as-of 8/1이면 아직 없는 셈
    assert compute_snapshot(resolved, as_of=date(2026, 8, 1))["revenue_yoy"] is None
    assert compute_snapshot(resolved, as_of=date(2026, 8, 26))["revenue_yoy"] is not None


def test_restatement_same_period_latest_disclosure_wins():
    entries = [
        {"end": "2026-06-30", "val": 100, "filed": "2026-08-01", "form": "10-Q"},
        {"end": "2026-06-30", "val": 111, "filed": "2026-08-20", "form": "10-Q/A"},
    ]
    rows = extract_edgar_facts(
        _cf("us-gaap:StockholdersEquity", "USD", entries), {"us-gaap:StockholdersEquity"}
    )
    assert len(rows) == 2  # 수집은 둘 다 보존 — 어느 쪽을 쓸지는 정규화가 정한다
    resolved = resolve_facts(rows, TAGS, "edgar")
    snap = compute_snapshot({"total_liabilities": [dict(rows[0], value=222)], **resolved}, None)
    assert snap["debt_ratio"] == pytest.approx(2.0)  # 222 / 111 — 정정 공시 값


# ─────────── 기간 길이 창 ───────────


@pytest.mark.parametrize(
    ("start", "end", "expected"),
    [
        ("2026-04-27", "2026-07-26", "2026Q2"),   # 13주 = 90일
        ("2022-09-25", "2022-12-31", "2022Q4"),   # 애플 14주 분기 = 97일
        ("2025-01-27", "2026-01-25", "2025FY"),   # 52주 = 363일
        ("2022-09-25", "2023-09-30", "2023FY"),   # 애플 53주 = 370일
        ("2026-01-26", "2026-07-26", None),       # 6개월 YTD = 181일 → 버림
        ("2025-01-27", "2025-10-26", None),       # 9개월 YTD = 272일 → 버림
    ],
)
def test_duration_window_keeps_only_quarter_and_annual(start, end, expected):
    entries = [{"start": start, "end": end, "val": 1, "filed": "2026-08-26", "form": "10-Q"}]
    rows = extract_edgar_facts(_cf("us-gaap:Revenues", "USD", entries), {"us-gaap:Revenues"})
    assert [r["fiscal_period"] for r in rows] == ([expected] if expected else [])


# ─────────── 잡다한 방어 ───────────


def test_missing_tag_and_min_end_and_null_value():
    entries = [
        {"end": "2020-03-31", "val": 1, "filed": "2020-05-01"},
        {"end": "2026-06-30", "val": None, "filed": "2026-08-01"},  # val 없는 행
        {"val": 5, "filed": "2026-08-01"},                          # end 없는 행
    ]
    cf = _cf("us-gaap:Revenues", "USD", entries)
    assert extract_edgar_facts(cf, {"us-gaap:Revenues"}, min_end=date(2024, 1, 1)) == []
    assert extract_edgar_facts(cf, {"us-gaap:OperatingIncomeLoss"}) == []
    assert extract_edgar_facts({"facts": {}}, {"us-gaap:Revenues"}) == []


def test_shares_unit_is_read_not_only_usd():
    cf = _cf(
        "dei:EntityCommonStockSharesOutstanding",
        "shares",
        [{"end": "2026-07-31", "val": 24100000000, "filed": "2026-08-26", "form": "10-Q"}],
    )
    rows = extract_edgar_facts(cf, {"dei:EntityCommonStockSharesOutstanding"})
    assert rows[0]["value"] == 24100000000


def test_empty_user_agent_fails_fast_without_network():
    # SEC는 UA 없는 요청을 403으로 막는다(실측) — 네트워크에 나가기 전에 끊어야 한다
    with pytest.raises(ValueError, match="EDGAR_USER_AGENT"):
        edgar_cik_map("   ")


# ─────────── 은행처럼 지표가 비는 경우 (JPM, SC-010) ───────────


def test_bank_without_operating_income_yields_none_never_zero():
    """JPM은 us-gaap:OperatingIncomeLoss를 쓰지 않는다 — 0이 아니라 None이어야 한다."""
    cf = _cf(
        "us-gaap:Revenues",
        "USD",
        [
            {
                "start": "2025-01-01",
                "end": "2025-12-31",
                "val": 182447000000,
                "form": "10-K",
                "filed": "2026-02-13",
            },
            {
                "start": "2024-01-01",
                "end": "2024-12-31",
                "val": 177556000000,
                "form": "10-K",
                "filed": "2025-02-14",
            },
        ],
    )
    resolved = resolve_facts(extract_edgar_facts(cf, {"us-gaap:Revenues"}), TAGS, "edgar")
    snap = compute_snapshot(resolved, price=100.0)
    assert snap["revenue_yoy"] == pytest.approx(182447 / 177556 - 1)
    assert snap["op_yoy"] is None and snap["op_margin"] is None
    assert not any(v == 0 for v in snap.values())


# ─────────── 수집 창 (009 FR-038 — 과거 프리셋을 채우려면 넓혀야 한다) ───────────


class _RecordingCursor:
    """insert를 받아 적는 가짜 커서 — `_DryRunCursor`와 달리 무엇이 들어갔는지 본다."""

    def __init__(self):
        self.rows: list[dict] = []

    def execute(self, _sql, params=None):
        if params is not None:
            self.rows.append(params)


def _annual(year: int) -> dict:
    """그 해 1월~12월 연간 팩트. 공시는 이듬해 2월."""
    return {
        "start": f"{year}-01-01",
        "end": f"{year}-12-31",
        "val": 100 + year,
        "filed": f"{year + 1}-02-13",
    }


# 작년치는 어느 날 돌려도 3년 창 안이고, 2019년치는 시간이 갈수록 더 밖으로 나간다.
RECENT_YEAR = date.today().year - 1
PRESET_YEAR = 2019  # preset 1(코로나 침체, 2020-02~03)이 보는 회계연도


def _only_nvidia(monkeypatch, entries: list[dict]) -> None:
    monkeypatch.setattr("collector.financial.edgar_cik_map", lambda ua: {"NVDA": 1045810})
    monkeypatch.setattr(
        "collector.financial._get_json",
        lambda url, ua: _cf("us-gaap:Revenues", "USD", entries),
    )


def test_default_window_still_keeps_only_the_last_three_years(monkeypatch):
    """기본값을 넓히면 새벽 체인이 매주 전체 이력을 다시 훑는다 — 3년으로 남아야 한다."""
    _only_nvidia(monkeypatch, [_annual(PRESET_YEAR), _annual(RECENT_YEAR)])
    cur = _RecordingCursor()

    collect_edgar(cur, [(1, "NVDA")], TAGS, "ua", sleep_s=0)

    assert [r["fiscal_period"] for r in cur.rows] == [f"{RECENT_YEAR}FY"]


def test_since_reaches_back_to_the_preset_window(monkeypatch):
    """`--since` 없이는 2020년 프리셋의 주차 재무가 전부 NULL로 남는다(009 FR-038)."""
    _only_nvidia(monkeypatch, [_annual(PRESET_YEAR), _annual(RECENT_YEAR)])
    cur = _RecordingCursor()

    collect_edgar(cur, [(1, "NVDA")], TAGS, "ua", sleep_s=0, since=date(2018, 1, 1))

    assert sorted(r["fiscal_period"] for r in cur.rows) == [
        f"{PRESET_YEAR}FY",
        f"{RECENT_YEAR}FY",
    ]


# ─────────── 법인을 새로 등록한 회사 (S15P21E103-279) ───────────


CIK_EXTRA_CSV = Path(__file__).parents[1] / "dictionaries" / "edgar_cik_extra.csv"


def _by_cik(payloads: dict[int, dict]):
    """URL에서 CIK를 읽어 알맞은 companyfacts를 준다."""

    def fake(url: str, ua: str) -> dict:
        for cik, payload in payloads.items():
            if f"CIK{cik:010d}" in url:
                return payload
        raise AssertionError(f"사전에 없는 CIK를 불렀다 — {url}")

    return fake


def test_extra_cik_is_added_not_replaced(monkeypatch):
    """새 법인에는 최근 분기만, 옛 법인에는 과거가 있다 — 둘 다 받아야 한다.

    XOM이 그랬다. 티커 표가 2115436(us-gaap 94태그, 2025-06부터)을 주는데 과거는
    34088(438태그, Revenues 2009년부터)에 있어 2020년 프리셋에서 혼자 비었다.
    """
    monkeypatch.setattr("collector.financial.edgar_cik_map", lambda ua: {"XOM": 2115436})
    monkeypatch.setattr(
        "collector.financial._get_json",
        _by_cik({
            2115436: _cf("us-gaap:Revenues", "USD", [_annual(RECENT_YEAR)]),
            34088: _cf("us-gaap:Revenues", "USD", [_annual(RECENT_YEAR - 1)]),
        }),
    )
    cur = _RecordingCursor()

    collect_edgar(cur, [(1, "XOM")], TAGS, "ua", sleep_s=0, extra_ciks={"XOM": [34088]})

    assert sorted(r["fiscal_period"] for r in cur.rows) == [
        f"{RECENT_YEAR - 1}FY",
        f"{RECENT_YEAR}FY",
    ]


def test_one_failing_cik_does_not_drop_the_other(monkeypatch):
    """한쪽이 죽었다고 그 종목을 통째로 버리지 않는다 — 온 것은 적재한다."""
    monkeypatch.setattr("collector.financial.edgar_cik_map", lambda ua: {"XOM": 2115436})

    def fake(url: str, ua: str) -> dict:
        if "CIK0002115436" in url:
            raise OSError("500 Server Error")
        return _cf("us-gaap:Revenues", "USD", [_annual(RECENT_YEAR)])

    monkeypatch.setattr("collector.financial._get_json", fake)
    cur = _RecordingCursor()

    collect_edgar(cur, [(1, "XOM")], TAGS, "ua", sleep_s=0, extra_ciks={"XOM": [34088]})

    assert [r["fiscal_period"] for r in cur.rows] == [f"{RECENT_YEAR}FY"]


def test_shipped_cik_dictionary_holds_the_old_exxon_entity():
    assert load_edgar_cik_extra(CIK_EXTRA_CSV) == {"XOM": [34088]}


@pytest.mark.parametrize(
    ("body", "reason"),
    [
        ("code,cik\nXOM,34088\n", "헤더"),
        ("code,cik,note\nXOM,34088,\n", "빈 칸"),
        ("code,cik,note\nXOM,삼만사천,x\n", "정수가 아님"),
        ("code,cik,note\nXOM,0,x\n", "양수가 아님"),
        ("code,cik,note\nXOM,34088,x\nXOM,34088,y\n", "같은 CIK 중복"),
    ],
)
def test_malformed_cik_dictionary_is_rejected(tmp_path, body, reason):
    path = tmp_path / "edgar_cik_extra.csv"
    path.write_text(body, encoding="utf-8")

    with pytest.raises(DictionaryError):
        load_edgar_cik_extra(path)
