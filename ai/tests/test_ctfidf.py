"""T022 — c-TF-IDF 대표 키워드 + 후병합 (FR-007·008).

IDF는 같은 파티션 안의 군집들 기준. 상위 TOP_KEYWORDS개.
후병합은 군집 중심 코사인 유사도 ≥ MERGE_SIM_THRESHOLD — 파티션 안에서만 돈다.
"""

import math

from batch.cluster import merge_close_clusters
from batch.rep_keywords import _subsumes, top_keywords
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


# --- 서로 포함하는 말은 하나만 (S15P21E103-183) ---


def _observed_baseball_cluster() -> list[list[str]]:
    """2026-09-09 토픽 레포트에서 관측된 여덟 키워드가 그대로 나오는 군집.

    유니그램과 그것을 품은 바이그램이 같은 기사에서 같은 횟수로 세어져 함께 오른다.
    다른 군집은 IDF를 위해 있다.
    """
    baseball = (
        ["타이거즈", "대구", "라이온즈", "삼성 라이온즈", "감독",
         "대구 삼성라이온즈파크", "삼성라이온즈파크", "자리", "경기", "승리", "관중", "연승"] * 3
    )
    return [baseball, ["반도체", "hbm"], ["유가", "opec"]]


def test_a_term_contained_in_another_is_not_picked_twice():
    """**이 단언이 그 결함을 지킨다.** 관측된 군집에서 겹치는 쌍이 하나도 남지 않아야 한다."""
    terms = [t for t, _ in top_keywords(_observed_baseball_cluster())[0]]

    for a in terms:
        for b in terms:
            assert not _subsumes(a, b), f"{a!r}가 {b!r}의 어절에 들어 있다"
    assert "삼성 라이온즈" not in terms or "라이온즈" not in terms
    assert "대구 삼성라이온즈파크" not in terms or "삼성라이온즈파크" not in terms
    assert len(terms) == config.TOP_KEYWORDS, "건너뛴 자리는 다음 순위가 채운다"


def test_containment_is_by_word_so_different_targets_survive():
    """**어절 단위다** (코드리뷰 2026-09-09). 붙여 쓴 말은 다른 대상이라 남는다.

    처음에 한국어를 부분 문자열로 봐서 `삼성`이 `삼성전자`를 지웠다. 구장(`삼성라이온즈파크`)과
    구단(`라이온즈`)도 다른 대상이다.
    """
    tops = top_keywords([["삼성", "삼성", "삼성전자", "삼성전자", "금리", "기준금리"], ["x"]])
    assert {t for t, _ in tops[0]} == {"삼성", "삼성전자", "금리", "기준금리"}

    tops = top_keywords([["라이온즈", "삼성라이온즈파크"], ["x"]])
    assert {t for t, _ in tops[0]} == {"라이온즈", "삼성라이온즈파크"}


def test_mixed_script_terms_follow_the_word_rule_too():
    """**이 반례가 1회차 리뷰의 Hard였다.** `rate`는 `corporate 실적`에 들어 있지 않다.

    문자 체계로 규칙을 갈랐을 때 한쪽에 한국어가 있으면 라틴까지 부분 문자열로 봤다.
    """
    tops = top_keywords([["rate", "rate", "corporate 실적", "corporate 실적"], ["x"]])
    assert {t for t, _ in tops[0]} == {"rate", "corporate 실적"}

    # 어절로는 들어 있다
    tops = top_keywords([["금리 rate"] * 3 + ["rate"] * 2, ["x"]])
    assert [t for t, _ in tops[0]] == ["금리 rate"]


def test_case_and_spacing_do_not_hide_containment():
    """개체명과 정규화 대표어는 소문자·단일 공백이 아닐 수 있다 (코드리뷰 2026-09-09)."""
    tops = top_keywords([["Interest  Rate"] * 3 + ["rate"] * 2, ["x"]])
    assert [t for t, _ in tops[0]] == ["Interest  Rate"]


