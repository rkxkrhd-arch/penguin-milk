"""HDBSCAN 군집 선택 방식 (FR-007, S15P21E103-222).

2026-09-11 새벽 배치에서 kr 131건 중 **91건이 한 군집**이 되고 토픽이 2건만 나왔다.
기본값 `eom`은 크고 안정적인 군집 하나를 고르는데, 이 데이터는 임베딩 공간이 좁아
(기사 쌍 코사인 평균 0.80) 파티션 전체가 하나의 고밀도 덩어리로 보인다.

이 파일이 지키는 것은 **파라미터가 실제로 HDBSCAN까지 간다**는 것이다. 조용히 빠지면
기본값 `eom`으로 돌아가는데 그 차이는 로그에도 지표에도 안 나타난다 — 군집이 좀 적게
나올 뿐이다. 이 프로젝트가 반복해서 맞은 실패 유형이라 인자 전달 자체를 고정한다.
"""

import sys
import types

import pytest

from batch import cluster as clustering
from common import config


class _Recorder:
    """HDBSCAN 자리에 끼워 넣어 생성 인자를 기록한다."""

    seen: dict = {}

    def __init__(self, **kwargs):
        _Recorder.seen = kwargs

    def fit_predict(self, matrix):
        # 앞 셋을 한 군집, 나머지는 노이즈로 — 군집 결과 자체는 여기 관심이 아니다
        return [0 if i < 3 else -1 for i in range(len(matrix))]


@pytest.fixture
def recorder(monkeypatch):
    fake = types.ModuleType("sklearn.cluster")
    fake.HDBSCAN = _Recorder
    monkeypatch.setitem(sys.modules, "sklearn.cluster", fake)
    _Recorder.seen = {}
    return _Recorder


def _vectors(n: int) -> list[list[float]]:
    return [[1.0 if i == j % 4 else 0.0 for i in range(4)] for j in range(n)]


def test_selection_method_reaches_hdbscan(recorder):
    clustering.cluster_partition([f"k{i}" for i in range(8)], _vectors(8))
    assert recorder.seen["cluster_selection_method"] == config.CLUSTER_SELECTION_METHOD
    assert recorder.seen["min_cluster_size"] == config.MIN_CLUSTER_SIZE


def test_default_is_leaf():
    """기본값이 곧 결정이다 — 실측 여섯 파티션의 근거는 `config.py` 주석에 있다."""
    assert config.CLUSTER_SELECTION_METHOD == "leaf"


def test_method_is_overridable(monkeypatch, recorder):
    """되돌릴 손잡이를 남겨 둔다 — 노이즈가 70%를 넘기 시작하면 다시 본다."""
    monkeypatch.setattr(config, "CLUSTER_SELECTION_METHOD", "eom")
    clustering.cluster_partition([f"k{i}" for i in range(8)], _vectors(8))
    assert recorder.seen["cluster_selection_method"] == "eom"


def test_copy_is_still_true(recorder):
    """입력 행렬을 제자리에서 고치지 않는다(sklearn 1.10 기본값 변경 예고)."""
    clustering.cluster_partition([f"k{i}" for i in range(8)], _vectors(8))
    assert recorder.seen["copy"] is True
