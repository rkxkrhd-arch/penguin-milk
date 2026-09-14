"""과거 환율 소급 — `batch_daily --only fx_rate` (009 FR-003).

재는 것은 넷이다.

1. 소급 INSERT가 스트림 잡의 INSERT와 **같은 문장**인가. 둘이 갈라지면 같은 표에 두 규칙이 생긴다
2. 수출입은행 응답을 고시값 / 고시 없음 / 오류로 **섞지 않고** 나누는가. 오류를 휴일로 읽으면
   그날을 다시는 부르지 않는다
3. 휴일은 행을 만들지 않고, 거래일 빈 응답이 이어지면 멈추고, 하루 상한을 지키는가
4. 실제 PostgreSQL에서 기존 행을 바꾸지 않고, 다시 돌려도 결과가 같은가(`pytest -m integration`)
"""

import ast
import sys
import urllib.error
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import pytest

from collector import batch_daily as bd
from collector import fx_koreaexim as fx

ROOT = Path(__file__).resolve().parents[2]
TODAY = date(2026, 9, 14)


@pytest.fixture(autouse=True)
def no_sleep(monkeypatch):
    monkeypatch.setattr(bd.time_mod, "sleep", lambda _: None)
    monkeypatch.setattr(fx.time, "sleep", lambda _: None)


# ── 1. 스트림 잡과 같은 SQL ─────────────────────────────────────────────────────


def test_insert_sql_matches_stream_job():
    """`jobs/stream_realtime.py` 안의 fx_rate INSERT 문자열을 AST로 꺼내 대조한다.

    스트림 잡은 Spark 이미지에서 따로 돌아 import해서 공유할 수 없다. 그래서 문장을 복사해
    두었고, 한쪽만 바뀌면 여기서 실패한다. 인접 문자열 리터럴은 파서가 하나로 합친다.
    """
    tree = ast.parse((ROOT / "jobs" / "stream_realtime.py").read_text(encoding="utf-8"))
    found = [
        node.value
        for node in ast.walk(tree)
        if isinstance(node, ast.Constant)
        and isinstance(node.value, str)
        and node.value.startswith("INSERT INTO fx_rate")
    ]
    assert found == [bd.INSERT_FX_RATE]
    assert "ON CONFLICT (as_of) DO NOTHING" in bd.INSERT_FX_RATE


def test_as_of_is_the_announcement_time_used_by_realtime_rows():
    """운영 실시간 행은 전부 02:00 UTC(11:00 KST)다. 같은 날이 두 행이 되지 않게 맞춘다."""
    epoch = bd.fx_as_of_epoch(date(2016, 8, 1))
    assert datetime.fromtimestamp(epoch, UTC) == datetime(2016, 8, 1, 2, 0, tzinfo=UTC)


# ── 2. 응답 분류 ────────────────────────────────────────────────────────────────

USD_OK = (
    b'[{"result":1,"cur_unit":"AED","deal_bas_r":"397.1"},'
    b'{"result":1,"cur_unit":"USD","cur_nm":"\xeb\xaf\xb8\xea\xb5\xad \xeb\x8b\xac\xeb\x9f\xac",'
    b'"deal_bas_r":"1,458.7"}]'
)


def test_normal_announcement_is_parsed_without_thousands_separator():
    assert fx.classify_ap01_body(USD_OK) == fx.FxLookup(fx.FX_RATE, rate="1458.7")


def test_empty_array_means_no_announcement():
    """2025-03-03(삼일절 대체공휴일) 실측 응답이 `[]`였다."""
    assert fx.classify_ap01_body(b"[]").status == fx.FX_EMPTY


