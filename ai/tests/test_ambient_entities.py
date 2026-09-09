"""편재 개체명 제외 (FR-009, S15P21E103-205).

T055 검수에서 나온 결함이다. 제목에 사전 항목이 하나도 걸리지 않는 군집에 업종 라벨이
붙어 원천 개체명을 열어 보니, `huawei`가 cn/2026-06-29 기사 1,477건 중 498건(33.7%)에
붙어 있었다. 매체가 갈려 있어 매체 단위 오염 제외(FR-006, 매체별 70%)에 걸리지 않고,
파티션 기저율이 이미 33%라 군집 내 언급 비율 임계(0.3)도 무작위 군집이 넘는다.
"""

from batch.keywords import ambient_entities
from batch.mapping import map_direct
from common import config
from common.dictionaries import Dictionaries


def _dicts() -> Dictionaries:
    return Dictionaries(
        alias={"nvidia": ("US", "NVDA")},
        ticker_industry={("US", "NVDA"): "semiconductor"},
        foreign_industry={"huawei": "telecom", "byd": "auto"},
    )


def _art(entities=(), title="", source="news.example"):
    return {"source": source, "entities": list(entities), "title": title, "summary": ""}


def _partition(n_total: int, n_hit: int, entity: str, source_of=lambda i: "news.example"):
    """기사 n_total건 중 n_hit건에 entity가 붙은 파티션."""
    return [
        _art([entity] if i < n_hit else ["other"], source=source_of(i))
        for i in range(n_total)
    ]


# --- 기저율 판정 ---


def test_partition_wide_entity_is_ambient():
    # cn/06-29 재현 — 1,477건 중 498건(33.7%)
    articles = _partition(1477, 498, "Huawei")
    assert "huawei" in ambient_entities(articles)


def test_threshold_boundary_is_inclusive():
    # de/06-18 재현 — 375건 중 39건(10.4%)이 임계 0.10을 넘는다
    assert "commerzbank" in ambient_entities(_partition(375, 39, "Commerzbank"))
    # 같은 파티션에서 37건(9.9%)이면 잡지 않는다
    assert "commerzbank" not in ambient_entities(_partition(375, 37, "Commerzbank"))


def test_small_partition_is_not_judged():
    # 하한(50건) 미만은 판정하지 않는다 — 소량 파티션은 비율이 요동친다
    articles = _partition(config.AMBIENT_MIN_ARTICLES - 1, 40, "Huawei")
    assert ambient_entities(articles) == set()


def test_media_level_contamination_is_not_the_same_net():
    # 한 매체에 몰린 오염은 매체별 임계(70%)가 잡는다. 여기서 재는 것은 매체가 갈려
    # 있어 그 그물을 빠져나가는 경우다 — 매체 100곳에 고루 퍼져도 편재로 잡힌다.
    articles = _partition(400, 60, "Huawei", source_of=lambda i: f"news{i % 100}.example")
    assert "huawei" in ambient_entities(articles)


# --- 매핑에 미치는 영향 ---


def test_ambient_entity_does_not_label_a_cluster():
    # 군집 4건 전부에 huawei 개체명이 붙어 있어도(비율 1.0) 편재면 라벨이 붙지 않는다
    cluster = [_art(["Huawei"], title="上海 물류 확장") for _ in range(4)]
    labels, _ = map_direct(cluster, _dicts(), excluded={}, ambient={"huawei"})
    assert labels == {}


def test_ambient_entity_still_labels_when_the_text_says_it():
    # 원문 별칭 경로에는 걸지 않는다 — 군집이 실제로 그 기업을 말하는 날에는 붙어야 한다
    cluster = [_art(["Huawei"], title="Huawei unveils new chip") for _ in range(4)]
    labels, _ = map_direct(cluster, _dicts(), excluded={}, ambient={"huawei"})
    assert labels["telecom"] == 1.0


def test_ambient_does_not_touch_other_entities():
    cluster = [_art(["Huawei", "BYD"]) for _ in range(4)]
    labels, _ = map_direct(cluster, _dicts(), excluded={}, ambient={"huawei"})
    assert set(labels) == {"auto"}


def test_default_is_no_exclusion():
    # 기존 호출부(relevance.py의 단건 게이트)는 파티션 문맥이 없다 — 인자 없이 그대로 돈다
    cluster = [_art(["Huawei"]) for _ in range(4)]
    labels, _ = map_direct(cluster, _dicts(), excluded={})
    assert labels["telecom"] == 1.0
