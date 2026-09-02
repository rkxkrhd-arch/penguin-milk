"""품질 지표 계산 (T050, FR-030).

정답 라벨이 없는 문제라 이 숫자들이 품질 통제의 절반이다(나머지 절반은 주간 검수).
특히 **업종 커버리지가 T048 실측의 대상**이고, 그 값이 임계 조정과 3순위 폴백
채택 여부를 정한다(arch §8).

지표 이름 상수는 `common/metrics.py`에 있고, 여기는 계산만 한다.
"""

from collections import Counter

from common.dictionaries import INDUSTRIES

COUNTRIES = ["kr", "us", "cn", "jp", "de"]  # 001 schema country_code CHECK
CELL_COUNT = len(COUNTRIES) * len(INDUSTRIES)  # 5 × 6 = 30
CONFIDENCE_BUCKETS = ("0.0-0.3", "0.3-0.5", "0.5-0.7", "0.7-0.9", "0.9-1.0")


def _paths(topic: dict) -> set[str]:
    return {label["impact"] for label in topic.get("industry_labels") or []}


def industry_coverage(topics: list[dict]) -> dict[str, float]:
    """{direct, indirect, none} 비율 — **T048이 재는 바로 그 숫자**(FR-030 (a)).

    직접·간접 라벨이 함께 있으면 direct로 센다 — 오매핑이 원리적으로 불가능한 경로가
    있다는 사실이 더 중요하다(§4-1).
    """
    if not topics:
        return {"direct": 0.0, "indirect": 0.0, "none": 0.0}

    counts = Counter()
    for topic in topics:
        paths = _paths(topic)
        counts["direct" if "direct" in paths else "indirect" if paths else "none"] += 1
    total = len(topics)
    return {key: counts[key] / total for key in ("direct", "indirect", "none")}


def country_industry_cell_ratio(topics: list[dict]) -> float:
    """국가 5 × 업종 6 = 30셀 중 당일 토픽이 하나라도 있는 셀 비율 (FR-030 (b)).

    커버리지 비율이 높아도 특정 국가에 쏠려 있으면 지구본의 다른 나라는 빈다 —
    그래서 비율과 별개로 셀 채움을 따로 센다.
    """
    cells = {
        (topic.get("country"), label["industry"])
        for topic in topics
        for label in topic.get("industry_labels") or []
        if topic.get("country") in COUNTRIES and label["industry"] in INDUSTRIES
    }
    return len(cells) / CELL_COUNT


def industry_term_retention(topics: list[dict]) -> float:
    """업종 X 토픽 중 대표 키워드에 업종명 X가 남은 비율.

    c-TF-IDF는 업종어를 억누르므로(§3의 역설) 이 값이 낮은 게 정상이다. 006이
    업종명으로 검색을 확장할지 판단하는 근거가 된다 — 낮으면 확장이 필요하다.
    """
    labeled = [t for t in topics if t.get("industry_labels")]
    if not labeled:
        return 0.0

    kept = 0
    for topic in labeled:
        terms = {term for term, _ in topic.get("rep_keywords") or []}
        industries = {label["industry"] for label in topic["industry_labels"]}
        # 업종 슬러그(semiconductor)가 아니라 한국어 대표 키워드로 남는다
        if any(_industry_terms(ind) & terms for ind in industries):
            kept += 1
    return kept / len(labeled)


_INDUSTRY_TERMS = {
    "semiconductor": {"반도체"},
    "auto": {"자동차"},
    "oil": {"석유", "정유"},
    "finance": {"금융", "은행"},
    "telecom": {"통신"},
    "renewable": {"재생에너지", "신재생"},
}


def _industry_terms(industry: str) -> set[str]:
    return _INDUSTRY_TERMS.get(industry, set())


def title_keyword_overlap(topics: list[dict]) -> float:
    """제목의 어절 중 대표 키워드에 있는 비율 (FR-030).

    006이 제목을 2순위 매칭에 쓸지 판단하는 근거다. 폴백 토픽(title NULL)은 분모에서
    뺀다 — 없는 제목으로 겹침률을 끌어내리면 안 된다.
    """
    titled = [t for t in topics if t.get("title")]
    if not titled:
        return 0.0

    ratios = []
    for topic in titled:
        words = [w for w in topic["title"].split() if len(w) >= 2]
        if not words:
            continue
        terms = {term for term, _ in topic.get("rep_keywords") or []}
        hit = sum(1 for w in words if any(w in term or term in w for term in terms))
        ratios.append(hit / len(words))
    return sum(ratios) / len(ratios) if ratios else 0.0


def keyword_blacklist_hit_ratio(candidates: int, blocked: int) -> float:
    """블랙리스트에 걸린 후보 비율. 하락 추세여야 한다 — 사람 검수가 먹히고 있다는 뜻(arch §8)."""
    return blocked / candidates if candidates else 0.0


def media_excluded_counts(excluded: dict[str, set[str]]) -> dict[str, int]:
    """매체별 제외 개체명 수 (FR-030) — 오염 전처리가 과하게 잡는지 보는 유일한 수단."""
    return {source: len(entities) for source, entities in excluded.items()}


def mapping_confidence_buckets(topics: list[dict]) -> dict[str, int]:
    """확신 분포. 임계 바로 위에 몰려 있으면 임계를 조금만 올려도 커버리지가 무너진다 —
    T048에서 임계를 조정할 때 이 모양을 보고 정한다."""
    buckets = dict.fromkeys(CONFIDENCE_BUCKETS, 0)
    edges = (0.3, 0.5, 0.7, 0.9)
    for topic in topics:
        for label in topic.get("industry_labels") or []:
            if label.get("confidence") is None:
                continue
            value = float(label["confidence"])
            index = sum(1 for edge in edges if value >= edge)
            buckets[CONFIDENCE_BUCKETS[index]] += 1
    return buckets
