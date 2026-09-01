"""T019 — 매체 단위 오염 제외 (FR-006, DP-23, US1 시나리오 8).

매체별 개체명 문서 빈도 ≥ CONTAM_DF_THRESHOLD 이고 그 매체 기사 수 ≥ CONTAM_MIN_ARTICLES
이면 그 매체의 그 개체명을 해당 배치에서 제외한다. 매일 재계산 — 전역 등록 없음.
"""

from batch.keywords import media_excluded_entities
from common import config


def _articles(source: str, total: int, entity: str, hits: int) -> list[dict]:
    return [
        {"source": source, "entities": [entity] if i < hits else []}
        for i in range(total)
    ]


def test_detects_72pct_widget_entity():
    # 실측 시나리오: pollnews.example 320건 중 231건(72%)에 같은 개체명
    arts = _articles("pollnews.example", 320, "badminton world federation", 231)
    excluded = media_excluded_entities(arts)
    assert "badminton world federation" in excluded["pollnews.example"]


def test_below_threshold_passes():
    # 69% < 70% — 제외하지 않는다
    arts = _articles("news.example", 100, "nvidia", 69)
    excluded = media_excluded_entities(arts)
    assert "nvidia" not in excluded.get("news.example", set())


def test_exact_threshold_is_excluded():
    # 정확히 70% — 임계 이상(≥)이면 제외
    hits = int(config.CONTAM_DF_THRESHOLD * 100)
    arts = _articles("news.example", 100, "nvidia", hits)
    assert "nvidia" in media_excluded_entities(arts)["news.example"]


def test_small_media_passes_even_at_100pct():
    # 매체 기사 수 하한(20건) 미달 — 100%여도 제외하지 않는다 (소량 매체 오탐 방지)
    arts = _articles("tiny.example", config.CONTAM_MIN_ARTICLES - 1, "nvidia", 19)
    excluded = media_excluded_entities(arts)
    assert "nvidia" not in excluded.get("tiny.example", set())


def test_next_day_zero_occurrence_auto_recovers():
    # 다음 날 0회 — 상태를 갖지 않으므로(전역 등록 없음) 자동 복귀
    day1 = _articles("pollnews.example", 320, "badminton world federation", 231)
    assert media_excluded_entities(day1)  # 어제는 걸렸다
    day2 = _articles("pollnews.example", 320, "badminton world federation", 0)
    assert media_excluded_entities(day2) == {}


def test_per_media_isolation():
    # 같은 개체명이라도 다른 매체는 영향 없다 (매체 단위 제외)
    polluted = _articles("pollnews.example", 100, "nvidia", 90)
    clean = _articles("clean.example", 100, "nvidia", 10)
    excluded = media_excluded_entities(polluted + clean)
    assert "nvidia" in excluded["pollnews.example"]
    assert "nvidia" not in excluded.get("clean.example", set())