@pytest.mark.parametrize(
    "body",
    [
        b"",                                                     # 세션 쿠키 미인식 — 휴일이 아니다
        b"<html>maintenance</html>",                             # JSON 아님
        b'{"error":"x"}',                                        # 배열 아님
        b'[{"result":4,"cur_unit":null,"deal_bas_r":null}]',     # RESULT 1이 아님
        b'[{"result":3}]',
        b'[{"result":2}]',
        b'[{"result":1,"cur_unit":"JPY(100)","deal_bas_r":"950.1"}]',  # USD 행 없음
        b'[{"result":1,"cur_unit":"USD","deal_bas_r":""}]',      # 값 없음
        b'[{"result":1,"cur_unit":"USD","deal_bas_r":"0"}]',     # 양수 아님
        b'[{"result":1,"cur_unit":"USD","deal_bas_r":"N/A"}]',   # 숫자 아님
    ],
)
def test_anything_else_is_an_error_not_a_holiday(body):
    """RESULT 코드별 뜻은 공식 명세 원문을 확인하지 못해 1이 아니면 전부 오류로 본다."""
    assert fx.classify_ap01_body(body).status == fx.FX_ERROR


class _Resp:
    def __init__(self, body):
        self.body = body

    def read(self):
        return self.body

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def test_lookup_turns_http_4xx_into_error(monkeypatch):
    def raise_401(request, timeout=None):
        raise urllib.error.HTTPError(request.full_url, 401, "unauthorized", {}, None)

    monkeypatch.setattr(fx._opener, "open", raise_401)
    assert fx.lookup_rate("key", "20250304") == fx.FxLookup(fx.FX_ERROR, detail="HTTP 401")


def test_lookup_turns_exhausted_connection_retries_into_error(monkeypatch):
    def reset(request, timeout=None):
        raise ConnectionResetError(10054, "reset")

    monkeypatch.setattr(fx._opener, "open", reset)
    assert fx.lookup_rate("key", "20250304").status == fx.FX_ERROR


def test_realtime_fetch_rate_behaviour_is_unchanged(monkeypatch):
    """데몬 경로는 여전히 값 또는 None만 준다. 빈 본문과 빈 배열 모두 None이다."""
    for body, expected in [(USD_OK, "1458.7"), (b"", None), (b"[]", None)]:
        monkeypatch.setattr(fx._opener, "open", lambda r, timeout=None, b=body: _Resp(b))
        assert fx.fetch_rate("key", "20250304") == expected


# ── 3. 날짜 계획과 수집 루프 ────────────────────────────────────────────────────


def _weekdays(start, end):
    return [start + timedelta(d) for d in range((end - start).days + 1)
            if (start + timedelta(d)).weekday() < 5]


def test_plan_is_weekdays_newest_first_without_existing_dates():
    start, end = date(2025, 2, 24), date(2025, 3, 9)
    existing = {date(2025, 3, 5)}
    days = bd.plan_fx_dates(start, end, existing, set(), {})
    assert days == sorted(set(_weekdays(start, end)) - existing, reverse=True)
    assert all(d.weekday() < 5 for d in days)


def test_no_announcement_record_skips_only_calendar_holidays():
    """기록 파일에 거래일이 잘못 들어 있어도 그날은 다시 부른다 — 파일이 데이터를 막지 못한다."""
    holiday, trading, unknown = date(2025, 3, 3), date(2025, 3, 4), date(2025, 3, 5)
    kr = {holiday: False, trading: True}
    days = bd.plan_fx_dates(holiday, unknown, set(), {holiday, trading, unknown}, kr)
    assert holiday not in days
    assert trading in days and unknown in days


class FakeLookup:
    def __init__(self, answers):
        self.answers = answers
        self.calls = []

    def __call__(self, day):
        self.calls.append(day)
        return self.answers.get(day, fx.FxLookup(fx.FX_RATE, rate="1400.0"))


def _collect(days, answers, kr, max_calls=500, **kw):
    lookup = FakeLookup(answers)
    flushes = []
    out = bd.collect_fx_rates(days, lookup, kr, max_calls,
                              lambda rows, no: flushes.append((list(rows), list(no))), **kw)
    return out, lookup, flushes


