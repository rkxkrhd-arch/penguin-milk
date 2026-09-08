"""T042~T044 — 재무 지표 7종 정규화 (FR-021, SC-010).

핵심 보증: ① 결손 지표는 None — 어떤 경로로도 0이 나오지 않는다,
② 태그는 (metric,source) 안에서 priority 첫 매칭만, ③ 회계기간/공시일 구분(as-of는 공시일),
④ PER·PBR은 시세 없으면 그 지표만 None.
"""

import json
import sys
from datetime import date
from pathlib import Path

import pytest

from collector.financial import (
    FACT_METRICS,
    SNAPSHOT_COLUMNS,
    compute_snapshot,
    extract_dart_facts,
    extract_edgar_facts,
    facts_from_mock,
    load_financial_tags,
    resolve_facts,
    year_ago_period,
)
from common.dictionaries import DictionaryError

sys.path.insert(0, str(Path(__file__).parents[2] / "seed" / "pipeline"))
from generate_mock import generate  # noqa: E402

DICT_DIR = Path(__file__).parents[1] / "dictionaries"


def _fact(metric, period, value, disclosed):
    return {
        "metric": metric,
        "fiscal_period": period,
        "value": value,
        "disclosed_on": date.fromisoformat(disclosed),
    }


# ─────────────────────────── 태그 사전 (T042) ───────────────────────────


def test_shipped_tags_csv_loads_and_covers_all_metrics():
    tags = load_financial_tags(DICT_DIR / "financial_tags.csv")
    for source in ("edgar", "dart"):
        covered = {m for m, s in tags if s == source}
        assert covered == FACT_METRICS, f"{source}: 원천 팩트 7종 누락 — {FACT_METRICS - covered}"
    # priority 오름차순 보장
    assert tags[("net_income", "edgar")][0] == "us-gaap:NetIncomeLoss"


def _write_csv(tmp_path, body):
    p = tmp_path / "financial_tags.csv"
    p.write_text("metric,source,priority,tag\n" + body, encoding="utf-8")
    return p


def test_tags_priority_order_not_file_order(tmp_path):
    p = _write_csv(tmp_path, "revenue,edgar,2,tagB\nrevenue,edgar,1,tagA\n")
    assert load_financial_tags(p)[("revenue", "edgar")] == ["tagA", "tagB"]


@pytest.mark.parametrize(
    "body",
    [
        "매출,edgar,1,us-gaap:Revenues\n",                  # 미지의 metric
        "revenue,sec,1,us-gaap:Revenues\n",                 # 미지의 source
        "revenue,edgar,x,us-gaap:Revenues\n",               # priority 비정수
        "revenue,edgar,1,tagA\nrevenue,edgar,1,tagB\n",     # priority 중복 — 첫 매칭 모호
        "revenue,edgar,1,tagA\nrevenue,edgar,2,tagA\n",     # tag 중복
        "revenue,edgar,1,\n",                               # 빈 칸
    ],
)
def test_tags_rejects_invalid(tmp_path, body):
    with pytest.raises(DictionaryError):
        load_financial_tags(_write_csv(tmp_path, body))


def test_tags_rejects_wrong_header(tmp_path):
    p = tmp_path / "financial_tags.csv"
    p.write_text("metric,src,prio,tag\n", encoding="utf-8")
    with pytest.raises(DictionaryError):
        load_financial_tags(p)


# ─────────────────────────── 첫 매칭 (R9) ───────────────────────────

TAGS = {
    ("revenue", "edgar"): ["us-gaap:Revenues", "us-gaap:RevenueFromContractWithCustomer"],
    ("ocf", "edgar"): ["us-gaap:NetCashProvidedByUsedInOperatingActivities"],
}


def test_resolve_first_match_wins_and_does_not_mix():
    raw = [
        _fact("us-gaap:Revenues", "2026Q2", 100, "2026-08-01"),
        _fact("us-gaap:RevenueFromContractWithCustomer", "2025Q2", 999, "2025-08-01"),
    ]
    resolved = resolve_facts(raw, TAGS, "edgar")
    # 1순위 태그가 있으면 2순위 행은 섞지 않는다 — 전년 동기가 다른 태그면 YoY는 None이어야
    assert [f["value"] for f in resolved["revenue"]] == [100]


