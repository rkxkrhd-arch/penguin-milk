"""`KisClient.get`의 재시도 — 네트워크 없음.

★ 지키는 것: **읽기 타임아웃도 재시도한다.**
`HTTPError`만 잡던 시절에는 `TimeoutError`가 백오프 루프를 건너뛰고 밖으로 나갔고,
`real_daily_prices`의 종목별 `except`가 그 종목을 실패로 적었다. 2026-09-09 국내장
시간 백필에서 48종목이 전부 그렇게 빠졌다 — 한 번의 느린 응답이 종목 하나를 통째로
날린다. 재시도가 없으면 이 파일이 빨개진다.
"""

import urllib.error

import pytest

from collector import price_kis


@pytest.fixture(autouse=True)
def _fast(monkeypatch):
    """백오프를 기다리지 않는다. 토큰도 이미 있는 것으로 둔다(발급은 별개 경로)."""
    monkeypatch.setattr(price_kis.time, "sleep", lambda _: None)
    monkeypatch.setattr(price_kis.KisClient, "token", lambda self: "tok")


def client() -> price_kis.KisClient:
    """백필용 — 타임아웃을 재시도한다."""
    return price_kis.KisClient("key", "secret", retry_on_timeout=True)


def poller() -> price_kis.KisClient:
    """상시 수집기용 — 기본값. 타임아웃에 즉시 포기한다."""
    return price_kis.KisClient("key", "secret")


def responder(monkeypatch, outcomes: list):
    """`urlopen`을 대역으로. 예외면 raise, 아니면 그 dict를 본문으로 돌려준다."""
    calls = {"n": 0}

    class Body:
        def __init__(self, payload):
            self.payload = payload

        def read(self):
            import json
            return json.dumps(self.payload).encode()

        def __enter__(self):
            return self

        def __exit__(self, *_):
            return False

    def fake_urlopen(_request, timeout=None):
        calls["timeout"] = timeout
        outcome = outcomes[min(calls["n"], len(outcomes) - 1)]
        calls["n"] += 1
        if isinstance(outcome, Exception):
            raise outcome
        return Body(outcome)

    monkeypatch.setattr(price_kis.urllib.request, "urlopen", fake_urlopen)
    return calls


def test_read_timeout_is_retried(monkeypatch):
    """★ 첫 두 번 타임아웃, 세 번째 성공 → 예외 없이 값이 나와야 한다."""
    calls = responder(monkeypatch, [
        TimeoutError("read timed out"),
        TimeoutError("read timed out"),
        {"output2": [{"xymd": "20260904"}]},
    ])

    data = client().get("/some/path", "TR", {"a": "1"})

    assert data["output2"][0]["xymd"] == "20260904"
    assert calls["n"] == 3


def test_connection_error_is_retried(monkeypatch):
    """`URLError`(DNS·연결 거부)도 같은 취급 — 다음 시도에서 회복되는 일이 잦다."""
    calls = responder(monkeypatch, [
        urllib.error.URLError("connection refused"),
        {"output2": []},
    ])

    assert client().get("/some/path", "TR", {}) == {"output2": []}
    assert calls["n"] == 2


def test_gives_up_after_max_retries(monkeypatch):
    """무한히 매달리지 않는다 — 종목 하나 때문에 배치 전체가 멈추면 안 된다."""
    calls = responder(monkeypatch, [TimeoutError("read timed out")])

    with pytest.raises(RuntimeError, match="KIS 호출 실패"):
        client().get("/some/path", "TR", {})

    assert calls["n"] == price_kis.MAX_RETRIES


def test_polling_client_does_not_retry_timeouts(monkeypatch):
    """★ 상시 수집기는 즉시 포기한다.

    60초 주기로 48종목을 도는 루프에서 한 종목을 최대 5번(각 타임아웃) 붙잡으면 나머지
    47종목의 시세까지 함께 늦는다. `main()`의 종목별 `except`가 받아 다음 주기에 다시
    받는 것이 옳다(FR-024 — 마지막 값 유지). 여기가 초록이어야 배포된 수집기가 안전하다.
    """
    calls = responder(monkeypatch, [TimeoutError("read timed out")])

    with pytest.raises(TimeoutError):
        poller().get("/some/path", "TR", {})

    assert calls["n"] == 1          # 재시도 없음


def test_backfill_waits_longer_than_the_poller(monkeypatch):
    """장중 KIS는 10초를 넘기는 일이 흔하다 — 백필만 넉넉히 기다린다."""
    calls = responder(monkeypatch, [{"ok": True}])
    poller().get("/p", "TR", {})
    poller_timeout = calls["timeout"]

    calls = responder(monkeypatch, [{"ok": True}])
    price_kis.KisClient("k", "s", timeout=price_kis.BACKFILL_REQUEST_TIMEOUT).get("/p", "TR", {})

    assert poller_timeout == price_kis.REQUEST_TIMEOUT
    assert calls["timeout"] == price_kis.BACKFILL_REQUEST_TIMEOUT
    assert price_kis.BACKFILL_REQUEST_TIMEOUT > price_kis.REQUEST_TIMEOUT


def test_make_client_is_patient(monkeypatch):
    """백필 클라이언트가 실제로 재시도·긴 타임아웃을 갖고 나온다."""
    monkeypatch.setenv("KIS_APP_KEY", "k")
    monkeypatch.setenv("KIS_APP_SECRET", "s")

    built = price_kis.make_client()

    assert built.retry_on_timeout is True
    assert built.timeout == price_kis.BACKFILL_REQUEST_TIMEOUT


def test_client_error_is_not_retried(monkeypatch):
    """400은 다시 불러도 400이다 — 재시도는 한도만 태운다."""
    calls = responder(monkeypatch, [
        urllib.error.HTTPError("u", 400, "Bad Request", {}, None),
    ])

    with pytest.raises(urllib.error.HTTPError):
        client().get("/some/path", "TR", {})

    assert calls["n"] == 1


def test_rate_limit_code_is_retried(monkeypatch):
    """본문에 실려 오는 초당 한도(EGW00201)는 200으로 온다 — 상태 코드로는 안 걸린다."""
    calls = responder(monkeypatch, [
        {"msg_cd": price_kis.RATE_LIMIT_CODE},
        {"msg_cd": "정상", "output2": []},
    ])

    assert client().get("/some/path", "TR", {})["msg_cd"] == "정상"
    assert calls["n"] == 2
