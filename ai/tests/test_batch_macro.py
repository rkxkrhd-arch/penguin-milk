"""T063 — macro 실모드(ECOS + 수출입은행 소급) 단위 검증. 네트워크 없음.

통계코드는 2026-09-03 실호출로 확정했다(아래 `test_ecos_series_codes_are_verified`가
그때 확인한 사실을 고정한다). 나머지는 파싱·변환·change_pct 규약을 보증한다.
"""

from datetime import date

import pytest

from collector import batch_daily

D = date


def test_macro_sources_are_all_daily():
    """2026-09-03 실호출로 확인한 사실을 고정한다. **4변수 전부 일별이어야 한다** —
    ADR-0002의 σ₂₀ 대비 정규화가 일간 변동 분포를 전제하기 때문이다.

    - `rate`는 **기준금리가 아니라 국고채(3년)**다. 기준금리는 400일 중 2일만 움직여
      2σ 식이 이진값이 된다(임계 통과 0.5% vs 국고채 17.4%).
    - `oil`·`gold`는 ECOS를 쓰지 않는다 — 국제상품가격은 월별이 최소 단위고 관측도
      2개월 지연된다. KIS 해외 ETF 일봉으로 간다(T065).
    """
    assert batch_daily.ECOS_SERIES == {"rate": ("817Y002", "D", "010200000")}
    assert batch_daily.KIS_MACRO_SYMBOLS == {"oil": "USO", "gold": "GLD"}
    # 4변수가 빠짐없이 어느 원천에든 배정돼 있어야 한다 (fx는 수출입은행)
    covered = {*batch_daily.ECOS_SERIES, *batch_daily.KIS_MACRO_SYMBOLS, "fx"}
    assert covered == set(batch_daily.MACRO_VARIABLES)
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
        batch_daily.fetch_ecos_series("key", "rate", D(2026, 1, 1), D(2026, 9, 1))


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
        batch_daily.fetch_ecos_series("key", "rate", D(2026, 1, 1), D(2026, 9, 1))


# ── 벤치마크 지수는 매핑 변수와 실패 경계가 다르다 (009 FR-004, T007) ──────────


def _stub_real_macro(monkeypatch, *, benchmark_points):
    """`real_macro_rows`의 바깥 원천을 전부 대역으로 바꾼다. 네트워크를 부르지 않는다."""
    monkeypatch.setenv("ECOS_API_KEY", "k")
    monkeypatch.setenv("KOREAEXIM_API_KEY", "k")
    monkeypatch.setenv("KIS_APP_KEY", "k")
    monkeypatch.setenv("KIS_APP_SECRET", "k")
    monkeypatch.setattr(batch_daily, "fetch_ecos_series",
                        lambda key, v, s, e: [(D(2026, 8, 17), 3.5)])
    monkeypatch.setattr(batch_daily, "fetch_fx_series",
                        lambda key, s, e: [(D(2026, 8, 17), 1390.0)])
    monkeypatch.setattr(batch_daily, "KisClient", lambda *a, **kw: object())

    def fake_overseas(client, symbol, start, end):
        if symbol in benchmark_points:
            return benchmark_points[symbol]
        return [(D(2026, 8, 17), 100.0)]

    monkeypatch.setattr(batch_daily, "fetch_overseas_daily", fake_overseas)


def test_benchmark_with_no_rows_does_not_stop_the_nightly_chain(monkeypatch, caplog):
    """벤치마크가 빈 날에 예외를 세우면 그 뒤의 뉴스 ETL·군집·제목이 통째로 안 돈다.

    `pipeline-daily.sh`가 `set -eu` 아래에서 이 명령을 첫 단계로 부르기 때문이다. 매핑
    변수와 무게가 다르므로 경고만 남기고 넘어간다. 값을 채우지 않는다(FR-044).
    """
    _stub_real_macro(monkeypatch, benchmark_points={"SPY": []})
    with caplog.at_level("WARNING"):
        rows = batch_daily.real_macro_rows(D(2026, 8, 17), 5, {"spx": "SPY"})
    assert {r["variable"] for r in rows} == {"rate", "oil", "gold", "fx"}  # spx 행은 없다
    assert any("벤치마크" in r.getMessage() for r in caplog.records)


def test_mapping_variable_with_no_rows_still_raises(monkeypatch):
    """매핑 변수는 하나만 비어도 그날 간접 매핑이 통째로 어긋난다. 여기는 그대로 세운다."""
    _stub_real_macro(monkeypatch, benchmark_points={"USO": []})
    with pytest.raises(RuntimeError, match="oil"):
        batch_daily.real_macro_rows(D(2026, 8, 17), 5, {"spx": "SPY"})