def test_spelling_variants_of_the_same_term_take_one_slot():
    """접으면 같은 표기는 하나만 남는다 (코드리뷰 2회차). 어절 수가 같아 포함 관계는 아니다."""
    tops = top_keywords([["Interest  Rate"] * 3 + ["interest rate"] * 2 + ["RATE", "rate"], ["x"]])
    assert [t for t, _ in tops[0]] == ["Interest  Rate"]


def test_blank_candidates_never_take_a_slot():
    """빈 문자열·공백만인 후보는 어디에도 겹치지 않아 자리를 차지했다 (코드리뷰 2회차).

    이번 변경이 만든 것이 아니라 기존부터 있던 구멍이다."""
    tops = top_keywords([["", "   ", "반도체", "\t"], ["x"]])
    assert [t for t, _ in tops[0]] == ["반도체"]


def test_non_contiguous_words_are_not_containment():
    """`a b`는 `a x b`에 들어 있지 않다 — 어절이 **이어서** 들어 있어야 포함이다."""
    tops = top_keywords([["금리 인상", "금리 추가 인상"], ["x"]])
    assert {t for t, _ in tops[0]} == {"금리 인상", "금리 추가 인상"}


def test_the_higher_weighted_side_survives():
    """가중이 높은 쪽이 남는다 — 어느 쪽이 좋은 검색어인지는 여기서 정하지 않는다."""
    # 바이그램이 더 자주 세어진 군집 → 바이그램이 남고 유니그램이 빠진다
    tops = top_keywords([["삼성 라이온즈"] * 5 + ["라이온즈"] * 2, ["다른"]])
    assert [t for t, _ in tops[0]] == ["삼성 라이온즈"]

    # 반대면 반대
    tops = top_keywords([["라이온즈"] * 5 + ["삼성 라이온즈"] * 2, ["다른"]])
    assert [t for t, _ in tops[0]] == ["라이온즈"]


def test_latin_containment_is_by_word_not_by_substring():
    """`rate`는 `corporate`에 들어 있지 않다 — `_text_matcher`와 같은 판단.

    라틴 문자에서 부분 문자열로 보면 무관한 말이 서로를 지운다.
    """
    tops = top_keywords([["rate", "rate", "corporate", "corporate"], ["x"]])
    assert {t for t, _ in tops[0]} == {"rate", "corporate"}

    # 어절 단위로는 들어 있다 — 바이그램이 유니그램을 품는다
    tops = top_keywords([["interest rate"] * 3 + ["rate"] * 2, ["x"]])
    assert [t for t, _ in tops[0]] == ["interest rate"]


def test_unrelated_terms_keep_their_order_and_weights():
    """겹치지 않는 말들은 순서와 가중까지 예전 그대로다 (코드리뷰 2026-09-09: 집합만 비교하면
    순서가 뒤집혀도 통과한다)."""
    cluster = ["반도체"] * 4 + ["관세"] * 3 + ["환율"] * 2 + ["금리"]
    tops = top_keywords([cluster, ["x"]])[0]

    assert [t for t, _ in tops] == ["반도체", "관세", "환율", "금리"]
    idf = math.log(2 / 1)
    assert [w for _, w in tops] == [4 * idf, 3 * idf, 2 * idf, 1 * idf]


def test_tie_break_does_not_depend_on_input_order():
    """FR-028 — 동점인 포함 관계 후보의 입력 순서를 바꿔도 같은 말이 남는다."""
    a = top_keywords([["라이온즈", "삼성 라이온즈", "타이거즈"], ["x"]])[0]
    b = top_keywords([["삼성 라이온즈", "타이거즈", "라이온즈"], ["x"]])[0]

    assert a == b
    assert [t for t, _ in a] == ["라이온즈", "타이거즈"]  # 동점은 사전순 — 짧은 접두어가 먼저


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
