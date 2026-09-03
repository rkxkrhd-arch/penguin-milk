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


def test_latin_alias_needs_word_boundary():
    """`ford`가 `Stanford`에, `intel`이 `intelligence`에 걸리면 안 된다.

    2026-09-02 GDELT 실데이터에서 확인된 실제 표기: `stanford university`,
    `fordham law school`, `cyber superintelligence lab`, `occidental college`.
    원문 부분 문자열 매칭은 이것들을 전부 오매핑으로 만든다 — 헌법의 오매핑 0 위반.
    """
    d = Dictionaries(
        alias={"ford": ("US", "F"), "intel": ("US", "INTC")},
        ticker_industry={("US", "F"): "auto", ("US", "INTC"): "semiconductor"},
    )
    for text in (
        "Stanford University launches AI program",
        "Oxford study on climate",
        "Fordham Law School ruling",
        "Artificial intelligence market grows",
        "Superintelligence lab opens",
    ):
        labels, _ = map_direct([_art(title=text)], d, excluded={})
        assert labels == {}, f"오매핑: {text!r} → {labels}"


def test_latin_alias_matches_whole_word():
    """경계를 지키되 정상 언급은 잡아야 한다 — 문장부호·소유격도."""
    d = Dictionaries(
        alias={"ford": ("US", "F"), "general motors": ("US", "GM")},
        ticker_industry={("US", "F"): "auto", ("US", "GM"): "auto"},
    )
    for text in (
        "Ford recalls 100,000 vehicles",
        "shares of Ford, GM rose",
        "Ford's new plant",
        "(Ford) said Monday",
        "General Motors expands EV line",
    ):
        labels, _ = map_direct([_art(title=text)], d, excluded={})
        assert "auto" in labels, f"놓침: {text!r}"


def test_korean_alias_matches_with_particle():
    """한국어는 조사가 붙으므로 부분 문자열이 맞다 — `엔비디아의`·`엔비디아는`."""
    d = Dictionaries(
        alias={"엔비디아": ("US", "NVDA")},
        ticker_industry={("US", "NVDA"): "semiconductor"},
    )
    for text in ("엔비디아의 신제품", "엔비디아는 발표했다", "엔비디아·AMD 경쟁"):
        labels, _ = map_direct([_art(title=text)], d, excluded={})
        assert "semiconductor" in labels, f"놓침: {text!r}"


def test_multi_industry_labels():
    # 두 업종 모두 임계 이상 — 다중 라벨
    arts = [_art(["nvidia", "toyota"]), _art(["nvidia", "byd"])]
    labels, _ = map_direct(arts, _dicts_clean(), excluded={})
    assert "semiconductor" in labels and "auto" in labels
