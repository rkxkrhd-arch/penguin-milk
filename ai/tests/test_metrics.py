"""T004 자체 검증 — 메트릭 이름 계약과 방출 폴백."""

import json

import pytest

from common import metrics


def test_metric_names_match_datamodel():
    # data-model.md §4의 이름이 전부 상수로 존재하고 중복이 없다
    # §4 표 14행 — 소요·비용 행이 메트릭 2개라 상수는 15
    # (수집 관련성 통과율은 T048 결정 A에서 추가)
    assert len(metrics.ALL_METRICS) == 15
    assert metrics.INGEST_RELEVANCE_RATIO in metrics.ALL_METRICS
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
