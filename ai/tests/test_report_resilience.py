"""백필·새벽 cron이 실패를 만나도 서는 대신 넘어가는지 (T075·T076, 2026-09-06 pm 실측 후속).

두 결함 모두 3일치 실데이터 백필에서 드러났고 단위 테스트로는 잡히지 않았다 —
목 경로는 파티션이 항상 있고 LLM이 항상 성공한다.
"""

import urllib.error

import pytest

from batch.persist import read_raw_news_parquet, read_topics_parquet
from report import run as report_run

MISSING_DAY = "2026-01-01"  # 어느 파티션도 없는 날


# --- T075 없는 파티션 (뉴스 없는 날) ---


def test_read_topics_missing_partition_is_empty(tmp_path):
    assert read_topics_parquet(str(tmp_path), "kr", MISSING_DAY) == []


def test_read_raw_news_missing_partition_is_empty(tmp_path):
    assert read_raw_news_parquet(str(tmp_path), "kr", MISSING_DAY) == {}


def test_report_run_skips_day_without_partitions(tmp_path, monkeypatch):
    """공휴일처럼 뉴스가 없는 날 — 새벽 cron이 여기서 깨지면 안 된다."""
    monkeypatch.setattr(report_run.config, "WAREHOUSE_ROOT", str(tmp_path))
    monkeypatch.setattr(report_run.config, "PG_DSN", "")
    called = []
    monkeypatch.setattr(report_run, "_call_llm", lambda r: called.append(r) or {})

    report_run.run(MISSING_DAY, mock=False, countries=["kr"])  # 예외 없이 끝나야 한다

    assert called == [], "입력이 없으면 LLM을 부르지 않는다"


# --- T076 레이트리밋 백오프 ---


def test_retry_delay_grows_exponentially():
    lo = [report_run._retry_delay(a, None) for a in (1, 2, 3)]
    assert lo[0] < lo[1] < lo[2]
    assert lo[2] >= 4 * report_run.LLM_RETRY_BACKOFF_SECONDS  # 선형(3배)보다 크다


def test_retry_delay_has_jitter():
    """지터가 없으면 동시 스레드가 같은 시각에 재시도해 같은 429를 다시 받는다."""
    assert len({report_run._retry_delay(3, None) for _ in range(20)}) > 1


def test_retry_delay_honors_retry_after():
    assert report_run._retry_delay(1, "7") == 7.0


def test_retry_delay_ignores_bad_retry_after():
    assert report_run._retry_delay(1, "잠시 후") > 0


def test_retry_delay_is_capped():
    assert report_run._retry_delay(99, None) <= report_run.LLM_RETRY_MAX_SECONDS * 2


def test_rate_limited_call_retries_then_succeeds(monkeypatch):
    """429 두 번 뒤 성공 — 실패로 접히지 않는다."""
    slept = []
    monkeypatch.setattr(report_run.time, "sleep", slept.append)
    attempts = {"n": 0}

    class _Resp:
        def read(self):
            return b'{"candidates":[{"content":{"parts":[{"text":"{\\"title\\":\\"t\\"}"}]}}]}'

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    def _urlopen(req, timeout=0):
        attempts["n"] += 1
        if attempts["n"] <= 2:
            raise urllib.error.HTTPError(req.full_url, 429, "rate", {"Retry-After": "1"}, None)
        return _Resp()

    monkeypatch.setattr(report_run.urllib.request, "urlopen", _urlopen)
    out = report_run._post_message("https://x.example", {}, {}, "gemini-2.5-flash-lite")

    assert "_state" not in out, out
    assert attempts["n"] == 3
    assert slept == [1.0, 1.0], "Retry-After를 따른다"


def test_client_error_does_not_retry(monkeypatch):
    monkeypatch.setattr(report_run.time, "sleep", lambda s: pytest.fail("4xx는 재시도하지 않는다"))
    calls = {"n": 0}

    def _urlopen(req, timeout=0):
        calls["n"] += 1
        raise urllib.error.HTTPError(req.full_url, 400, "bad", {}, None)

    monkeypatch.setattr(report_run.urllib.request, "urlopen", _urlopen)
    assert report_run._post_message("https://x.example", {}, {}, "m") == {"_state": "http_400"}
    assert calls["n"] == 1


# --- 파티션 지표 방출 (S15P21E103-210, SC-003 분모) ---


def _emitted(monkeypatch):
    """`metrics.emit` 호출을 가로채 (job, values, labels)로 기록한다."""
    calls = []
    from common import metrics

    monkeypatch.setattr(metrics, "emit", lambda job, values, labels=None: calls.append(
        (job, values, labels)
    ) or "log")
    return calls


def test_partition_metrics_carry_country_and_date(monkeypatch):
    calls = _emitted(monkeypatch)
    report_run._emit_partition("kr", "2026-09-09", titled=14, transport=0, invalid=1, requested=15)
    job, values, labels = calls[0]
    assert job == "report-generate"
    assert labels == {"country": "kr", "date": "2026-09-09"}
    # 크레딧이지 호출 수가 아니다 — flash-lite 단가 2 (`backfill.guards`, 2026-09-18)
    assert values["pipeline_llm_credits"] == 30.0


def test_evidence_pass_ratio_excludes_transport_failures(monkeypatch):
    # 분모는 "검증까지 간 응답 수" — 전송 실패 5건은 검증할 대상이 없어 빠진다.
    # 20건 요청 중 붙음 14 · 검증실패 1 · 전송실패 5 → 14/15이지 14/20이 아니다.
    calls = _emitted(monkeypatch)
    report_run._emit_partition("kr", "2026-09-09", titled=14, transport=5, invalid=1, requested=20)
    _job, values, _labels = calls[0]
    assert values["pipeline_llm_evidence_pass_ratio"] == 14 / 15


def test_no_ratio_when_nothing_reached_validation(monkeypatch):
    # 전량 전송 실패면 비율을 내지 않는다 — 0으로 밀면 모델이 ID를 지어낸 것처럼 읽힌다
    calls = _emitted(monkeypatch)
    report_run._emit_partition("jp", "2026-09-09", titled=0, transport=3, invalid=0, requested=3)
    _job, values, _labels = calls[0]
    assert "pipeline_llm_evidence_pass_ratio" not in values
    assert values["pipeline_llm_credits"] == 6.0


def test_credits_metric_uses_the_shared_rate_table(monkeypatch):
    """단가를 여기에 따로 적어 두면 표가 두 벌이 되어 한쪽만 고치게 된다.

    실제로 `guards`의 단가를 2로 바로잡은 뒤에도 이 지표만 호출 수를 그대로 밀어
    절반을 보고했다(2026-09-18). 표는 `backfill.guards` 한 곳이다.
    """
    from backfill import guards

    calls = _emitted(monkeypatch)
    report_run._emit_partition("us", "2026-09-14", titled=3, transport=0, invalid=1, requested=4)
    _job, values, _labels = calls[0]
    _model, rate = guards.credits_for(report_run.LLM_MODEL)
    assert values["pipeline_llm_credits"] == 4 * rate