def test_rows_carry_date_rate_and_source():
    day = date(2025, 3, 4)
    out, _, _ = _collect([day], {day: fx.FxLookup(fx.FX_RATE, rate="1458.7")}, {day: True})
    assert out.rows == [(bd.fx_as_of_epoch(day), "1458.7", "koreaexim")]
    assert out.stop is None


def test_holiday_empty_is_recorded_and_makes_no_row():
    holiday = date(2025, 3, 3)
    out, _, flushes = _collect([holiday], {holiday: fx.FxLookup(fx.FX_EMPTY)}, {holiday: False})
    assert out.rows == [] and out.no_announcement == [holiday] and out.suspicious_empty == []
    assert flushes[-1] == ([], [holiday])


def test_trading_day_empty_is_suspicious_and_not_recorded():
    day = date(2025, 3, 4)
    out, _, flushes = _collect([day], {day: fx.FxLookup(fx.FX_EMPTY)}, {day: True})
    assert out.rows == [] and out.no_announcement == [] and out.suspicious_empty == [day]
    assert all(no == [] for _, no in flushes)


def test_five_consecutive_trading_day_empties_stop_the_run():
    days = [date(2025, 3, 4) + timedelta(i) for i in range(10)]
    answers = {d: fx.FxLookup(fx.FX_EMPTY) for d in days}
    out, lookup, _ = _collect(days, answers, {d: True for d in days})
    assert len(lookup.calls) == 5
    assert out.stop and "5회 연속" in out.stop


def test_holidays_between_empties_do_not_reset_the_streak_but_a_rate_does():
    t = [date(2025, 1, d) for d in range(6, 20)]
    kr = {d: True for d in t}
    kr[t[2]] = False
    answers = {d: fx.FxLookup(fx.FX_EMPTY) for d in t}
    answers[t[6]] = fx.FxLookup(fx.FX_RATE, rate="1450.0")  # 여기서 연속이 끊긴다
    order = t[:5]  # 빈·빈·휴일·빈·빈 → 거래일 빈 응답 4회, 멈추지 않는다
    out, _, _ = _collect(order, answers, kr)
    assert out.stop is None and len(out.suspicious_empty) == 4
    order = t[:6]  # 다섯 번째 거래일 빈 응답에서 멈춘다
    out, lookup, _ = _collect(order, answers, kr)
    assert out.stop and len(lookup.calls) == 6
    order = [t[0], t[1], t[3], t[4], t[6], t[7], t[8], t[9], t[10]]
    out, _, _ = _collect(order, answers, kr)
    assert out.stop is None and len(out.rows) == 1


def test_error_stops_immediately_and_keeps_what_was_received():
    days = [date(2025, 3, 7), date(2025, 3, 6), date(2025, 3, 5)]
    answers = {days[1]: fx.FxLookup(fx.FX_ERROR, detail="RESULT ['4']")}
    out, lookup, flushes = _collect(days, answers, {d: True for d in days})
    assert lookup.calls == days[:2]
    assert "RESULT" in out.stop
    assert [r for rows, _ in flushes for r in rows] == out.rows and len(out.rows) == 1


def test_daily_call_cap_is_respected():
    days = _weekdays(date(2024, 1, 1), date(2025, 12, 31))[::-1]
    out, lookup, _ = _collect(days, {}, {}, max_calls=500)
    assert len(lookup.calls) == 500
    assert out.stop and out.stop.startswith("하루 상한")


def test_commits_in_chunks_so_a_crash_keeps_earlier_days():
    days = _weekdays(date(2025, 1, 1), date(2025, 12, 31))[::-1][:250]
    _, _, flushes = _collect(days, {}, {}, commit_every=100)
    assert [len(rows) for rows, _ in flushes] == [100, 100, 50]


