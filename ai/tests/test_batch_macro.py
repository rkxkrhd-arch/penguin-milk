"""T063 — macro 실모드(ECOS + 수출입은행 소급) 단위 검증. 네트워크 없음.

통계코드는 2026-09-03 실호출로 확정했다(아래 `test_ecos_series_codes_are_verified`가
그때 확인한 사실을 고정한다). 나머지는 파싱·변환·change_pct 규약을 보증한다.
"""

from datetime import date

import pytest

from collector import batch_daily

D = date


def test_ecos_series_codes_are_verified():
    """2026-09-03 실호출로 확인한 사실을 고정한다.

    - `rate`는 **기준금리가 아니라 국고채(3년)**다. 기준금리는 400일 중 2일만 움직여
      ADR-0002의 2σ 식이 이진값이 된다(임계 통과 0.5% vs 국고채 17.4%).
    - `oil`·`gold`는 ECOS에 **일별 계열이 없다** — 국제상품가격은 월별이 최소 단위다.
      주기를 D로 두면 `INFO-200 해당 데이터 없음`이 온다.
    """
    assert batch_daily.ECOS_SERIES["rate"] == ("817Y002", "D", "010200000")
    assert batch_daily.ECOS_SERIES["oil"] == ("902Y003", "M", "010102")
    assert batch_daily.ECOS_SERIES["gold"] == ("902Y003", "M", "040101")
    # 조회 구간 문자열도 주기 자릿수를 따라야 한다 — 아니면 0건이 온다
    assert batch_daily.CYCLE_TIME_FORMAT["D"] == "%Y%m%d"
    assert batch_daily.CYCLE_TIME_FORMAT["M"] == "%Y%m"


def test_parse_ecos_time_handles_every_cycle():
    """주기마다 TIME 자릿수가 다르다. 일별만 파싱하던 동안 월별 유가·금값이
    **에러 없이 0건**이었다 — 조용한 유실이라 아무도 못 찾는다."""
    assert batch_daily.parse_ecos_time("20260902") == D(2026, 9, 2)
    assert batch_daily.parse_ecos_time("202609") == D(2026, 9, 1)   # 월 → 그 달 1일
    assert batch_daily.parse_ecos_time("2026Q3") == D(2026, 7, 1)   # 분기 → 첫 달 1일
    assert batch_daily.parse_ecos_time("2026") == D(2026, 1, 1)
    assert batch_daily.parse_ecos_time("2026-09") is None
    assert batch_daily.parse_ecos_time("20261301") is None          # 13월
    assert batch_daily.parse_ecos_time("") is None


def test_monthly_rows_parse():
    """902Y003 월별 응답 형태 — 이게 통과해야 oil·gold가 macro_daily에 들어간다."""
    payload = {"StatisticSearch": {"row": [
        {"TIME": "202606", "DATA_VALUE": "79.54"},
        {"TIME": "202607", "DATA_VALUE": "77.13"},
    ]}}
    assert batch_daily.parse_ecos_rows(payload) == [
        (D(2026, 6, 1), 79.54), (D(2026, 7, 1), 77.13),
    ]


def test_parse_ecos_rows():
    payload = {
        "StatisticSearch": {
            "list_total_count": 3,
            "row": [
                {"TIME": "20260810", "DATA_VALUE": "2.5"},
                {"TIME": "20260811", "DATA_VALUE": "2.75"},
                {"TIME": "20260812", "DATA_VALUE": ""},       # 결측값 — 스킵
                {"TIME": "", "DATA_VALUE": "3.0"},            # TIME 결측 — 스킵
                {"TIME": "2026-08", "DATA_VALUE": "3.0"},     # 비일별 포맷 — 스킵
            ],
        }
    }
    assert batch_daily.parse_ecos_rows(payload) == [
        (D(2026, 8, 10), 2.5),
        (D(2026, 8, 11), 2.75),
    ]


def test_parse_ecos_error_response():
    payload = {"RESULT": {"CODE": "INFO-100", "MESSAGE": "인증키가 유효하지 않습니다."}}
    with pytest.raises(RuntimeError, match="INFO-100"):
        batch_daily.parse_ecos_rows(payload)


def test_parse_ecos_empty_payload():
    assert batch_daily.parse_ecos_rows({}) == []


def test_change_pct_first_null_and_gap_skip():
    # 8/12 결측(공휴일) — 8/13은 8/11 대비. 첫 관측일은 NULL.
    rows = batch_daily.with_change_pct(
        {"rate": [(D(2026, 8, 11), 2.5), (D(2026, 8, 10), 2.5), (D(2026, 8, 13), 2.75)]}
    )
    assert [r["obs_date"] for r in rows] == [D(2026, 8, 10), D(2026, 8, 11), D(2026, 8, 13)]  # 정렬
    assert rows[0]["change_pct"] is None
    assert rows[1]["change_pct"] == 0.0
    assert rows[2]["change_pct"] == 10.0  # (2.75-2.5)/2.5


def test_fx_series_skips_non_business_days(monkeypatch):
    # 2026-08-14(금)~08-17(월): 주말은 호출 생략, 공휴일(금)은 None → 행 없음
    calls = []

    def fake_fetch(auth_key, search_date):
        calls.append(search_date)
        return None if search_date == "20260814" else "1390.5"

    monkeypatch.setattr(batch_daily, "fetch_rate", fake_fetch)
    monkeypatch.setattr(batch_daily.time_mod, "sleep", lambda s: None)
    points = batch_daily.fetch_fx_series("key", D(2026, 8, 14), D(2026, 8, 17))
    assert calls == ["20260814", "20260817"]  # 15·16(토·일)은 호출 자체가 없다
    assert points == [(D(2026, 8, 17), 1390.5)]


def test_real_mode_requires_ecos_key(monkeypatch):
    monkeypatch.delenv("ECOS_API_KEY", raising=False)
    with pytest.raises(SystemExit, match="ECOS_API_KEY"):
        batch_daily.real_macro_rows(D(2026, 8, 17), 5)


def test_empty_series_raises_instead_of_silently_returning_nothing(monkeypatch):
    """ECOS는 코드가 틀려도 200 + `INFO-200`을 준다. 조용히 빈 목록을 돌려주면
    그 변수만 없는 채로 배치가 성공하고, 간접 매핑이 왜 안 걸리는지 아무도 못 찾는다."""
    class FakeResponse:
        def read(self):
            return (
                b'{"RESULT":{"CODE":"INFO-200",'
                b'"MESSAGE":"no data"}}'
            )

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    monkeypatch.setattr(batch_daily.urllib.request, "urlopen", lambda *a, **k: FakeResponse())
    with pytest.raises(RuntimeError, match="INFO-200"):
        batch_daily.fetch_ecos_series("key", "oil", D(2026, 1, 1), D(2026, 9, 1))


def test_empty_row_list_also_raises(monkeypatch):
    class FakeResponse:
        def read(self):
            return b'{"StatisticSearch":{"row":[]}}'

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    monkeypatch.setattr(batch_daily.urllib.request, "urlopen", lambda *a, **k: FakeResponse())
    with pytest.raises(RuntimeError, match="0건"):
        batch_daily.fetch_ecos_series("key", "gold", D(2026, 1, 1), D(2026, 9, 1))
