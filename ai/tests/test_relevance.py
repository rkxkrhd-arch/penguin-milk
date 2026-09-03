"""수집 관련성 게이트 (T048 결정 A, FR-030).

이 게이트는 **무엇이 파이프라인에 들어오는지**를 정한다. 너무 좁으면 토픽이 사라지고
너무 넓으면 임베딩 비용만 낸다. 특히 오탐이 위험하다 — 게이트가 열린 기사는 군집·
임베딩을 다 태우고 나서야 라벨 없음으로 버려진다.
"""

import pytest

from batch.relevance import PASS_DIRECT, PASS_MACRO, REJECT, is_relevant, relevance
from common.dictionaries import load_dictionaries


@pytest.fixture(scope="module")
def dicts():
    return load_dictionaries("dictionaries")


def art(title: str, entities: list[str] | None = None, summary: str = "") -> dict:
    return {
        "title": title, "summary": summary, "source": "example.com",
        "entities": entities or [],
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
