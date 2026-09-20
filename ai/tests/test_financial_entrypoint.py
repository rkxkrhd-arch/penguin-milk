"""T079·T080 — 재무 수집기 진입점과 DART 기업코드 변환.

이 파일이 지키는 것은 "재무 수집이 실행 주체를 갖는다"는 사실이다. 2026-09-09 pm에서
`financial_snapshot` 48행이 전부 NULL이었고, 원인은 계산이 아니라 `financial.py`에
`__main__`이 없어 **아무도 수집을 부르지 않았다**는 것이었다(`financial_fact`에는 목 96행뿐).
그래서 여기의 테스트는 값 계산이 아니라 **디스패치와 코드 변환**을 본다.

네트워크는 쓰지 않는다 — corpCode zip은 실응답과 같은 모양으로 메모리에서 만든다.
"""

import io
import zipfile
from datetime import date

import pytest

from collector import financial

# 실 corpCode.xml에서 잘라낸 모양 그대로 — 비상장은 stock_code가 공백이다.
CORP_XML = """<?xml version="1.0" encoding="UTF-8"?>
<result>
 <list>
  <corp_code>00126380</corp_code>
  <corp_name>삼성전자</corp_name>
  <stock_code>005930</stock_code>
  <modify_date>20260401</modify_date>
 </list>
 <list>
  <corp_code>00164779</corp_code>
  <corp_name>SK하이닉스</corp_name>
  <stock_code>000660</stock_code>
  <modify_date>20260320</modify_date>
 </list>
 <list>
  <corp_code>00434003</corp_code>
  <corp_name>다코</corp_name>
  <stock_code> </stock_code>
  <modify_date>20170630</modify_date>
 </list>
</result>
"""


def _zip(xml: str) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("CORPCODE.xml", xml.encode("utf-8"))
    return buf.getvalue()


# ─────────── corpCode.xml 변환 (T080) ───────────


def test_corp_code_map_maps_six_digit_stock_code_to_eight_digit_corp_code():
    m = financial.parse_corp_code_zip(_zip(CORP_XML))
    assert m["005930"] == "00126380"  # 삼성전자 — T043 실검증에 쓴 고유번호
    assert m["000660"] == "00164779"


def test_corp_code_map_drops_unlisted_entries():
    # 비상장 8만여 건이 stock_code 공백으로 같이 내려온다 — 종목코드 키가 될 수 없다.
    m = financial.parse_corp_code_zip(_zip(CORP_XML))
    assert " " not in m
    assert "" not in m
    assert len(m) == 2


def test_corp_code_map_latest_modify_date_wins_on_reused_stock_code():
    # 종목코드는 상장폐지 후 재사용될 수 있다 — 최신 변경일 쪽을 쓴다.
    dup = CORP_XML.replace(
        "</result>",
        " <list><corp_code>99999999</corp_code><corp_name>옛회사</corp_name>"
        "<stock_code>005930</stock_code><modify_date>20100101</modify_date></list>\n</result>",
    )
    assert financial.parse_corp_code_zip(_zip(dup))["005930"] == "00126380"


def test_dart_companies_skips_codes_absent_from_corp_code_map():
    # 사전에 없는 종목을 8자리 자리에 6자리로 넣으면 DART가 조용히 빈 응답을 준다 —
    # 그 조용한 실패를 만들지 않고 여기서 걸러 낸다.
    kr = [(1, "005930"), (2, "999999")]
    resolved = financial.dart_companies(kr, {"005930": "00126380"})
    assert resolved == [(1, "00126380")]


# ─────────── DART 보고서 기본 기간 집합 (T079) ───────────


@pytest.mark.parametrize(
    ("today", "expected"),
    [
        # 오늘 — 2025 사업보고서 + 2026 반기(8/14 지남), 각각 전년 짝과 함께
        (date(2026, 9, 9), [(2024, "11011"), (2025, "11011"), (2025, "11012"), (2026, "11012")]),
        # 1Q 기한(5/15) 다음날 — 그 해 첫 분기가 확정된다
        (date(2026, 5, 16), [(2024, "11011"), (2025, "11011"), (2025, "11013"), (2026, "11013")]),
        # 3Q 기한(11/14) 다음날
        (date(2026, 11, 15), [(2024, "11011"), (2025, "11011"), (2025, "11014"), (2026, "11014")]),
        # 1Q 기한 전 — 그 해 분기가 아직 없으니 직전 해 3Q가 최신이다
        (date(2026, 4, 1), [(2024, "11011"), (2025, "11011"), (2024, "11014"), (2025, "11014")]),
        # 사업보고서 기한 당일 — 아직 다 안 들어왔다고 보고 그 앞을 쓴다
        (date(2026, 3, 31), [(2023, "11011"), (2024, "11011"), (2024, "11014"), (2025, "11014")]),
    ],
)
def test_default_dart_periods(today, expected):
    assert financial.default_dart_periods(today) == expected