def test_no_announcement_file_tolerates_missing_and_broken_lines(tmp_path):
    path = tmp_path / "fx_no_announcement.txt"
    assert bd.read_no_announcement(str(path)) == set()
    bd.append_no_announcement(str(path), [date(2025, 3, 3)])
    with open(path, "a", encoding="utf-8") as f:
        f.write("garbage\n\n")
    bd.append_no_announcement(str(path), [date(2025, 5, 5)])
    assert bd.read_no_announcement(str(path)) == {date(2025, 3, 3), date(2025, 5, 5)}


# ── 구간 인자 ───────────────────────────────────────────────────────────────────


def test_fx_range_is_returned_for_fx_rate_only():
    start, end = date(2016, 8, 1), date(2026, 9, 13)
    assert bd.resolve_fx_range(start, end, {"fx_rate"}, False, TODAY) == (start, end)
    assert bd.resolve_fx_range(None, None, {"calendar", "macro"}, False, TODAY) is None
    assert bd.resolve_calendar_range(start, end, {"fx_rate"}, False, TODAY) is None


@pytest.mark.parametrize(
    "from_date,to_date,only,mock",
    [
        (None, None, {"fx_rate"}, False),                              # 구간 없음
        (date(2016, 8, 1), None, {"fx_rate"}, False),                  # 한쪽만
        (None, None, {"fx_rate", "macro"}, False),                     # 섞음
        (date(2016, 8, 1), date(2026, 9, 13), {"fx_rate"}, True),      # 목
        (date(2026, 9, 13), date(2016, 8, 1), {"fx_rate"}, False),     # 역구간
        (date(2026, 9, 1), TODAY, {"fx_rate"}, False),                 # 오늘은 데몬 몫
    ],
)
def test_invalid_fx_ranges_are_refused(from_date, to_date, only, mock):
    with pytest.raises(SystemExit):
        bd.resolve_fx_range(from_date, to_date, only, mock, TODAY)


@pytest.mark.parametrize(
    "argv",
    [
        ["--only", "fx_rate"],
        ["--only", "fx_rate,calendar", "--from", "2016-08-01", "--to", "2016-08-31"],
        ["--only", "fx_rate", "--from", "2016-08-01", "--to", "2016-08-31", "--mock"],
    ],
)
def test_fx_cli_refusals_happen_before_any_io(monkeypatch, argv):
    monkeypatch.setattr(sys, "argv", ["batch_daily", *argv])
    monkeypatch.setattr(bd.config, "PG_DSN", "")
    with pytest.raises(SystemExit) as exc:
        bd.main()
    assert "PG_DSN" not in str(exc.value)


# ── 4. 실제 PostgreSQL ─────────────────────────────────────────────────────────


def _fingerprint(cur):
    cur.execute(
        "SELECT count(*), md5(string_agg(as_of::text||':'||rate::text||':'||source, ',' "
        "ORDER BY as_of)) FROM fx_rate"
    )
    return cur.fetchone()


def _setup(cur):
    cur.execute("DELETE FROM fx_rate")
    cur.execute("DELETE FROM market_calendar")
    rows = [bd._calendar_row("KR", d, d != date(2025, 3, 3))
            for d in _weekdays(date(2025, 2, 27), date(2025, 3, 7))]
    cur.executemany(bd.INSERT_CALENDAR_IF_ABSENT, rows)
    # 이미 있는 행 — 실제 고시와 다른 값이어도 소급이 바꾸지 않아야 한다
    cur.execute(bd.INSERT_FX_RATE, (bd.fx_as_of_epoch(date(2025, 3, 6)), "9999.9", "seed"))


