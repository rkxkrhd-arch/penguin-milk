"""수집 관련성 게이트 (T048 결정 A, FR-030).

이 게이트는 **무엇이 파이프라인에 들어오는지**를 정한다. 너무 좁으면 토픽이 사라지고
너무 넓으면 임베딩 비용만 낸다. 특히 오탐이 위험하다 — 게이트가 열린 기사는 군집·
임베딩을 다 태우고 나서야 라벨 없음으로 버려진다.
"""

import pytest

from batch.relevance import (
    PASS_DIRECT,
    PASS_MACRO,
    REJECT,
    REJECT_NO_COUNTRY,
    classify,
    is_relevant,
    relevance,
)
from common.dictionaries import load_dictionaries


@pytest.fixture(scope="module")
def dicts():
    return load_dictionaries("dictionaries")


def art(
    title: str,
    entities: list[str] | None = None,
    summary: str = "",
    region: str | None = None,
    source_country: str | None = "us",
) -> dict:
    """기본 매체 국적을 us로 둔다 — 게이트 사유만 보는 테스트가 국가 때문에
    흔들리지 않게. 국가 판정 자체는 아래 전용 테스트에서 본다."""
    return {
        "title": title, "summary": summary, "source": "example.com",
        "entities": entities or [], "region": region,
        "source_country": source_country,
    }


# ── 통과 ─────────────────────────────────────────────────


def test_alias_in_title_passes_direct(dicts):
    assert relevance(art("삼성전자 110조 주주환원 셈법에 쏠리는 눈"), dicts) == PASS_DIRECT
    assert relevance(art("현대차 임협 마침표…성과금 400%"), dicts) == PASS_DIRECT


def test_entity_passes_direct_even_without_title(dicts):
    """GDELT는 제목이 없는 행도 있다 — 개체명만으로도 통과해야 한다."""
    assert relevance(art("", entities=["Nvidia"]), dicts) == PASS_DIRECT


def test_foreign_company_passes_direct(dicts):
    assert relevance(art("TSMC to expand Arizona fab"), dicts) == PASS_DIRECT


def test_macro_keyword_passes_gate(dicts):
    assert relevance(art("한국은행 기준금리 동결 결정"), dicts) == PASS_MACRO
    assert relevance(art("Fed signals another rate cut this year"), dicts) == PASS_MACRO
    assert relevance(art("国际油价大幅上涨"), dicts) == PASS_MACRO


def test_macro_gate_is_multilingual(dicts):
    """사전이 한국어 전용이던 동안 us·cn·jp·de는 게이트가 열릴 수 없었다
    (실측 개방률 kr 4.8% vs 나머지 0.0%)."""
    for title in [
        "Interest rates hold steady as inflation cools",   # en
        "美联储加息预期升温",                                  # zh
        "日銀の政策金利をめぐる議論",                            # ja
        "Leitzins bleibt unverändert",                     # de
    ]:
        assert relevance(art(title), dicts) == PASS_MACRO, title


def test_summary_is_searched_too(dicts):
    """RSS는 요약문을 준다 — 제목에 없어도 요약에 있으면 통과."""
    assert relevance(art("무제", summary="원달러 환율이 1400원을 넘었다"), dicts) == PASS_MACRO


# ── 거절 ─────────────────────────────────────────────────


def test_unrelated_news_rejected(dicts):
    """T048 실측에서 라벨에 실패한 실제 제목들 — 우리 6업종과 무관하다."""
    for title in [
        "이효리 \"워터밤 가보고 싶어…공연 아닌 관객으로 즐기고파\"",
        "네팔에 한국 긴급구호대 44명 파견된다",
        "김용범 靑 정책실장 사퇴...李대통령 사표 수리",
        "Dave Portnoy chides Brandon Walker over 'Rich Eisen Show' appearance",
    ]:
        assert relevance(art(title), dicts) == REJECT, title


def test_empty_record_rejected(dicts):
    assert relevance(art(""), dicts) == REJECT
    assert not is_relevant({"source": "x.com"}, dicts)  # 키가 없어도 죽지 않는다