@pytest.mark.parametrize("today", [date(2026, m, 9) for m in range(1, 13)])
def test_every_period_has_its_year_ago_partner(today):
    """`_yoy`는 최신 팩트의 전년 동기를 찾는다 — 짝이 없으면 YoY 지표 둘이 None이 된다.

    갓 만든 표에 한 기간만 넣으면 `revenue_yoy`·`op_yoy`가 조용히 비는데, 그 증상이
    바로 이 MR이 고치는 "매일 빈 값을 갱신했다"와 구별되지 않는다.
    """
    periods = set(financial.default_dart_periods(today))
    for year, reprt_code in periods:
        assert (year - 1, reprt_code) in periods or (year + 1, reprt_code) in periods


@pytest.mark.parametrize("today", [date(2026, m, 9) for m in range(1, 13)])
def test_annual_is_always_included_because_per_needs_an_fy_row(today):
    # compute_snapshot의 PER 분모는 fiscal_period가 'FY'로 끝나는 순이익만 쓴다 —
    # 분기만 받으면 PER이 영구히 None이다.
    assert "11011" in {code for _, code in financial.default_dart_periods(today)}


@pytest.mark.parametrize("today", [date(2026, m, 9) for m in range(1, 13)])
def test_quarterly_is_always_included_so_metrics_do_not_refresh_yearly(today):
    # resolve_facts는 분기 행이 있는 태그를 우선한다(T069). 연간만 받으면 그 규칙이
    # 발동할 일이 없고 국내 종목 지표가 연 1회만 갱신된다.
    assert {code for _, code in financial.default_dart_periods(today)} - {"11011"}


# ─────────── 진입점 디스패치 (T079) ───────────


@pytest.fixture
def spy(monkeypatch):
    """collect_* 를 호출 기록으로 갈아 끼운다 — 네트워크·PG 없이 디스패치만 본다."""
    calls: dict[str, list] = {"edgar": [], "dart": []}

    def record(name: str):
        def collect(cur, companies, *a, **k) -> int:
            calls[name].append(companies)
            return len(companies)

        return collect

    monkeypatch.setattr(financial, "collect_edgar", record("edgar"))
    monkeypatch.setattr(financial, "collect_dart", record("dart"))
    monkeypatch.setattr(financial, "dart_corp_code_map", lambda key: {"005930": "00126380"})
    monkeypatch.setattr(
        financial,
        "load_companies",
        lambda codes: [(1, "US", "NVDA"), (2, "KR", "005930")],
    )
    monkeypatch.setenv("EDGAR_USER_AGENT", "penguin-milk test@example.com")
    monkeypatch.setenv("DART_API_KEY", "test-key")
    return calls


def _run(monkeypatch, *argv: str) -> int:
    monkeypatch.setattr("sys.argv", ["financial", *argv])
    return financial.main()


def test_market_decides_the_source(monkeypatch, spy):
    assert _run(monkeypatch, "--dry-run") == 0
    assert spy["edgar"] == [[(1, "NVDA")]]  # market='US' → EDGAR, ticker 그대로
    # market='KR' → DART, 8자리로 변환된 뒤. 기본 기간 집합만큼 반복된다.
    assert spy["dart"] == [[(2, "00126380")]] * len(
        financial.default_dart_periods(date.today())
    )


def test_corp_code_map_is_downloaded_once_not_per_period(monkeypatch, spy):
    # corpCode.xml은 수 MB다 — 기간마다 다시 내려받으면 밤마다 수십 MB를 헛 쓴다.
    calls = []
    monkeypatch.setattr(
        financial, "dart_corp_code_map", lambda key: calls.append(key) or {"005930": "00126380"}
    )
    assert _run(monkeypatch, "--source", "dart", "--dry-run") == 0
    assert len(calls) == 1
    assert len(spy["dart"]) > 1  # 기간은 여러 개인데 사전은 한 번


