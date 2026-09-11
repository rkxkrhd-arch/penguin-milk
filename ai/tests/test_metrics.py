"""T004 자체 검증 — 메트릭 이름 계약과 방출 폴백."""

import json

import pytest

from common import metrics


def test_metric_names_match_datamodel():
    # data-model.md §4의 이름이 전부 상수로 존재하고 중복이 없다
    # §4 표 14행 — 소요·비용 행이 메트릭 2개라 상수는 15
    # (T048 결정 A에서 수집 관련성 통과율 추가, GMS 전환에서 캐시 적중 제거,
    #  S15P21E103-222에서 게이트 판정별 기사 수 추가)
    assert len(metrics.ALL_METRICS) == 15
    assert metrics.INGEST_RELEVANCE_RATIO in metrics.ALL_METRICS
    assert metrics.INGEST_GATE_ARTICLES in metrics.ALL_METRICS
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
# ── 카디널리티 (S15P21E103-222) ────────────────────────────────────────────


def _pushed(monkeypatch, **kwargs) -> set:
    """pushgateway 경로에서 실제로 만들어진 시계열을 (이름, 라벨) 집합으로 돌려준다.

    push를 가로채는 이유는 시계열이 몇 개 생기는지가 이 함수의 관심사이고, 그건
    레지스트리에 무엇이 담겼는지로 결정되기 때문이다.
    """
    import prometheus_client

    from common import config

    captured: dict[str, set] = {}

    # grouping_key까지 받는다 — `emit`이 국가별로 push 그룹을 가르기 때문이다
    # (S15P21E103-210). 서명을 좁게 잡으면 여기서만 TypeError가 난다.
    def fake_push(url, job, registry, grouping_key=None):
        captured["group"] = grouping_key
        captured["series"] = {
            (sample.name, tuple(sorted(sample.labels.items())))
            for metric in registry.collect()
            for sample in metric.samples
        }

    monkeypatch.setattr(prometheus_client, "push_to_gateway", fake_push)
    monkeypatch.setattr(config, "PUSHGATEWAY_URL", "http://pushgateway:9091")
    assert metrics.emit("collector-rss", **kwargs) == "pushgateway"
    return captured["series"]


def test_by_reason_keeps_the_series_set_flat_across_runs(monkeypatch):
    """건수가 달라져도 시계열 집합은 그대로여야 한다.

    예전에는 건수를 라벨 값으로 실어 push마다 새 시계열이 생겼다 — 7일에 1,030개.
    이 테스트가 그 회귀를 잡는다.
    """
    first = _pushed(
        monkeypatch,
        values={metrics.INGEST_RELEVANCE_RATIO: 0.2387},
        labels={"source": "rss"},
        by_reason={metrics.INGEST_GATE_ARTICLES: {"direct": 47, "macro": 70, "none": 373}},
    )
    second = _pushed(
        monkeypatch,
        values={metrics.INGEST_RELEVANCE_RATIO: 0.3110},
        labels={"source": "rss"},
        by_reason={metrics.INGEST_GATE_ARTICLES: {"direct": 12, "macro": 9, "none": 88}},
    )

    assert first == second, "건수가 바뀌었을 뿐인데 시계열이 달라졌다 — 라벨에 숫자가 들어갔다"
    assert first == {
        (metrics.INGEST_RELEVANCE_RATIO, (("source", "rss"),)),
        (metrics.INGEST_GATE_ARTICLES, (("reason", "direct"), ("source", "rss"))),
        (metrics.INGEST_GATE_ARTICLES, (("reason", "macro"), ("source", "rss"))),
        (metrics.INGEST_GATE_ARTICLES, (("reason", "none"), ("source", "rss"))),
    }
    # 라벨 값에 숫자가 하나도 없어야 한다 — 이게 폭발의 유일한 원인이었다
    for _name, labels in first:
        for key, value in labels:
            assert not value.isdigit(), f"라벨 {key}={value} 가 숫자다"


def test_by_reason_rejects_unknown_metric_and_reason_collision(monkeypatch):
    # match를 붙여 어떤 이유로 막혔는지까지 못 박는다 — `by_reason`만 든 호출은
    # 게이지를 실제로 싣기 때문에 "값 없는 방출"로 걸려서는 안 된다
    with pytest.raises(ValueError, match="등록되지 않은 메트릭"):
        metrics.emit("test-job", {}, by_reason={"pipeline_made_up": {"direct": 1}})
    with pytest.raises(ValueError, match="`reason`은"):
        metrics.emit(
            "test-job",
            {},
            {"reason": "direct"},
            by_reason={metrics.INGEST_GATE_ARTICLES: {"macro": 1}},
        )


def test_by_reason_reaches_the_log_fallback(capsys):
    # 잡 이름은 이 테스트 전용으로 둔다 — `setup_logging`이 잡별로 핸들러를 캐시하고
    # 그 핸들러는 만들어진 시점의 stdout에 묶이므로, 다른 테스트가 먼저 쓴 잡 이름을
    # 재사용하면 capsys가 출력을 못 잡는다.
    path = metrics.emit(
        "test-by-reason-job",
        {metrics.INGEST_RELEVANCE_RATIO: 0.0178},
        {"source": "gdelt"},
        by_reason={metrics.INGEST_GATE_ARTICLES: {"theme": 654, "none": 390}},
    )
    assert path == "log"
    payload = json.loads(capsys.readouterr().out.strip().splitlines()[-1])
    assert payload["by_reason"][metrics.INGEST_GATE_ARTICLES]["theme"] == 654
    assert payload["labels"] == {"source": "gdelt"}
