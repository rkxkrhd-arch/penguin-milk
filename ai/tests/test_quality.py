"""T049·T050 — 배치 후 QA와 품질 지표 (FR-029·030, SC-002·003·004·011).

정답 라벨이 없는 문제라 **정량 지표 + 사람 검수**가 품질 통제의 전부다(arch §8).
여기 지표들이 T048 커버리지 실측과 주간 검수의 입력이 된다.
"""

from quality.metrics import (
    country_industry_cell_ratio,
    industry_coverage,
    industry_term_retention,
    keyword_blacklist_hit_ratio,
    mapping_confidence_buckets,
    media_excluded_counts,
    title_keyword_overlap,
)
from quality.qa import Violation, check_partition


def _topic(**over):
    base = {
        "cluster_id": "abcd1234abcd1234",
        "article_keys": ["https://a.example/1", "https://a.example/2"],
        "rep_keywords": [("반도체", 1.2), ("수출규제", 0.8)],
        "industry_labels": [
            {"industry": "semiconductor", "direction": "down",
             "impact": "direct", "confidence": 0.45}
        ],
        "noise_count": 0,
    }
    base.update(over)
    return base


# ── T049 QA 검사 (FR-029) ──────────────────────────────────────


def test_clean_partition_has_no_violations():
    assert check_partition([_topic()], article_count=10) == []


def test_detects_topic_without_evidence():
    """근거 기사 0건 토픽이 화면에 나가면 SC-003 위반이다."""
    v = check_partition([_topic(article_keys=[])], article_count=10)
    assert any(x.check == "null" and "근거" in x.detail for x in v)


def test_detects_duplicate_cluster_id():
    """같은 파티션에 같은 cluster_id가 둘이면 상류 군집화가 깨진 것이다."""
    v = check_partition([_topic(), _topic()], article_count=10)
    assert any(x.check == "dup" for x in v)


def test_detects_confidence_out_of_range():
    bad = _topic(industry_labels=[{"industry": "auto", "direction": "up",
                                   "impact": "direct", "confidence": 1.4}])
    v = check_partition([bad], article_count=10)
    assert any(x.check == "range" for x in v)


def test_detects_partial_label():
    """라벨 4필드는 전부 채워지거나 전부 비어야 한다(001 schema CHECK와 같은 규약)."""
    bad = _topic(industry_labels=[{"industry": "auto", "direction": None,
                                   "impact": "direct", "confidence": 0.5}])
    v = check_partition([bad], article_count=10)
    assert any(x.check == "schema" for x in v)


def test_detects_unknown_industry_slug():
    bad = _topic(industry_labels=[{"industry": "반도체", "direction": "up",
                                   "impact": "direct", "confidence": 0.5}])
    assert any(x.check == "schema" for x in check_partition([bad], article_count=10))


def test_detects_title_over_40_chars():
    """001 schema.sql: CHECK (char_length(title) <= 40). 적재 전에 잡는다."""
    v = check_partition([_topic(title="가" * 41)], article_count=10)
    assert any(x.check == "range" and "제목" in x.detail for x in v)


def test_detects_noise_ratio_over_target():
    """T068 — 노이즈는 이상 감지 지표다. 70%를 넘으면 평소와 다른 것이다."""
    v = check_partition([_topic(noise_count=75)], article_count=100)
    assert any(x.check == "range" and "노이즈" in x.detail for x in v)


def test_typical_noise_ratio_is_not_a_violation():
    """실측 중앙값 56%가 매 파티션 위반으로 찍히면 지표가 소음이 된다.

    구 목표 30%에서는 81개 파티션 **전부**가 위반이었다(T068). 도달 불가한 값을
    임계로 두면 진짜 이상이 묻힌다 — 이 테스트가 그 회귀를 막는다.
    """
    for noise in (39, 56, 68):  # 관측 최저·중앙값·최대
        v = check_partition([_topic(noise_count=noise)], article_count=100)
        assert not [x for x in v if "노이즈" in x.detail], f"노이즈 {noise}%가 위반으로 잡혔다"


