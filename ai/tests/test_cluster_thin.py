"""얇은 파티션에서 군집화가 죽지 않는다 (FR-007).

`cluster_partition`이 표본 1개를 HDBSCAN에 넘겨 ValueError로 죽었다 —
"n_samples=1 while HDBSCAN requires more than one sample". 2026-09-09 일일 배치가
jp 기사 1건에서 그렇게 멈췄고, `set -e`인 새벽 체인이 거기서 끊겨 de와 제목 생성이
통째로 안 돌았다.

`MIN_CLUSTER_SIZE`(기본 3)보다 적은 기사로는 군집이 나올 수 없으므로 결과는 빈 목록이다.
이 테스트는 sklearn 없이 돌 수 있는 경계만 본다 — 그 아래는 실제 임베딩이 필요하다.
"""

from batch import cluster
from common import config


def _keys(n: int) -> list[str]:
    return [f"https://a.example/{i}" for i in range(n)]


def _emb(n: int, dim: int = 4) -> list[list[float]]:
    return [[float(i + 1)] * dim for i in range(n)]


def test_empty_partition_returns_empty():
    assert cluster.cluster_partition([], []) == []


def test_single_article_does_not_raise():
    """예전에는 여기서 ValueError가 났다."""
    assert cluster.cluster_partition(_keys(1), _emb(1)) == []


def test_below_min_cluster_size_returns_empty():
    for n in range(1, config.MIN_CLUSTER_SIZE):
        assert cluster.cluster_partition(_keys(n), _emb(n)) == [], f"기사 {n}건"


def test_guard_does_not_swallow_clusterable_partitions(monkeypatch):
    """가드가 `MIN_CLUSTER_SIZE` 이상까지 삼키면 토픽이 통째로 사라진다.
    그 경계에서는 실제 군집화로 넘어가야 한다 — 여기서는 HDBSCAN을 가로채 확인만 한다."""
    n = config.MIN_CLUSTER_SIZE
    called = []

    class _FakeHDBSCAN:
        def __init__(self, **kwargs):
            called.append(kwargs)

        def fit_predict(self, matrix):
            return [-1] * len(matrix)  # 전부 노이즈 — 반환은 빈 목록이지만 호출은 일어난다

    import sklearn.cluster

    monkeypatch.setattr(sklearn.cluster, "HDBSCAN", _FakeHDBSCAN)
    cluster.cluster_partition(_keys(n), _emb(n))
    assert called, f"기사 {n}건(MIN_CLUSTER_SIZE)은 군집화로 넘어가야 한다"