def test_resolve_falls_through_to_second_priority():
    raw = [_fact("us-gaap:RevenueFromContractWithCustomer", "2026Q2", 42, "2026-08-01")]
    assert resolve_facts(raw, TAGS, "edgar")["revenue"][0]["value"] == 42


def test_resolve_no_match_omits_metric():
    assert "revenue" not in resolve_facts([], TAGS, "edgar")


def test_resolve_prefers_first_tag_with_quarterly_rows():
    # T069 — JPM: 1순위 Revenues는 10-K(FY)에만 있고 분기는 2순위 태그에 있다.
    # 분기 행이 있는 최상위 태그를 고르되, 태그를 섞지는 않는다(R9).
    raw = [
        _fact("us-gaap:Revenues", "2025FY", 1000, "2026-02-01"),
        _fact("us-gaap:RevenueFromContractWithCustomer", "2026Q2", 260, "2026-08-01"),
        _fact("us-gaap:RevenueFromContractWithCustomer", "2025Q2", 250, "2025-08-01"),
    ]
    resolved = resolve_facts(raw, TAGS, "edgar")
    assert sorted(f["value"] for f in resolved["revenue"]) == [250, 260]


def test_resolve_annual_only_everywhere_keeps_priority():
    # 어느 태그에도 분기가 없으면 원래 규칙(priority 첫 매칭)으로 돌아간다.
    raw = [
        _fact("us-gaap:Revenues", "2025FY", 1000, "2026-02-01"),
        _fact("us-gaap:RevenueFromContractWithCustomer", "2025FY", 999, "2026-02-01"),
    ]
    assert [f["value"] for f in resolve_facts(raw, TAGS, "edgar")["revenue"]] == [1000]


# ─────────────────────────── 스냅샷 계산 (T044, SC-010) ───────────────────────────


def _full_resolved():
    return {
        "revenue": [
            _fact("revenue", "2026Q2", 120.0, "2026-08-01"),
            _fact("revenue", "2025Q2", 100.0, "2025-08-01"),
        ],
        "operating_income": [
            _fact("operating_income", "2026Q2", 30.0, "2026-08-01"),
            _fact("operating_income", "2025Q2", 20.0, "2025-08-01"),
        ],
        "net_income": [
            _fact("net_income", "2025FY", 50.0, "2026-02-01"),
            _fact("net_income", "2026Q2", 15.0, "2026-08-01"),
        ],
        "total_liabilities": [_fact("total_liabilities", "2026Q2", 200.0, "2026-08-01")],
        "total_equity": [_fact("total_equity", "2026Q2", 400.0, "2026-08-01")],
        "ocf": [_fact("ocf", "2026Q2", 25.0, "2026-08-01")],
        "shares_outstanding": [_fact("shares_outstanding", "2026Q2", 10.0, "2026-08-01")],
    }


def test_snapshot_happy_path():
    snap = compute_snapshot(_full_resolved(), price=100.0)
    assert snap["revenue_yoy"] == pytest.approx(0.20)
    assert snap["op_yoy"] == pytest.approx(0.50)
    assert snap["op_margin"] == pytest.approx(0.25)
    assert snap["debt_ratio"] == pytest.approx(0.50)
    assert snap["ocf_sign"] == 1
    assert snap["per"] == pytest.approx(100.0 * 10 / 50)   # 분모 = 최신 FY 순이익 (분기 아님)
    assert snap["pbr"] == pytest.approx(100.0 * 10 / 400)


def test_missing_everything_is_all_none_never_zero():
    snap = compute_snapshot({}, price=None)
    assert set(snap) == set(SNAPSHOT_COLUMNS)
    assert all(v is None for v in snap.values())
    assert not any(v == 0 for v in snap.values())  # SC-010: 0 채움이 일어나지 않는다


def test_partial_missing_stays_none_never_zero():
    # 매출만 있음(전년 동기 없음) — 7종 전부 None이어야 하고 0은 어디에도 없다
    snap = compute_snapshot({"revenue": [_fact("revenue", "2026Q2", 5.0, "2026-08-01")]}, 100.0)
    assert all(v is None for v in snap.values())
    assert not any(v == 0 for v in snap.values())


def test_per_pbr_none_without_price_others_intact():
    snap = compute_snapshot(_full_resolved(), price=None)  # 시세 결손 (rule: 그 지표만 NULL)
    assert snap["per"] is None and snap["pbr"] is None
    assert snap["revenue_yoy"] is not None and snap["debt_ratio"] is not None
    assert snap["ocf_sign"] == 1