ANSWERS = {
    date(2025, 2, 27): fx.FxLookup(fx.FX_RATE, rate="1443.5"),
    date(2025, 2, 28): fx.FxLookup(fx.FX_RATE, rate="1462.2"),
    date(2025, 3, 3): fx.FxLookup(fx.FX_EMPTY),
    date(2025, 3, 4): fx.FxLookup(fx.FX_RATE, rate="1458.7"),
    date(2025, 3, 5): fx.FxLookup(fx.FX_RATE, rate="1452.1"),
    date(2025, 3, 6): fx.FxLookup(fx.FX_RATE, rate="1449.0"),
    date(2025, 3, 7): fx.FxLookup(fx.FX_RATE, rate="1450.3"),
}


def _run(monkeypatch, conn, state_file):
    calls = []

    def fake_lookup(key, yyyymmdd):
        day = datetime.strptime(yyyymmdd, "%Y%m%d").date()
        calls.append(day)
        return ANSWERS[day]

    monkeypatch.setattr(fx, "lookup_rate", fake_lookup)
    monkeypatch.setenv("KOREAEXIM_API_KEY", "test")
    with conn.cursor() as cur:
        bd._load_fx_backfill(conn, cur, date(2025, 2, 27), date(2025, 3, 7), 500, state_file)
    return calls


@pytest.mark.integration
def test_backfill_inserts_announcements_only_and_is_idempotent(pg_dsn, monkeypatch, tmp_path):
    import psycopg

    state = str(tmp_path / "fx_no_announcement.txt")
    with psycopg.connect(pg_dsn) as conn:
        with conn.cursor() as cur:
            _setup(cur)
        conn.commit()

        calls = _run(monkeypatch, conn, state)
        # 이미 있는 03-06은 부르지 않는다 · 최근부터
        assert calls == [date(2025, 3, 7), date(2025, 3, 5), date(2025, 3, 4), date(2025, 3, 3),
                         date(2025, 2, 28), date(2025, 2, 27)]
        with conn.cursor() as cur:
            cur.execute("SELECT as_of, rate, source FROM fx_rate ORDER BY as_of")
            rows = cur.fetchall()
            first = _fingerprint(cur)
        by_day = {r[0].astimezone(UTC).date(): r for r in rows}
        assert sorted(by_day) == [date(2025, 2, 27), date(2025, 2, 28), date(2025, 3, 4),
                                  date(2025, 3, 5), date(2025, 3, 6), date(2025, 3, 7)]
        assert date(2025, 3, 3) not in by_day                     # 휴일은 행이 없다
        assert all(r[0].astimezone(UTC).hour == 2 and r[0].minute == 0 for r in rows)
        assert str(by_day[date(2025, 3, 4)][1]) == "1458.7000"
        assert by_day[date(2025, 3, 4)][2] == "koreaexim"
        kept = by_day[date(2025, 3, 6)]
        assert (str(kept[1]), kept[2]) == ("9999.9000", "seed")
        assert bd.read_no_announcement(state) == {date(2025, 3, 3)}

        # 같은 구간 재실행 — 호출 0, 표 그대로
        assert _run(monkeypatch, conn, state) == []
        with conn.cursor() as cur:
            assert _fingerprint(cur) == first

        # 기록 파일을 잃어도 휴일 하루를 다시 부를 뿐 표는 그대로다
        Path(state).unlink()
        assert _run(monkeypatch, conn, state) == [date(2025, 3, 3)]
        with conn.cursor() as cur:
            assert _fingerprint(cur) == first


@pytest.mark.integration
def test_insert_never_overwrites_an_existing_rate(conn):
    """`ON CONFLICT (as_of) DO NOTHING` — 같은 시각에 다른 값을 넣어도 기존 값이 남는다."""
    conn.execute("DELETE FROM fx_rate")
    epoch = bd.fx_as_of_epoch(date(2026, 9, 1))
    conn.execute(bd.INSERT_FX_RATE, (epoch, "1384.2", "seed"))
    conn.execute(bd.INSERT_FX_RATE, (epoch, "1373.6", "koreaexim"))
    conn.execute("SELECT count(*), max(rate)::text, max(source) FROM fx_rate")
    assert conn.fetchone() == (1, "1384.2000", "seed")
