"""T022 — c-TF-IDF 대표 키워드 + 후병합 (FR-007·008).

IDF는 같은 파티션 안의 군집들 기준. 상위 TOP_KEYWORDS개.
후병합은 군집 중심 코사인 유사도 ≥ MERGE_SIM_THRESHOLD — 파티션 안에서만 돈다.
"""

from batch.cluster import merge_close_clusters
from batch.rep_keywords import top_keywords
from common import config


def test_partition_internal_idf_suppresses_common_term():
    # 모든 군집에 나오는 단어는 한 군집에만 나오는 단어보다 아래로 간다 (같은 tf)
    clusters = [
        ["반도체", "hbm", "반도체"],
        ["반도체", "관세"],
        ["반도체", "유가"],
    ]
    # 군집 0에서 tf가 같은 두 단어라면 전용어가 위다
    clusters2 = [["a", "unique"], ["a", "x"], ["a", "y"]]
    t2 = dict(top_keywords(clusters2)[0])
    assert t2["unique"] > t2["a"]
    # tf가 2배여도(반도체) 3군집 공통이면 전용어(hbm)가 이긴다 — 업종어 억제 (arch §3)
    c0 = dict(top_keywords(clusters)[0])
    assert c0["hbm"] > c0["반도체"]


def test_top_n_limit():
    terms = [f"kw{i}" for i in range(20)]
    tops = top_keywords([terms, ["other"]])
    assert len(tops[0]) == config.TOP_KEYWORDS


def test_weights_sorted_desc():
    tops = top_keywords([["b", "b", "b", "c"], ["c", "d"]])
    weights = [w for _, w in tops[0]]
    assert weights == sorted(weights, reverse=True)


def test_idf_is_per_partition():
    # 다른 파티션의 군집은 IDF에 안 들어간다 — 호출 단위가 파티션이다.
    # 'shared'가 파티션 A 안에서는 전용어 → 높은 순위 유지 (다른 파티션에 흔해도 무관)
    partition_a = [["shared", "topicword"], ["other1"], ["other2"]]
    partition_b = [["shared"], ["shared"], ["shared"]]
    rank_a = [t for t, _ in top_keywords(partition_a)[0]]
    assert rank_a[0] in ("shared", "topicword")  # A 안에서는 억눌리지 않는다
    top_keywords(partition_b)  # B를 따로 돌려도
    rank_a2 = [t for t, _ in top_keywords(partition_a)[0]]
    assert rank_a == rank_a2  # A 결과 불변 — 파티션 간 상태 공유 없음


# --- 후병합 ---


def _unit(x, y):
    n = (x * x + y * y) ** 0.5
    return [x / n, y / n]


def test_merge_very_close_centroids():
    # 군집 0·1은 거의 같은 방향, 군집 2는 직교 — 0·1만 병합
    embeddings = [
        _unit(1.0, 0.0), _unit(1.0, 0.01),      # 군집 0
        _unit(1.0, 0.02), _unit(1.0, 0.03),      # 군집 1 (0과 cos ≈ 1)
        _unit(0.0, 1.0), _unit(0.01, 1.0),       # 군집 2
    ]
    groups = [[0, 1], [2, 3], [4, 5]]
    merged = merge_close_clusters(groups, embeddings)
    merged_sets = sorted(sorted(g) for g in merged)
    assert merged_sets == [[0, 1, 2, 3], [4, 5]]


def test_no_merge_below_threshold():
    embeddings = [_unit(1.0, 0.0), _unit(1.0, 0.0), _unit(0.6, 0.8), _unit(0.6, 0.8)]
    groups = [[0, 1], [2, 3]]  # cos = 0.6 < 0.95
    merged = merge_close_clusters(groups, embeddings)
    assert len(merged) == 2


def test_merge_is_deterministic():
    embeddings = [_unit(1.0, 0.0), _unit(1.0, 0.01), _unit(1.0, 0.02), _unit(0.0, 1.0)]
    groups = [[0], [1], [2], [3]]
    a = merge_close_clusters(groups, embeddings)
    b = merge_close_clusters(list(reversed(groups)), embeddings)
    assert sorted(sorted(g) for g in a) == sorted(sorted(g) for g in b)


def test_different_partitions_never_merged():
    # 병합은 파티션 안에서만 — 함수는 한 파티션의 군집만 받는다.
    # 두 파티션을 따로 돌리면 서로의 군집은 후보조차 아니다.
    emb_kr = [_unit(1.0, 0.0), _unit(1.0, 0.01)]
    emb_us = [_unit(1.0, 0.0), _unit(1.0, 0.01)]
    merged_kr = merge_close_clusters([[0], [1]], emb_kr)
    merged_us = merge_close_clusters([[0], [1]], emb_us)
    assert len(merged_kr) == 1 and len(merged_us) == 1  # 각자 안에서만 병합됐다
