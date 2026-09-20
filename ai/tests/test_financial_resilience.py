"""재무 수집의 종목별 내구성 (T081 선행, S15P21E103-221).

`collect_edgar`·`collect_dart`는 종목마다 HTTP를 부르는데 보호가 없었다. 한 종목이
500을 주면 루프가 통째로 끊기고, **`conn.commit()`이 맨 끝에 한 번뿐이라 그때까지 모은
앞 종목의 행까지 함께 사라진다.** 다른 수집기(`price_kis`·`news_rss`)에는 종목·피드별
try/except가 있는데 이쪽만 없었다 — 새벽 체인에 넣기 전에 막아야 할 자리다.

반대쪽 함정도 함께 고정한다: 원천이 통째로 죽은 날 "0행 적재"로 조용히 성공하면 안
된다. 이 프로젝트에서 조용한 0은 반복해서 사고를 냈다.
"""

import urllib.error

import pytest

from collector import financial


class FakeCur:
    """`insert_facts`가 쓰는 최소 커서 — 실행된 행만 센다."""

    def __init__(self):
        self.rows = []

    def executemany(self, _sql, rows):
        self.rows.extend(rows)
        self.rowcount = len(rows)

    def execute(self, _sql, row=None):
        if row:
            self.rows.append(row)
        self.rowcount = 1


def _http_error(code: int):
    return urllib.error.HTTPError("https://x", code, "boom", {}, None)


TAGS = {("per", "edgar"): ["Assets"], ("per", "dart"): ["자산총계"]}


# --- 부분 실패는 나머지를 살린다 ---


def test_edgar_one_failure_does_not_stop_the_rest(monkeypatch):
    monkeypatch.setattr(financial, "edgar_cik_map", lambda ua: {"AAA": 1, "BBB": 2, "CCC": 3})

    def fake_get(url, ua):
        if "CIK0000000002" in url or "cik=2" in url:
            raise _http_error(500)
        return {"facts": {}}

    monkeypatch.setattr(financial, "_get_json", fake_get)
    monkeypatch.setattr(financial, "extract_edgar_facts", lambda *a: [{"metric": "per"}])
    monkeypatch.setattr(financial, "insert_facts", lambda cur, cid, rows: len(rows))

    n = financial.collect_edgar(FakeCur(), [(1, "AAA"), (2, "BBB"), (3, "CCC")], TAGS, "ua", 0.0)
    assert n == 2  # 실패한 하나만 빠지고 둘은 적재된다


def test_dart_one_failure_does_not_stop_the_rest(monkeypatch):
    def fake_get(url, _ua):
        if "corp_code=00000002" in url:
            raise _http_error(500)
        return {"status": "000", "list": []}

    monkeypatch.setattr(financial, "_get_json", fake_get)
    monkeypatch.setattr(financial, "extract_dart_facts", lambda *a: [{"metric": "per"}])
    monkeypatch.setattr(financial, "insert_facts", lambda cur, cid, rows: len(rows))

    companies = [(1, "00000001"), (2, "00000002"), (3, "00000003")]
    n = financial.collect_dart(FakeCur(), companies, TAGS, "key", 2026, "11011", 0.0)
    assert n == 2


def test_broken_json_is_treated_like_a_network_failure(monkeypatch):
    """응답이 200이어도 본문이 JSON이 아니면 같은 처리다 — 원천이 HTML 오류를 준다."""
    monkeypatch.setattr(financial, "edgar_cik_map", lambda ua: {"AAA": 1, "BBB": 2})

    def fake_get(url, ua):
        if "cik=1" in url or "CIK0000000001" in url:
            raise ValueError("Expecting value: line 1 column 1")
        return {"facts": {}}

    monkeypatch.setattr(financial, "_get_json", fake_get)
    monkeypatch.setattr(financial, "extract_edgar_facts", lambda *a: [{"metric": "per"}])
    monkeypatch.setattr(financial, "insert_facts", lambda cur, cid, rows: len(rows))

    assert financial.collect_edgar(FakeCur(), [(1, "AAA"), (2, "BBB")], TAGS, "ua", 0.0) == 1


# --- 전부 실패는 조용히 넘어가지 않는다 ---


def test_edgar_total_failure_raises(monkeypatch):
    monkeypatch.setattr(financial, "edgar_cik_map", lambda ua: {"AAA": 1, "BBB": 2})
    monkeypatch.setattr(
        financial, "_get_json", lambda url, ua: (_ for _ in ()).throw(_http_error(503))
    )
    with pytest.raises(RuntimeError, match="전부 실패"):
        financial.collect_edgar(FakeCur(), [(1, "AAA"), (2, "BBB")], TAGS, "ua", 0.0)


def test_dart_total_failure_raises(monkeypatch):
    monkeypatch.setattr(
        financial, "_get_json", lambda url, ua: (_ for _ in ()).throw(_http_error(503))
    )
    with pytest.raises(RuntimeError, match="전부 실패"):
        financial.collect_dart(FakeCur(), [(1, "00000001")], TAGS, "key", 2026, "11011", 0.0)


def test_nothing_attempted_is_not_a_failure(monkeypatch):
    """티커가 CIK 사전에 없어 한 종목도 시도하지 않은 경우는 실패가 아니다."""
    monkeypatch.setattr(financial, "edgar_cik_map", lambda ua: {})
    assert financial.collect_edgar(FakeCur(), [(1, "AAA")], TAGS, "ua", 0.0) == 0
