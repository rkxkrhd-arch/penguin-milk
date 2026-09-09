"""T004 자체 검증 — 메트릭 이름 계약과 방출 폴백."""

import json

import pytest

from common import metrics


def test_metric_names_match_datamodel():
    # data-model.md §4의 이름이 전부 상수로 존재하고 중복이 없다
    # §4 표 13행 — 소요·비용 행이 메트릭 2개라 상수는 14
    # (T048 결정 A에서 수집 관련성 통과율 추가, GMS 전환에서 캐시 적중 제거)
    assert len(metrics.ALL_METRICS) == 14
    assert metrics.INGEST_RELEVANCE_RATIO in metrics.ALL_METRICS
    assert metrics.LLM_CREDITS in metrics.ALL_METRICS
    # 캐싱이 GMS 경유에서 동작하지 않아 지표를 뺐다 — 되살리려면 §4부터
    assert not hasattr(metrics, "LLM_CACHE_READ_TOKENS")
    assert len(set(metrics.ALL_METRICS)) == len(metrics.ALL_METRICS)
    assert all(n.startswith("pipeline_") for n in metrics.ALL_METRICS)


def test_emit_falls_back_to_log_without_gateway(capsys):
    path = metrics.emit("test-job", {metrics.CLUSTER_NOISE_RATIO: 0.12}, {"country": "KR"})
    assert path == "log"
    line = capsys.readouterr().out.strip().splitlines()[-1]
    payload = json.loads(line)
    assert payload["metrics"][metrics.CLUSTER_NOISE_RATIO] == 0.12
    assert payload["labels"]["country"] == "KR"


def test_emit_rejects_unknown_metric():
    with pytest.raises(ValueError):
        metrics.emit("test-job", {"pipeline_made_up": 1.0})


def test_emit_rejects_empty_values():
    """빈 레지스트리 push는 방출이 아니라 그 job의 지표를 지우는 동작이다.

    2026-09-09 pushgateway의 report-generate 그룹에 `push_time_seconds`만 남아 있었다
    (S15P21E103-210). 값 없이 라벨만 넘기던 호출이 매 배치 그룹을 비웠다.
    """
    with pytest.raises(ValueError, match="값 없는 방출"):
        metrics.emit("test-job", {}, {"requests": "12"})


def test_group_key_splits_by_country():
    # 그룹 키가 없으면 5개국이 한 그룹을 놓고 다투어 마지막 국가만 남는다
    assert metrics._group_key({"country": "kr", "date": "2026-09-09"}) == {"country": "kr"}


def test_group_key_omits_date_and_missing_country():
    # 날짜로 가르면 만료되지 않는 그룹이 하루 다섯 개씩 쌓인다 — 라벨로만 남긴다
    assert "date" not in metrics._group_key({"country": "kr", "date": "2026-09-09"})
    assert metrics._group_key({"from": "2026-06-17", "to": "2026-07-03"}) == {}
    assert metrics._group_key(None) == {}
