"""T023 — 근거 ID 검증·폴백 (FR-017·018, contracts/llm-batch.md).

evidence_article_ids ⊄ 입력 목록 → 폐기 → 재시도 1회 → 재실패 시 폴백(title NULL 유지).
custom_id = report:{CC}:{date}:{cluster_id} — 재실행 멱등 매칭, 순서 의존 금지.
폴백 → 정식 교체는 1회만(title IS NULL일 때만 쓴다).
"""

from report.run import (
    build_custom_id,
    fallback_title,
    handle_result,
    mock_generate,
    parse_custom_id,
    should_replace,
    validate_evidence,
)

INPUT_KEYS = ["https://a.example/1", "https://a.example/2", "https://a.example/3"]


def _ok(evidence):
    return {"title": "제목", "summary": "요약이다. 두 문장이다.", "evidence_article_ids": evidence}


# --- 부분집합 검증 ---


def test_evidence_subset_passes():
    assert validate_evidence(INPUT_KEYS[:2], INPUT_KEYS) is True


def test_evidence_with_unknown_id_fails():
    assert validate_evidence(INPUT_KEYS[:1] + ["https://hallucinated.example"], INPUT_KEYS) is False


def test_empty_evidence_fails():
    # 근거 기사 0건 토픽은 화면에 못 나간다 (SC-003)
    assert validate_evidence([], INPUT_KEYS) is False


# --- 재시도 1회 → 폴백 ---


def test_invalid_then_valid_retry_adopted():
    calls = []

    def retry():
        calls.append(1)
        return _ok(INPUT_KEYS[:1])

    out = handle_result(_ok(["https://bad.example"]), INPUT_KEYS, retry)
    assert out == _ok(INPUT_KEYS[:1])
    assert len(calls) == 1


def test_invalid_twice_falls_back():
    calls = []

    def retry():
        calls.append(1)
        return _ok(["https://still-bad.example"])

    out = handle_result(_ok(["https://bad.example"]), INPUT_KEYS, retry)
    assert out is None  # 폴백 — title NULL 유지, 화면이 대표 키워드로 파생
    assert len(calls) == 1  # 재시도는 정확히 1회


def test_valid_result_no_retry():
    def retry():
        raise AssertionError("유효한 결과에 재시도 금지")

    assert handle_result(_ok(INPUT_KEYS), INPUT_KEYS, retry) == _ok(INPUT_KEYS)


# --- 폴백 제목 ---


def test_fallback_title_joins_keywords():
    assert fallback_title(["반도체", "수출규제", "상무부"]) == "반도체 · 수출규제 · 상무부"


def test_fallback_title_max_40_chars():
    assert len(fallback_title(["아주긴키워드" * 3] * 8)) <= 40


# --- custom_id 멱등 매칭 ---


def test_custom_id_roundtrip():
    cid = build_custom_id("us", "2026-08-28", "abcd1234abcd1234")
    assert cid == "report:us:2026-08-28:abcd1234abcd1234"
    assert parse_custom_id(cid) == ("us", "2026-08-28", "abcd1234abcd1234")


def test_custom_id_idempotent_across_runs():
    # 같은 군집이면 실행이 달라도 같은 custom_id — 순서가 아니라 식별자로 매칭한다
    a = build_custom_id("kr", "2026-08-28", "deadbeefdeadbeef")
    b = build_custom_id("kr", "2026-08-28", "deadbeefdeadbeef")
    assert a == b


# --- 폴백 → 정식 교체 1회만 ---


def test_replace_only_when_title_null():
    assert should_replace(None) is True  # 폴백 상태 → 정식 교체 1회
    assert should_replace("이미 있는 정식 제목") is False  # 그 뒤 재생성 없음 (FR-018)


# --- 목 LLM 모드 (결정적) ---


def test_mock_generate_deterministic_and_valid():
    req = {
        "custom_id": build_custom_id("us", "2026-08-28", "abcd1234abcd1234"),
        "article_keys": INPUT_KEYS,
        "rep_keywords": ["반도체", "수출규제"],
    }
    r1, r2 = mock_generate(req), mock_generate(req)
    assert r1 == r2  # 결정적 — 재실행 멱등 검증용
    assert len(r1["title"]) <= 40
    assert validate_evidence(r1["evidence_article_ids"], INPUT_KEYS)


# --- 재시도가 진짜 호출인가 (2026-09-08 회귀) ---


def test_single_call_issues_a_new_request(monkeypatch):
    """`run()`이 넘기던 재시도는 `lambda r=result: r` — 받은 결과를 그대로 돌려주는
    항등 함수였다. 검증이 같은 값을 다시 보니 판정이 바뀔 수 없어 FR-017의 "재시도
    1회"가 이름만 있었다. 라벨 992군집 중 95건이 제목을 못 받았는데 전송 실패
    로그는 15건뿐이라 드러났다. `_single_call`은 새 요청을 실제로 낸다.
    """
    from report import run as report_run

    posted = []
    monkeypatch.setattr(
        report_run,
        "_post_message",
        lambda url, headers, body, model: posted.append(body) or _ok(INPUT_KEYS),
    )

    request = {
        "custom_id": build_custom_id("kr", "2026-06-10", "abc123"),
        "article_keys": INPUT_KEYS,
        "articles": [
            {"article_key": k, "title": f"제목 {i}", "summary": "", "source": "a.example",
             "source_country": "kr", "published_at": "2026-06-10T00:00:00+00:00", "tone": 0.0}
            for i, k in enumerate(INPUT_KEYS)
        ],
        "rep_keywords": ["반도체", "수출"],
    }

    out = report_run._single_call(request)

    assert len(posted) == 1, "재시도가 새 호출을 내지 않았다 — 항등 함수 회귀"
    assert out == _ok(INPUT_KEYS)


def test_retry_for_is_not_identity(monkeypatch):
    """`run()`이 실제로 쓰는 재시도 콜러블을 검증한다 — 배선 가드.

    `_single_call` 단독 테스트로는 못 막는다: 그 함수가 멀쩡해도 `run()`이 다시
    `lambda r=result: r`을 넘기면 재시도는 또 사라진다. 여기서는 `handle_result`에
    `retry_for(...)`를 그대로 물려 새 호출이 나가는지 본다.
    """
    from report import run as report_run

    posted = []
    monkeypatch.setattr(
        report_run,
        "_post_message",
        lambda url, headers, body, model: posted.append(body) or _ok(INPUT_KEYS[:1]),
    )

    stale = _ok(["https://hallucinated.example"])  # 검증에 실패한 첫 응답
    request = {
        "custom_id": build_custom_id("kr", "2026-06-10", "abc123"),
        "article_keys": INPUT_KEYS,
        "articles": [
            {"article_key": k, "title": f"제목 {i}", "summary": "", "source": "a.example",
             "source_country": "kr", "published_at": "2026-06-10T00:00:00+00:00", "tone": 0.0}
            for i, k in enumerate(INPUT_KEYS)
        ],
        "rep_keywords": ["반도체", "수출"],
    }

    out = report_run.handle_result(
        stale, INPUT_KEYS, report_run.retry_for(request, mock=False)
    )

    assert len(posted) == 1, "재시도가 새 호출을 내지 않았다 — 항등 함수 회귀"
    assert out == _ok(INPUT_KEYS[:1]), "재호출 결과를 채택해야 한다"