# ── 오탐 ─────────────────────────────────────────────────


def test_latin_macro_terms_respect_word_boundaries(dicts):
    """`rate`를 부분 문자열로 보면 corporate·accurate·moderate가 전부 통과한다.
    게이트가 유입을 결정하므로 이 오탐은 임베딩 비용으로 직결된다."""
    for title in [
        "Corporate culture at a moderate pace",
        "An accurate separate estimate",
        "Board to incorporate feedback",
    ]:
        assert relevance(art(title), dicts) == REJECT, title


def test_latin_alias_boundaries_still_hold(dicts):
    """T048 이전에 잡은 오매핑 — 여기서도 같은 규칙이 살아 있어야 한다."""
    assert relevance(art("Stanford University researchers"), dicts) == REJECT
    assert relevance(art("Artificial intelligence in healthcare"), dicts) == REJECT


def test_korean_macro_terms_match_with_particles(dicts):
    """한국어는 조사가 붙는다 — 부분 문자열이 맞는 쪽이다."""
    assert relevance(art("금리가 오르면서"), dicts) == PASS_MACRO
    assert relevance(art("유가는 하락했다"), dicts) == PASS_MACRO


# ── 국가 판정 (T064) ─────────────────────────────────────


def test_mapped_market_wins_over_region_and_source(dicts):
    """① 매핑된 종목의 시장이 1순위. 로이터(us 매체)가 쓴 삼성 기사는 kr 지구본에 뜬다."""
    verdict = classify(
        art("삼성전자 110조 주주환원", region="us", source_country="us"), dicts
    )
    assert verdict.reason == PASS_DIRECT
    assert verdict.market == "KR" and verdict.country == "kr"


def test_us_ticker_maps_to_us(dicts):
    """한국 매체가 쓴 엔비디아 기사는 us다 — 투자 제품이라 '영향받는 시장'이 기준이다."""
    verdict = classify(art("엔비디아 실적 발표", source_country="kr"), dicts)
    assert verdict.market == "US" and verdict.country == "us"


def test_region_used_when_no_ticker(dicts):
    """② 종목이 없으면(해외기업은 티커가 없다) 기사가 다루는 지역."""
    verdict = classify(art("BYD expands production", region="cn", source_country="us"), dicts)
    assert verdict.market is None and verdict.country == "cn"


def test_source_country_is_last_resort(dicts):
    """③ 시장도 지역도 없으면 매체 국적."""
    verdict = classify(art("금리 상승 우려", region=None, source_country="kr"), dicts)
    assert verdict.reason == PASS_MACRO and verdict.country == "kr"


def test_multiple_markets_fall_through_to_region(dicts):
    """한 기사가 삼성과 엔비디아를 같이 말하면 시장을 고를 근거가 없다. 양쪽에 넣으면
    같은 토픽이 지구본에 두 번 뜨므로 ②로 내려간다."""
    verdict = classify(
        art("삼성전자와 엔비디아 공급 계약", region="kr", source_country="us"), dicts
    )
    assert verdict.market is None and verdict.country == "kr"


def test_relevant_but_unplaceable_is_rejected(dicts):
    """관련은 있는데 어느 나라에도 못 놓으면 지구본에 자리가 없다 — 별도 사유로 거절."""
    verdict = classify(
        art("금리 상승", region=None, source_country=None), dicts
    )
    assert verdict.reason == REJECT_NO_COUNTRY
    assert verdict.country is None
    assert not verdict.accepted


def test_unknown_country_code_is_ignored(dicts):
    """우리 5개국 밖은 후보로 치지 않는다 — 파티션이 5개뿐이다."""
    verdict = classify(art("금리 상승", region="fr", source_country="uk"), dicts)
    assert verdict.reason == REJECT_NO_COUNTRY


def test_irrelevant_article_never_reaches_country_decision(dicts):
    """게이트를 못 넘으면 국가를 따지지 않는다 — 사유는 none이지 nocountry가 아니다."""
    assert classify(art("이효리 워터밤", source_country="kr"), dicts).reason == REJECT