def test_zero_shares_or_price_guard():
    r = _full_resolved()
    r["shares_outstanding"] = [_fact("shares_outstanding", "2026Q2", 0.0, "2026-08-01")]
    snap = compute_snapshot(r, price=100.0)
    assert snap["per"] is None and snap["pbr"] is None  # 시총 0 → PER 0.0 채움 방지
    assert compute_snapshot(_full_resolved(), price=0.0)["per"] is None


def test_zero_denominators_yield_none():
    r = _full_resolved()
    r["revenue"][1]["value"] = 0.0            # 전년 매출 0 → YoY None
    r["total_equity"][0]["value"] = 0.0       # 자본 0 → 부채비율·PBR None
    snap = compute_snapshot(r, price=100.0)
    assert snap["revenue_yoy"] is None
    assert snap["debt_ratio"] is None and snap["pbr"] is None


def test_ocf_sign_values():
    def snap_with(v):
        return compute_snapshot({"ocf": [_fact("ocf", "2026Q2", v, "2026-08-01")]})["ocf_sign"]

    assert snap_with(1.5) == 1
    assert snap_with(-1.5) == -1
    assert snap_with(0.0) is None  # 0은 부호가 없다 — CHECK (-1,1)과 0 금지 둘 다 지킴


def test_negative_yoy_and_per_are_kept():
    r = _full_resolved()
    r["net_income"][0]["value"] = -50.0  # 적자 → PER 음수 (뷰가 per>0 필터, 여기선 보존)
    r["revenue"][0]["value"] = 80.0      # 역성장
    snap = compute_snapshot(r, price=100.0)
    assert snap["per"] == pytest.approx(-20.0)
    assert snap["revenue_yoy"] == pytest.approx(-0.20)


# ─────────── 회계기간 vs 공시일 (007 엣지 — as-of는 공시일) ───────────


def test_year_ago_period():
    assert year_ago_period("2026Q2") == "2025Q2"
    assert year_ago_period("2025FY") == "2024FY"


def test_latest_is_by_fiscal_period_not_disclosure_order():
    # Q1 정정 공시(9/1)가 Q2 본공시(8/1)보다 늦게 나와도 최신 기간은 Q2다
    r = {
        "ocf": [
            _fact("ocf", "2026Q2", 10.0, "2026-08-01"),
            _fact("ocf", "2026Q1", -99.0, "2026-09-01"),
        ]
    }
    assert compute_snapshot(r)["ocf_sign"] == 1


def test_restatement_same_period_latest_disclosure_wins():
    r = {
        "ocf": [
            _fact("ocf", "2026Q2", -5.0, "2026-08-01"),
            _fact("ocf", "2026Q2", 7.0, "2026-08-20"),  # 재공시 — 최신 공시일이 이긴다
        ]
    }
    assert compute_snapshot(r)["ocf_sign"] == 1


def test_as_of_filters_by_disclosed_on_not_fiscal_period():
    r = {
        "ocf": [
            _fact("ocf", "2026Q1", 3.0, "2026-05-01"),
            _fact("ocf", "2026Q2", -8.0, "2026-08-01"),
        ]
    }
    # as-of 6/30: Q2 팩트는 회계기간상 존재하지만 아직 공시 전 — 제외돼야 한다
    assert compute_snapshot(r, as_of=date(2026, 6, 30))["ocf_sign"] == 1
    assert compute_snapshot(r, as_of=date(2026, 8, 1))["ocf_sign"] == -1


# ─────────────────────────── EDGAR 추출 (T043) ───────────────────────────


def _cf_entry(start, end, val, filed, fy=2026, fp="Q2"):
    e = {"end": end, "val": val, "fy": fy, "fp": fp, "form": "10-Q", "filed": filed}
    if start:
        e["start"] = start
    return e