def test_benchmark_rows_are_collected_when_the_source_answers(monkeypatch):
    _stub_real_macro(monkeypatch, benchmark_points={"SPY": [(D(2026, 8, 17), 640.0)]})
    rows = batch_daily.real_macro_rows(D(2026, 8, 17), 5, {"spx": "SPY"})
    spx = [r for r in rows if r["variable"] == "spx"]
    assert len(spx) == 1 and float(spx[0]["value"]) == 640.0


def test_benchmark_source_is_still_undecided():
    """원천을 정하기 전에는 비어 있다. 정해지면 이 표에 한 줄이 늘고 이 테스트를 고친다."""
    assert batch_daily.KIS_BENCHMARK_SYMBOLS == {}


def test_index_is_not_an_indirect_mapping_variable():
    """`spx`가 `sensitivity.csv`에 들어가면 지수가 업종 방향을 만들기 시작한다.

    지수는 채점의 기준선이지 매핑의 입력이 아니다(FR-004·FR-044). 간접 매핑은 이 파일의
    (변수, 업종) 쌍만 보므로, 여기에 줄이 없는 한 키워드 게이트에도 확신 계산에도 들어가지
    않는다. 나중에 누가 한 줄을 더하면 이 테스트가 먼저 실패한다.
    """
    import csv
    from pathlib import Path

    root = Path(__file__).resolve().parents[1]
    with (root / "dictionaries" / "sensitivity.csv").open(encoding="utf-8") as f:
        variables = {row["variable"] for row in csv.DictReader(f)}
    assert variables == set(batch_daily.MACRO_VARIABLES)
    assert "spx" not in variables


def test_schema_and_migration_agree_on_the_index_slot():
    """`schema.sql`과 `V4`가 같은 변수 집합을 말해야 한다. 갈리면 배포에서 드러난다."""
    from pathlib import Path

    root = Path(__file__).resolve().parents[2]
    schema = (root / "specs" / "001-foundation" / "schema.sql").read_text(encoding="utf-8")
    assert "CHECK (variable IN ('rate', 'oil', 'fx', 'gold', 'spx'))" in schema
    migration = next(
        (root / "backend" / "src" / "main" / "resources" / "db" / "migration").glob("V4__*.sql")
    )
    assert "'spx'" in migration.read_text(encoding="utf-8")


# ── 환율 소급은 날짜 하나의 실패로 그날 매크로 전체를 버리지 않는다 (2026-09-10) ──────


def test_one_failed_fx_date_does_not_discard_the_whole_night(monkeypatch, caplog):
    """550일 창의 한 날짜가 죽으면 예전 판은 rate·oil·gold·fx를 함께 버렸다.

    `real_macro_rows` 밖으로 나간 예외가 `set -eu` 아래의 새벽 체인을 첫 단계에서 끝내
    그날 뉴스가 통째로 안 만들어졌다(2026-09-10, `SSL: CERTIFICATE_VERIFY_FAILED`).
    """
    def flaky(auth_key, search_date):
        if search_date == "20260817":
            raise OSError("connection reset by peer")
        return "1390.5"

    monkeypatch.setattr(batch_daily, "fetch_rate", flaky)
    monkeypatch.setattr(batch_daily.time_mod, "sleep", lambda s: None)
    with caplog.at_level("WARNING"):
        points = batch_daily.fetch_fx_series("key", D(2026, 8, 14), D(2026, 8, 18))
    assert [d for d, _ in points] == [D(2026, 8, 14), D(2026, 8, 18)]  # 17일만 빠진다
    assert any("2026-08-17" in r.getMessage() for r in caplog.records)  # 조용히 넘어가지 않는다


def test_failed_fx_dates_are_listed_once_at_the_end(monkeypatch, caplog):
    monkeypatch.setattr(batch_daily, "fetch_rate",
                        lambda k, d: (_ for _ in ()).throw(OSError("boom")))
    monkeypatch.setattr(batch_daily.time_mod, "sleep", lambda s: None)
    with caplog.at_level("WARNING"):
        points = batch_daily.fetch_fx_series("key", D(2026, 8, 14), D(2026, 8, 18))
    assert points == []
    assert sum("일 실패" in r.getMessage() for r in caplog.records) == 1


def test_fx_call_sleep_still_runs_after_a_failure(monkeypatch):
    """실패한 날에도 간격을 둔다 — 안 두면 장애 구간에서 원천을 두드리는 속도가 빨라진다."""
    slept = []
    monkeypatch.setattr(batch_daily, "fetch_rate",
                        lambda k, d: (_ for _ in ()).throw(OSError("boom")))
    monkeypatch.setattr(batch_daily.time_mod, "sleep", slept.append)
    batch_daily.fetch_fx_series("key", D(2026, 8, 17), D(2026, 8, 18))
    assert len(slept) == 2
