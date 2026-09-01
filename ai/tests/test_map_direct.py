"""T020 — 직접 매핑 (FR-009, arch §4-4).

판정은 군집 기사 원문(제목·요약)의 개체명 기준 — 대표 키워드를 보지 않는다.
별칭→종목→업종, 해외기업(티커 없음)→업종 직행. 언급 비율 ≥ DIRECT_MIN_RATIO만 채택.
매체 오염 제외(T019)를 통과한 개체명만 넣는다.
"""

from batch.mapping import map_direct
from common import config
from common.dictionaries import Dictionaries


def _dicts_clean() -> Dictionaries:
    return Dictionaries(
        alias={"nvidia": ("US", "NVDA"), "엔비디아": ("US", "NVDA"), "tesla": ("US", "TSLA")},
        ticker_industry={("US", "NVDA"): "semiconductor", ("US", "TSLA"): "auto"},
        foreign_industry={"tsmc": "semiconductor", "byd": "auto", "toyota": "auto"},
    )


def _art(entities=(), title="", summary="", source="news.example"):
    return {
        "source": source,
        "entities": list(entities),
        "title": title,
        "summary": summary,
    }


def test_arch_4_4_semiconductor_cluster():
    # NVIDIA/엔비디아/TSMC — 대소문자 정규화 + 별칭·해외기업 두 경로
    arts = [_art(["NVIDIA"]), _art(["엔비디아"]), _art(["TSMC"])]
    labels, companies = map_direct(arts, _dicts_clean(), excluded={})
    assert labels["semiconductor"] == 1.0
    assert ("US", "NVDA") in companies


def test_foreign_without_ticker():
    # BYD — 티커 없는 열람 전용국 기업이 업종으로 직행
    labels, companies = map_direct([_art(["BYD"]), _art(["byd"])], _dicts_clean(), excluded={})
    assert "auto" in labels
    assert companies == set()  # 종목 없음 — topic_company 대상 아님


def test_english_key_matching():
    # ★ 영문 키 매칭 (arch §4-5 — GDELT 개체명은 영문 정규화)
    labels, _ = map_direct([_art(["Toyota"])], _dicts_clean(), excluded={})
    assert "auto" in labels


def test_corporate_suffix_stripped():
    labels, _ = map_direct([_art(["NVIDIA Corp."])], _dicts_clean(), excluded={})
    assert "semiconductor" in labels


def test_ratio_19_of_42_adopted():
    arts = [_art(["nvidia"]) if i < 19 else _art() for i in range(42)]
    labels, _ = map_direct(arts, _dicts_clean(), excluded={})
    assert abs(labels["semiconductor"] - 19 / 42) < 1e-9
    assert labels["semiconductor"] >= config.DIRECT_MIN_RATIO


def test_ratio_below_threshold_dropped():
    arts = [_art(["nvidia"]) if i < 12 else _art() for i in range(42)]  # 12/42 = 0.286 < 0.3
    labels, _ = map_direct(arts, _dicts_clean(), excluded={})
    assert "semiconductor" not in labels


def test_mention_counted_from_raw_text_not_rep_keywords():
    # 개체명 필드가 비어도(RSS) 원문 제목·요약의 별칭 언급으로 센다 (FR-009 "원문에서 센다")
    arts = [_art(title="엔비디아 신제품 발표"), _art(summary="NVIDIA earnings beat")]
    labels, _ = map_direct(arts, _dicts_clean(), excluded={})
    assert labels["semiconductor"] == 1.0


def test_contaminated_entity_not_counted():
    # 오염 제외된 (매체, 개체명)은 세지 않는다
    arts = [_art(["nvidia"], source="pollnews.example") for _ in range(10)]
    excluded = {"pollnews.example": {"nvidia"}}
    labels, _ = map_direct(arts, _dicts_clean(), excluded=excluded)
    assert "semiconductor" not in labels


def test_multi_industry_labels():
    # 두 업종 모두 임계 이상 — 다중 라벨
    arts = [_art(["nvidia", "toyota"]), _art(["nvidia", "byd"])]
    labels, _ = map_direct(arts, _dicts_clean(), excluded={})
    assert "semiconductor" in labels and "auto" in labels
