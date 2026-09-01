"""문서 군집화 + 후병합 (T029, FR-007·014).

군집 수를 미리 모른다는 것이 핵심 제약이라 HDBSCAN(sklearn 내장, research R2)을 쓴다.
노이즈 문서는 **버린다** — 억지로 토픽에 넣지 않는다.
군집화는 파티션(국가×날짜) 안에서 독립이라 O(n²)가 문제되지 않는다(파티션당 200~600건).
"""

from collections.abc import Sequence

from common import config
from common.cluster_id import cluster_id


def _centroid(vectors: Sequence[Sequence[float]]) -> list[float]:
    dim = len(vectors[0])
    sums = [0.0] * dim
    for v in vectors:
        for i, x in enumerate(v):
            sums[i] += x
    norm = sum(s * s for s in sums) ** 0.5 or 1.0
    return [s / norm for s in sums]


def _cosine(a: Sequence[float], b: Sequence[float]) -> float:
    return sum(x * y for x, y in zip(a, b, strict=True))


def merge_close_clusters(
    groups: list[list[int]],
    embeddings: Sequence[Sequence[float]],
) -> list[list[int]]:
    """중심이 매우 가까운 군집을 합친다 — 같은 날 같은 나라에서 같은 사건이 둘로
    쪼개지는 것을 줄인다(FR-007). 인자가 한 파티션의 군집들이므로 날짜·국가가 다른
    토픽은 애초에 후보가 아니다.

    임계 MERGE_SIM_THRESHOLD 이상이면 병합하며, 전이적으로 묶인다(A~B, B~C면 A·B·C 하나).
    입력 순서와 무관하게 같은 결과를 낸다(FR-028).
    """
    ordered = sorted((sorted(g) for g in groups), key=lambda g: g[0])
    centroids = [_centroid([embeddings[i] for i in g]) for g in ordered]

    parent = list(range(len(ordered)))

    def find(x: int) -> int:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    for i in range(len(ordered)):
        for j in range(i + 1, len(ordered)):
            if _cosine(centroids[i], centroids[j]) >= config.MERGE_SIM_THRESHOLD:
                ri, rj = find(i), find(j)
                if ri != rj:
                    parent[max(ri, rj)] = min(ri, rj)

    buckets: dict[int, list[int]] = {}
    for idx, group in enumerate(ordered):
        buckets.setdefault(find(idx), []).extend(group)
    return [sorted(members) for _, members in sorted(buckets.items())]


def cluster_partition(
    article_keys: Sequence[str],
    embeddings: Sequence[Sequence[float]],
) -> list[tuple[str, list[str]]]:
    """파티션 하나를 군집화 → [(cluster_id, [article_key])]. 노이즈는 버린다.

    임베딩은 L2 정규화된 것을 전제한다(코사인 ≡ 유클리드 단조 — research R2).
    cluster_id는 **후병합까지 끝난 최종 구성**에서 도출한다(R7).
    """
    if len(article_keys) < config.MIN_CLUSTER_SIZE:
        return []  # 파티션이 최소 군집 크기 미만이면 토픽 0건 — 억지로 만들지 않는다

    from sklearn.cluster import HDBSCAN

    labels = HDBSCAN(min_cluster_size=config.MIN_CLUSTER_SIZE).fit_predict(embeddings)

    groups: dict[int, list[int]] = {}
    for idx, label in enumerate(labels):
        if label == -1:
            continue  # 노이즈 — 버린다(FR-007)
        groups.setdefault(int(label), []).append(idx)
    if not groups:
        return []

    merged = merge_close_clusters(list(groups.values()), embeddings)
    return [(cluster_id([article_keys[i] for i in g]), [article_keys[i] for i in g])
            for g in merged]