@pytest.mark.parametrize(
    ("source", "expected"),
    [("edgar", ("edgar",)), ("dart", ("dart",)), ("both", ("edgar", "dart"))],
)
def test_source_option_selects_collectors(monkeypatch, spy, source, expected):
    assert _run(monkeypatch, "--source", source, "--dry-run") == 0
    assert tuple(k for k in ("edgar", "dart") if spy[k]) == expected


def test_dry_run_never_opens_a_pg_connection(monkeypatch, spy):
    def explode(*a, **k):
        raise AssertionError("--dry-run이 PG에 붙었다 — insert 안 하기로 한 모드다")

    monkeypatch.setattr(financial.pg, "connect", explode)
    assert _run(monkeypatch, "--dry-run") == 0


def test_dry_run_cursor_swallows_inserts_so_collect_stays_unchanged(monkeypatch):
    # --dry-run은 collect_* 를 분기시키지 않는다(수집 경로가 실행과 달라지면 검증이 아니다).
    # 대신 insert를 먹는 커서를 넣는다 — insert_facts는 그대로 돌고 행 수만 세어진다.
    rows = [
        {"metric": "us-gaap:Revenues", "fiscal_period": "2026Q2", "value": 1, "disclosed_on": None}
    ]
    assert financial.insert_facts(financial._DryRunCursor(), 1, rows) == 1


def test_edgar_without_user_agent_stops_before_the_network(monkeypatch, spy):
    monkeypatch.delenv("EDGAR_USER_AGENT")
    with pytest.raises(SystemExit, match="EDGAR_USER_AGENT"):
        _run(monkeypatch, "--source", "edgar", "--dry-run")


def test_dart_without_api_key_stops_before_the_network(monkeypatch, spy):
    monkeypatch.delenv("DART_API_KEY")
    with pytest.raises(SystemExit, match="DART_API_KEY"):
        _run(monkeypatch, "--source", "dart", "--dry-run")


def test_codes_option_requires_dry_run(monkeypatch, spy):
    # --codes는 company_id를 모른다(0) — 실 insert하면 FK로 죽는다. 미리 끊는다.
    with pytest.raises(SystemExit, match="--codes"):
        _run(monkeypatch, "--codes", "NVDA")


def test_year_and_reprt_code_are_passed_through(monkeypatch, spy):
    captured = {}

    def collect(cur, companies, tags, api_key, year, reprt_code, **k) -> int:
        captured.update(year=year, reprt_code=reprt_code)
        return 0

    monkeypatch.setattr(financial, "collect_dart", collect)
    assert _run(monkeypatch, "--source", "dart", "--year", "2025", "--reprt-code", "11012",
                "--dry-run") == 0
    assert captured == {"year": 2025, "reprt_code": "11012"}


def test_explicit_period_replaces_the_default_set(monkeypatch, spy):
    # 명시하면 기본 집합 네 기간이 아니라 그 한 기간만 받는다.
    assert _run(monkeypatch, "--source", "dart", "--year", "2025", "--reprt-code", "11011",
                "--dry-run") == 0
    assert len(spy["dart"]) == 1


# ─────────── 분기 금액이 단독치인지 누적치인지 (T080 실측) ───────────

# 삼성전자 2026 반기 보고서 실응답의 매출액 행 그대로. thstrm_amount 171.5조는 2분기
# 단독치이고, thstrm_add_amount 305.4조가 1분기(133.9조)와 합쳐지는 누적치다.
HALF_YEAR_REVENUE = {
    "status": "000",
    "list": [
        {
            "account_nm": "매출액",
            "thstrm_amount": "171,499,470,000,000",
            "thstrm_add_amount": "305,372,914,000,000",
            "rcept_no": "20260814000001",
        }
    ],
}


def test_quarterly_amount_is_standalone_not_cumulative():
    """`thstrm_amount`가 누적치라던 주의 문구는 반대였다 (2026-09-09 실측).

    1분기 133,873,444,000,000 + 2분기 171,499,470,000,000 = 305,372,914,000,000이고
    이 값이 반기 응답의 `thstrm_add_amount`와 정확히 같다. 누적을 집으면 YoY가 단독치
    대비로 어긋나므로 어느 칸을 읽는지가 지표를 바꾼다.
    """
    (row,) = financial.extract_dart_facts(HALF_YEAR_REVENUE, {"매출액"}, 2026, "11012")
    assert row["value"] == 171_499_470_000_000
    assert row["value"] + 133_873_444_000_000 == 305_372_914_000_000
    assert row["fiscal_period"] == "2026Q2"
    assert row["disclosed_on"] == date(2026, 8, 14)  # 접수번호 앞 8자리
