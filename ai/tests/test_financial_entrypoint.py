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


# ─────────── DART 보고서 기본값 (T079) ───────────


@pytest.mark.parametrize(
    ("today", "expected"),
    [
        (date(2026, 9, 9), (2025, "11011")),   # 오늘 — 2025 사업보고서가 최신 확정본
        (date(2026, 4, 1), (2025, "11011")),   # 사업보고서 제출기한(3/31) 다음날
        (date(2026, 3, 31), (2024, "11011")),  # 기한 당일 — 아직 다 안 들어왔다고 본다
        (date(2026, 1, 2), (2024, "11011")),
        (date(2026, 12, 31), (2025, "11011")),
    ],
)
def test_default_dart_period_is_the_last_settled_annual_report(today, expected):
    assert financial.default_dart_period(today) == expected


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
    assert spy["dart"] == [[(2, "00126380")]]  # market='KR' → DART, 8자리로 변환된 뒤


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