def test_violation_is_reportable():
    v = check_partition([_topic(article_keys=[])], article_count=10)[0]
    assert isinstance(v, Violation)
    assert v.check in ("schema", "null", "dup", "range")  # data-model §4 라벨과 일치
    assert v.cluster_id and v.detail


# ── T050 품질 지표 (FR-030) ────────────────────────────────────


def test_industry_coverage_splits_by_path():
    topics = [
        _topic(cluster_id="a" * 16),  # direct
        _topic(cluster_id="b" * 16, industry_labels=[
            {"industry": "auto", "direction": "up", "impact": "indirect", "confidence": 0.5}]),
        _topic(cluster_id="c" * 16, industry_labels=[]),  # 라벨 없음
    ]
    got = industry_coverage(topics)
    assert got == {"direct": 1 / 3, "indirect": 1 / 3, "none": 1 / 3}


def test_industry_coverage_multi_label_counts_direct_first():
    """직접·간접 라벨이 함께 있으면 direct로 센다 — 오매핑이 원리적으로 불가능한 경로가 우선."""
    topics = [_topic(industry_labels=[
        {"industry": "semiconductor", "direction": "down", "impact": "direct", "confidence": 0.5},
        {"industry": "auto", "direction": "up", "impact": "indirect", "confidence": 0.5},
    ])]
    assert industry_coverage(topics)["direct"] == 1.0


def test_industry_coverage_empty_partition():
    assert industry_coverage([]) == {"direct": 0.0, "indirect": 0.0, "none": 0.0}


def test_country_industry_cell_ratio():
    """국가 5 × 업종 6 = 30셀 중 당일 토픽 ≥1인 셀 비율 (FR-030 (b))."""
    topics = [
        _topic(country="kr"),
        _topic(country="kr", industry_labels=[
            {"industry": "auto", "direction": "up", "impact": "direct", "confidence": 0.5}]),
        _topic(country="us"),
    ]
    # kr-semiconductor, kr-auto, us-semiconductor = 3칸
    assert country_industry_cell_ratio(topics) == 3 / 30


def test_industry_term_retention():
    """업종 X 토픽 중 대표 키워드에 업종명 X가 남은 비율 — c-TF-IDF 억제 효과 관찰."""
    topics = [
        _topic(rep_keywords=[("반도체", 1.0)]),                  # 업종명 남음
        _topic(cluster_id="b" * 16, rep_keywords=[("hbm", 1.0)]),  # 밀려남
    ]
    assert industry_term_retention(topics) == 0.5


def test_title_keyword_overlap():
    """제목의 명사 중 대표 키워드에 있는 비율 — 006 제목 2순위 매칭 비중 판단."""
    topics = [_topic(title="반도체 수출규제 확대", rep_keywords=[("반도체", 1.0), ("관세", 0.5)])]
    got = title_keyword_overlap(topics)
    assert 0.0 < got <= 1.0


def test_title_keyword_overlap_ignores_untitled():
    """폴백 토픽(title NULL)은 분모에서 뺀다 — 없는 제목으로 겹침률을 낮추면 안 된다."""
    assert title_keyword_overlap([_topic(title=None)]) == 0.0


def test_blacklist_hit_ratio():
    """블랙리스트에 걸린 후보 비율 — 하락 추세여야 한다(arch §8)."""
    assert keyword_blacklist_hit_ratio(candidates=100, blocked=5) == 0.05
    assert keyword_blacklist_hit_ratio(candidates=0, blocked=0) == 0.0


def test_media_excluded_counts():
    excluded = {"pollnews.example": {"a", "b"}, "cnn.com": {"cnn"}}
    got = media_excluded_counts(excluded)
    assert got == {"pollnews.example": 2, "cnn.com": 1}


def test_mapping_confidence_buckets():
    """확신 분포 — 임계 근처에 몰려 있으면 임계 조정의 근거가 된다."""
    topics = [
        _topic(industry_labels=[{"industry": "auto", "direction": "up",
                                 "impact": "direct", "confidence": c}])
        for c in (0.35, 0.45, 0.75, 0.95)
    ]
    got = mapping_confidence_buckets(topics)
    assert sum(got.values()) == 4
    assert got["0.9-1.0"] == 1
