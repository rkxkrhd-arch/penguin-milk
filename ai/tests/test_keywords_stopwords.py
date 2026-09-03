"""T027 불용어·n-gram 회귀 (FR-006·013).

2026-09-01 GDELT 실측에서 대표 키워드로 샜던 것들을 그대로 박아 둔다.
블랙리스트(FR-013)가 메울 것이 아니라 코드가 막아야 하는 부류다.
"""

from batch.keywords import _grams, _tokenize, extract_candidates
from common.dictionaries import Dictionaries


def _terms(title: str, lang: str = "en", blacklist: set[str] | None = None) -> set[str]:
    article = {"lang": lang, "title": title, "summary": "", "source": "x.com", "entities": []}
    cands, _alias = extract_candidates(article, Dictionaries(), blacklist or set(), {})
    return {t for t, _ in cands}


def test_stopword_ngrams_never_built():
    # 'What we know about the US-Venezuela oil agreement' — 실측에서 대표 키워드
    # 상위가 about·know about·what know로 채워졌다.
    terms = _terms("What we know about the US-Venezuela oil agreement")
    assert {"about", "what"} & terms == set()
    assert {"know about", "what know", "about the"} & terms == set()
    assert "oil agreement" in terms  # 내용어 조합은 남는다


def test_ngram_requires_adjacency_in_source():
    # 불용어를 먼저 걸러 낸 뒤 이어 붙이면 원문에 없던 조합이 생긴다.
    terms = _terms("gas prices and oil executives")
    assert "prices oil" not in terms  # 'and'를 사이에 두고 붙어 있지 않다
    assert {"gas prices", "oil executives"} <= terms


def test_diacritics_keep_word_whole():
    # ASCII만 받던 시절 Grünheide → 'gr' + 'nheide', Europäischer → 'europ' + 'ischer'
    assert _tokenize("Tesla senkt Wasserverbrauch in Grünheide", "de") == [
        "tesla", "senkt", "wasserverbrauch", "in", "grünheide",
    ]  # _tokenize는 원문 순서 그대로 — 불용어 제거는 _grams에서
    assert "europäischer gaspreis" in _terms("Europäischer Gaspreis steigt", "de")
    assert "straße" in _terms("Ölpreis explodiert an der Straße von Hormus", "de")


def test_german_stopwords_dropped():
    terms = _terms("Eine Marke entscheidet jetzt alles", "de")
    assert {"jetzt", "alles", "eine"} & terms == set()


def test_cjk_has_no_stopword_filter():
    # 분절기가 명사만 준다 — 영어 불용어 집합을 씌우면 안 된다(ko·zh·ja)
    assert _grams(["华为", "小米"], "zh") == ["华为", "小米", "华为 小米"]


def test_blacklist_still_applies_to_survivors():
    # 코드가 못 막는 부류(언론사명)는 블랙리스트가 맡는다 — 경로가 살아 있는지만 확인
    assert "reuters" in _terms("Reuters reports oil deal")
    assert "reuters" not in _terms("Reuters reports oil deal", blacklist={"reuters"})
