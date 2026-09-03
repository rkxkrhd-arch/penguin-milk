"""T038 — 수출입은행 호출의 연결 재시도. 네트워크 없음.

백필은 영업일마다 1콜이라 550일이면 약 390콜이다. 재시도가 없으면 그중 한 번의
연결 리셋으로 런 전체가 죽고, 재개 지점도 없어 처음부터 다시 받아야 한다
(2026-09-03 WinError 10054 실측).
"""

import io
import urllib.error

import pytest

from collector import fx_koreaexim as fx


class FakeResponse:
    def __init__(self, body: bytes):
        self._body = body

    def read(self):
        return self._body

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


AP01 = b'[{"cur_unit":"USD","deal_bas_r":"1,370.3"}]'


@pytest.fixture(autouse=True)
def no_sleep(monkeypatch):
    monkeypatch.setattr(fx.time, "sleep", lambda s: None)


def _opener_raising(monkeypatch, errors: list, body: bytes = AP01):
    """앞의 `errors`만큼 예외를 던지고 그 뒤에는 body를 준다. 호출 횟수를 돌려준다."""
    calls = {"n": 0}

    def fake_open(request, timeout=None):
        calls["n"] += 1
        if calls["n"] <= len(errors):
            raise errors[calls["n"] - 1]
        return FakeResponse(body)

    monkeypatch.setattr(fx._opener, "open", fake_open)
    return calls


def test_recovers_from_connection_reset(monkeypatch):
    """WinError 10054가 두 번 나도 세 번째에 성공하면 값을 돌려준다."""
    calls = _opener_raising(monkeypatch, [ConnectionResetError(10054, "reset")] * 2)
    assert fx.fetch_rate("key", "20260902") == "1370.3"
    assert calls["n"] == 3


def test_gives_up_after_retry_budget(monkeypatch):
    calls = _opener_raising(monkeypatch, [ConnectionResetError(10054, "reset")] * 5)
    with pytest.raises(ConnectionResetError):
        fx.fetch_rate("key", "20260902")
    assert calls["n"] == fx.CONNECT_RETRY_COUNT  # 무한 재시도 금지


def test_timeout_is_retried(monkeypatch):
    calls = _opener_raising(monkeypatch, [TimeoutError("timed out")])
    assert fx.fetch_rate("key", "20260902") == "1370.3"
    assert calls["n"] == 2


def test_4xx_is_not_retried(monkeypatch):
    """인증키·파라미터 오류는 기다려도 낫지 않는다 — 즉시 올린다."""
    err = urllib.error.HTTPError("u", 401, "Unauthorized", {}, io.BytesIO(b""))
    calls = _opener_raising(monkeypatch, [err])
    with pytest.raises(urllib.error.HTTPError):
        fx.fetch_rate("key", "20260902")
    assert calls["n"] == 1


def test_5xx_is_retried(monkeypatch):
    err = urllib.error.HTTPError("u", 503, "Unavailable", {}, io.BytesIO(b""))
    calls = _opener_raising(monkeypatch, [err])
    assert fx.fetch_rate("key", "20260902") == "1370.3"
    assert calls["n"] == 2


def test_success_calls_once(monkeypatch):
    calls = _opener_raising(monkeypatch, [])
    assert fx.fetch_rate("key", "20260902") == "1370.3"
    assert calls["n"] == 1


def test_empty_body_is_not_an_error(monkeypatch):
    """비영업일·고시 전은 빈 응답이다 — None이지 예외가 아니다(재시도 대상도 아니다)."""
    calls = _opener_raising(monkeypatch, [], body=b"")
    assert fx.fetch_rate("key", "20260903") is None
    assert calls["n"] == 1
