"""KIS 초당 거래건수 한도(EGW00201)를 겪었을 때의 회복 — 네트워크 없음 (T078).

★ 지키는 것 두 가지.

**하나, 한도에 부딪히기 전에 호출을 띄운다.** 60초 주기로 48종목을 도는 루프는 평균으로
보면 초당 1건도 안 되지만, 응답이 오는 대로 다음 호출을 던지므로 실제로는 한 번에 몰린다.
한도는 평균이 아니라 순간 속도로 걸린다 — 주기나 종목 수가 아니라 호출 사이 간격이
고칠 자리다.

**둘, 재시도를 흩는다.** 한도는 앱키 단위라 상시 수집기와 일봉 백필이 같은 키로 동시에
돌면 두 프로세스가 같은 오류를 같은 시각에 받는다. 지터가 없으면 같은 시각에 다시 던져
또 같이 걸린다 — `report.run`에서 겪은 것과 같은 모양이다(S15P21E103-157).
"""

import json

import pytest

from collector import price_kis


@pytest.fixture
def sleeps(monkeypatch):
    """`time.sleep`을 대역으로 바꾸고 기다린 시간을 순서대로 모은다.

    호출 간 최소 간격은 0으로 둔다 — 백오프만 보려는 테스트에 간격이 섞이면 무엇을
    재고 있는지 알 수 없다. 간격을 보는 테스트는 각자 값을 다시 넣는다.
    """
    waited: list[float] = []
    monkeypatch.setattr(price_kis, "MIN_CALL_INTERVAL", 0.0)
    monkeypatch.setattr(price_kis.time, "sleep", waited.append)
    monkeypatch.setattr(price_kis.KisClient, "token", lambda self: "tok")
    return waited


def responder(monkeypatch, outcomes: list):
    calls = {"n": 0}

    class Body:
        def __init__(self, payload):
            self.payload = payload

        def read(self):
            return json.dumps(self.payload).encode()

        def __enter__(self):
            return self

        def __exit__(self, *_):
            return False

    def fake_urlopen(_request, timeout=None):
        outcome = outcomes[min(calls["n"], len(outcomes) - 1)]
        calls["n"] += 1
        if isinstance(outcome, Exception):
            raise outcome
        return Body(outcome)

    monkeypatch.setattr(price_kis.urllib.request, "urlopen", fake_urlopen)
    return calls


def limited(times: int) -> list:
    """EGW00201을 `times`번 받은 뒤 성공하는 응답 목록."""
    return [{"msg_cd": price_kis.RATE_LIMIT_CODE}] * times + [{"msg_cd": "정상", "output": {}}]


# --- 재시도 간격 ---


def test_rate_limit_backoff_grows_and_is_jittered(monkeypatch, sleeps):
    """★ EGW00201을 세 번 연속 받고 네 번째에 성공한다.

    기다린 시간이 배로 늘어나되 **같은 값이 반복되지 않아야** 한다. 지터가 없으면
    0.5·1·2가 그대로 나오고, 같은 키를 쓰는 다른 프로세스도 똑같은 값을 쓴다.
    """
    monkeypatch.setattr(price_kis.random, "random", lambda: 0.5)
    calls = responder(monkeypatch, limited(3))

    data = price_kis.KisClient("k", "s").get("/p", "TR", {})

    assert data["msg_cd"] == "정상"
    assert calls["n"] == 4
    assert sleeps == [0.75, 1.5, 3.0]  # 0.5·1·2 각각에 (1 + 0.5)


def test_jitter_actually_varies(monkeypatch):
    """지터 값이 난수를 실제로 태우는지 — 상수를 곱하고 있으면 여기서 걸린다."""
    monkeypatch.setattr(price_kis.random, "random", lambda: 0.0)
    low = price_kis._retry_delay(0)
    monkeypatch.setattr(price_kis.random, "random", lambda: 1.0)
    high = price_kis._retry_delay(0)

    assert low < high


def test_backoff_is_capped(monkeypatch):
    """무한정 늘리지 않는다 — 상시 수집기가 한 종목에 주기를 통째로 쓰면 안 된다."""
    monkeypatch.setattr(price_kis.random, "random", lambda: 1.0)

    assert price_kis._retry_delay(20) <= price_kis.RATE_LIMIT_MAX_WAIT * 2


def test_retry_after_header_is_honored(monkeypatch):
    """서버가 언제 오라고 말해 주면 추측하지 않는다."""
    assert price_kis._retry_delay(0, "3") == 3.0
    # HTTP-date 형식은 파싱하지 않고 지수 백오프로 물러선다
    monkeypatch.setattr(price_kis.random, "random", lambda: 0.0)
    http_date = "Wed, 09 Sep 2026 12:00:00 GMT"
    assert price_kis._retry_delay(0, http_date) == price_kis.RATE_LIMIT_BACKOFF


def test_gives_up_after_max_retries(monkeypatch, sleeps):
    """끝까지 한도면 그 호출만 포기한다 — 호출부가 다음 주기에 다시 받는다(FR-024)."""
    calls = responder(monkeypatch, [{"msg_cd": price_kis.RATE_LIMIT_CODE}])

    with pytest.raises(RuntimeError, match="KIS 호출 실패"):
        price_kis.KisClient("k", "s").get("/p", "TR", {})

    assert calls["n"] == price_kis.MAX_RETRIES


# --- 호출 간 최소 간격 ---


def test_calls_are_spaced(monkeypatch, sleeps):
    """★ 연달아 부르면 최소 간격만큼 기다린다 — 한도에 부딪히기 전에 막는 자리."""
    monkeypatch.setattr(price_kis, "MIN_CALL_INTERVAL", 0.2)
    responder(monkeypatch, [{"msg_cd": "정상"}])
    client = price_kis.KisClient("k", "s")

    client.get("/p", "TR", {})
    first = list(sleeps)
    client.get("/p", "TR", {})

    assert first == []                      # 첫 호출은 기다리지 않는다
    assert sleeps and 0 < sleeps[-1] <= 0.2


def test_spacing_counts_time_already_spent(monkeypatch, sleeps):
    """이미 지난 시간은 빼고 기다린다 — 느린 응답 뒤에 또 재우면 주기가 늘어난다."""
    monkeypatch.setattr(price_kis, "MIN_CALL_INTERVAL", 0.2)
    clock = {"t": 1000.0}
    monkeypatch.setattr(price_kis.time, "monotonic", lambda: clock["t"])
    responder(monkeypatch, [{"msg_cd": "정상"}])
    client = price_kis.KisClient("k", "s")

    client.get("/p", "TR", {})
    clock["t"] += 5.0  # 응답이 5초 걸렸다
    client.get("/p", "TR", {})

    assert sleeps == []


def test_default_spacing_fits_one_polling_cycle():
    """48종목 × 최소 간격이 기본 주기(60초) 안에 들어야 한다 — 아니면 폴링이 밀린다."""
    assert 48 * price_kis.MIN_CALL_INTERVAL < 60
