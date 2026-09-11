"""문서 군집화 (T029, FR-007·014).

실제 군집화(HDBSCAN)는 numpy·scikit-learn이 필요해 이 함수만 지연 임포트한다 —
단위 테스트는 순수 파이썬인 `merge_close_clusters`만 검증한다(가짜 임베딩 주입).
"""

import math

from common import config
from common.cluster_id import cluster_id


def _cosine(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b, strict=True))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    if na == 0.0 or nb == 0.0:
        return 0.0
    return dot / (na * nb)


def _centroid(indices: list[int], embeddings: list[list[float]]) -> list[float]:
    vecs = [embeddings[i] for i in indices]
    dim = len(vecs[0])
    return [sum(v[d] for v in vecs) / len(vecs) for d in range(dim)]


def merge_close_clusters(
    groups: list[list[int]], embeddings: list[list[float]]
) -> list[list[int]]:
    """중심 코사인 유사도 ≥ MERGE_SIM_THRESHOLD인 군집을 합친다(파티션 안에서만 호출).

    groups: 군집별 문서 인덱스 리스트. 순서 무관 — 같은 입력이면 병합 결과가 같다(FR-028).
    """
    n = len(groups)
    parent = list(range(n))

    def find(x: int) -> int:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a: int, b: int) -> None:
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[max(ra, rb)] = min(ra, rb)

    centroids = [_centroid(g, embeddings) for g in groups]
    for i in range(n):
        for j in range(i + 1, n):
            if _cosine(centroids[i], centroids[j]) >= config.MERGE_SIM_THRESHOLD:
                union(i, j)

    buckets: dict[int, list[int]] = {}
    for i, group in enumerate(groups):
        buckets.setdefault(find(i), []).extend(group)
    return list(buckets.values())


def cluster_partition(
    article_keys: list[str], embeddings: list[list[float]]
) -> list[tuple[str, list[str]]]:
    """파티션 하나의 임베딩 → 최종 군집 [(cluster_id, article_keys), ...].

    노이즈로 버려진 문서 수는 반환하지 않는다 — 호출자가
    `len(전체 기사) - sum(각 군집 크기)`로 셀 수 있다(멤버십만 진실).
    L2 정규화 + sklearn HDBSCAN(min_cluster_size=MIN_CLUSTER_SIZE) → 후병합 → cluster_id(R7).
    numpy·scikit-learn 지연 임포트 — 실제 임베딩이 있는 통합 실행에서만 돈다.
    """
    import numpy as np
    from sklearn.cluster import HDBSCAN
    from sklearn.preprocessing import normalize

    # 기사가 `MIN_CLUSTER_SIZE`보다 적으면 군집이 나올 수 없다 — 전부 노이즈다.
    # HDBSCAN에 넘기면 표본 1개에서 죽는다("n_samples=1 while HDBSCAN requires more than
    # one sample"). 2026-09-09 일일 배치가 jp 기사 1건에서 그렇게 멈췄고, `set -e`인
    # 새벽 체인이 거기서 끊겨 de와 제목 생성이 통째로 안 돌았다. jp·cn은 하루 유입이
    # 한 자릿수인 날이 흔하므로 예외가 아니라 정상 경로로 다뤄야 한다.
    if len(article_keys) < config.MIN_CLUSTER_SIZE:
        return []

    matrix = normalize(np.asarray(embeddings, dtype="float32"))
    # copy=True — 입력 행렬을 제자리에서 고치지 않는다(sklearn 1.10 기본값 변경 예고)
    labels = HDBSCAN(
        min_cluster_size=config.MIN_CLUSTER_SIZE,
        cluster_selection_method=config.CLUSTER_SELECTION_METHOD,
        copy=True,
    ).fit_predict(matrix)

    groups: dict[int, list[int]] = {}
    for idx, label in enumerate(labels):
        if label == -1:
            continue  # 노이즈 — 억지로 넣지 않는다(FR-007)
        groups.setdefault(int(label), []).append(idx)

    merged = merge_close_clusters(list(groups.values()), matrix.tolist())
    result = []
    for group in merged:
        keys = [article_keys[i] for i in group]
        result.append((make_cluster_id(keys), keys))
    return result


def make_cluster_id(article_keys: list[str]) -> str:
    """후병합까지 끝난 최종 구성으로 cluster_id를 낸다(R7)."""
    return cluster_id(article_keys)
