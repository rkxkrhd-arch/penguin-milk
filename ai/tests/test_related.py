"""키워드 공출현 전역 재계산 (T032 잔여, FR-012). 네트워크·DB 없음.

`compute_keyword_related`는 T032에서 구현됐지만 **어디서도 호출되지 않았다** —
2026-09-03 관통 검증에서 `keyword_related`가 0행으로 남아 드러났다. 이 파일은 배선이
다시 끊기는 것과 다중 업종 중복 집계를 막는다.
"""

from batch.persist import compute_keyword_related
from batch.related import load_topic_keywords


class FakeCursor:
    """`SELECT t.cluster_id, tk.keyword_id, tk.weight ...` 응답 대역."""

    def __init__(self, rows):
        self._rows = rows

    def execute(self, sql, params=None):
        assert "topic_keyword" in sql and "cluster_id" in sql
        self._sql = sql

    def fetchall(self):
        return self._rows


def test_multi_industry_cluster_counted_once():
    """다중 업종 토픽은 `topic`에 행이 여러 개지만 같은 군집이다. `topic_id`로 묶으면
    키워드 쌍이 업종 수만큼 과대평가된다 — `cluster_id`로 묶어야 한다."""
    rows = [
        ("clusterA", 1, 0.9), ("clusterA", 2, 0.8),   # semiconductor 행
        ("clusterA", 1, 0.9), ("clusterA", 2, 0.8),   # auto 행 — 같은 군집
        ("clusterB", 1, 0.7), ("clusterB", 3, 0.6),
    ]
    got = load_topic_keywords(FakeCursor(rows))
    assert len(got) == 2, "군집 2개여야 한다 (topic 행 수가 아니라)"
    assert sorted(dict(got[0])) == [1, 2]
    assert sorted(dict(got[1])) == [1, 3]


def test_weight_is_float():
    """DB는 NUMERIC을 Decimal로 준다 — 점수 계산이 float를 기대한다."""
    from decimal import Decimal

    got = load_topic_keywords(FakeCursor([("c1", 7, Decimal("0.25"))]))
    assert got == [[(7, 0.25)]]
    assert isinstance(got[0][0][1], float)


def test_empty_db_yields_no_rows():
    assert load_topic_keywords(FakeCursor([])) == []
    assert compute_keyword_related([]) == []


def test_min_topics_filters_rare_keywords():
    """범용어 페널티 규약 — 토픽 5건 미만 등장 키워드는 제외한다(FR-012).

    하루치만으로는 대부분 걸러져 0행이 정상이다. 백필 3개월이 쌓인 뒤 의미가 생긴다
    (실측: 2026-09-01 하루치 51군집에서 min 5 → 0행, min 3 → 4행, min 2 → 62행).
    """
    # 키워드 1·2가 6개 토픽에 함께, 키워드 9는 1개 토픽에만
    topics = [[(1, 1.0), (2, 1.0)] for _ in range(6)] + [[(1, 1.0), (9, 1.0)]]
    rows = compute_keyword_related(topics)
    pairs = {(r["keyword_id"], r["related_keyword_id"]) for r in rows}
    assert (1, 2) in pairs and (2, 1) in pairs
    assert not any(9 in p for p in pairs), "5건 미만 키워드가 남았다"


def test_score_penalises_common_terms():
    """점수 = 공출현 / sqrt(freq_a · freq_b) — 어디나 나오는 단어의 점수가 낮아진다."""
    # 1은 모든 토픽에(범용어), 2·3은 서로만 함께
    topics = [[(1, 1.0), (2, 1.0), (3, 1.0)] for _ in range(5)] + [
        [(1, 1.0)] for _ in range(20)
    ]
    rows = compute_keyword_related(topics)
    score = {(r["keyword_id"], r["related_keyword_id"]): r["score"] for r in rows}
    assert score[(2, 3)] > score[(2, 1)], "범용어(1)가 특정어(3)보다 높게 나왔다"


def test_rank_is_dense_and_ordered():
    topics = [[(1, 1.0), (2, 1.0), (3, 1.0), (4, 1.0), (5, 1.0)] for _ in range(5)]
    rows = compute_keyword_related(topics)
    for kid in {r["keyword_id"] for r in rows}:
        ranks = sorted(r["rank"] for r in rows if r["keyword_id"] == kid)
        assert ranks == list(range(1, len(ranks) + 1))
