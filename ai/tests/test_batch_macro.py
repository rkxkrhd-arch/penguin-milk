"""T063 — macro 실모드(ECOS + 수출입은행 소급) 단위 검증. 네트워크 없음.

ECOS 통계코드 자체는 키 미발급으로 여기서 확정 불가 — 파싱·변환·change_pct 규약만 보증한다.
"""

from datetime import date

import pytest

from collector import batch_daily

D = date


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