def test_extract_edgar_quarter_fy_and_ytd_filter():
    companyfacts = {
        "facts": {
            "us-gaap": {
                "Revenues": {
                    "units": {
                        "USD": [
                            _cf_entry("2026-04-01", "2026-06-30", 120, "2026-08-01"),  # 분기
                            _cf_entry("2026-01-01", "2026-06-30", 220, "2026-08-01"),  # 6M YTD 버림
                            _cf_entry("2025-01-01", "2025-12-31", 400, "2026-02-15"),  # 연간
                        ]
                    }
                }
            },
            "dei": {
                "EntityCommonStockSharesOutstanding": {
                    "units": {"shares": [{"end": "2026-06-30", "val": 10, "filed": "2026-08-01"}]}
                }
            },
        }
    }
    rows = extract_edgar_facts(
        companyfacts, {"us-gaap:Revenues", "dei:EntityCommonStockSharesOutstanding"}
    )
    by = {(r["metric"], r["fiscal_period"]): r for r in rows}
    assert by[("us-gaap:Revenues", "2026Q2")]["value"] == 120
    assert by[("us-gaap:Revenues", "2025FY")]["value"] == 400
    assert by[("us-gaap:Revenues", "2025FY")]["disclosed_on"] == date(2026, 2, 15)  # filed=공시일
    assert by[("dei:EntityCommonStockSharesOutstanding", "2026Q2")]["value"] == 10
    assert len(rows) == 3  # YTD 6개월 행은 들어오지 않는다


def test_extract_edgar_min_end_and_missing_tag():
    companyfacts = {
        "facts": {
            "us-gaap": {
                "Revenues": {
                    "units": {"USD": [_cf_entry("2020-01-01", "2020-03-31", 1, "2020-05-01")]}
                }
            }
        }
    }
    assert extract_edgar_facts(companyfacts, {"us-gaap:Revenues"}, min_end=date(2024, 1, 1)) == []
    assert extract_edgar_facts(companyfacts, {"us-gaap:OperatingIncomeLoss"}) == []


# ─────────────────────────── DART 추출 초안 (T043) ───────────────────────────


def test_extract_dart_facts_draft():
    payload = {
        "status": "000",
        "list": [
            {"account_nm": "매출액", "thstrm_amount": "1,000", "rcept_no": "20260814000123"},
            {"account_nm": "자본총계", "thstrm_amount": "-", "rcept_no": "20260814000123"},  # 결손
            {"account_nm": "기타", "thstrm_amount": "7", "rcept_no": "20260814000123"},  # 후보 아님
        ],
    }
    rows = extract_dart_facts(payload, {"매출액", "자본총계"}, 2026, "11012")
    assert rows == [
        {
            "metric": "매출액",
            "fiscal_period": "2026Q2",
            "value": 1000.0,
            "disclosed_on": date(2026, 8, 14),
        }
    ]
    assert extract_dart_facts({"status": "013"}, {"매출액"}, 2026, "11012") == []


# ─────────── seed/pipeline 목 공시 → 스냅샷 (완료 기준, DB 없이) ───────────


def test_mock_financials_jsonl_never_fills_zero(tmp_path):
    out = generate(tmp_path / "m", days=2, end="2026-08-28")
    lines = (out / "financials.jsonl").read_text(encoding="utf-8").splitlines()
    assert lines
    for line in lines:
        row = json.loads(line)
        resolved = facts_from_mock(row)
        assert "net_income" not in resolved  # 목의 null 팩트는 행이 되지 않는다
        snap = compute_snapshot(resolved, price=100.0)
        # 단일 분기 공시 — YoY·마진 등 전부 결손이어야 하고, 0으로 채워진 지표가 없다
        assert not any(v == 0 for v in snap.values())
        assert snap["revenue_yoy"] is None and snap["per"] is None


def test_mock_two_periods_fill_metrics():
    row = {
        "market": "US",
        "code": "NVDA",
        "fiscal_period": "2026Q2",
        "disclosed_on": "2026-08-18",
        "facts": {"revenue": 120, "operating_income": 30, "ocf": 5, "net_income": None},
    }
    prev = {
        "market": "US",
        "code": "NVDA",
        "fiscal_period": "2025Q2",
        "disclosed_on": "2025-08-18",
        "facts": {"revenue": 100, "operating_income": 20},
    }
    resolved = facts_from_mock(row)
    for m, facts in facts_from_mock(prev).items():
        resolved.setdefault(m, []).extend(facts)
    snap = compute_snapshot(resolved, price=None)
    assert snap["revenue_yoy"] == pytest.approx(0.20)
    assert snap["op_yoy"] == pytest.approx(0.50)
    assert snap["op_margin"] == pytest.approx(0.25)
    assert snap["ocf_sign"] == 1
    assert snap["per"] is None and snap["pbr"] is None  # 시세 없음 → 그 지표만 None
