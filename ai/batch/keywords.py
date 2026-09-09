"""키워드 후보 + 매체 단위 오염 제외 (T027·T019, FR-006·011·013).

후보 = 통계 토큰(언어별 분절 + n-gram) + 원천 개체명(오염 제외 통과분).
후보는 사전 누적 전에 키워드 정규화 사전을 거친다 — 있으면 한국어 대표 키워드,
원문 표기는 별칭으로 남긴다. 블랙리스트(전역·수동)는 정규화 전·후 모두 제외.

오염 제외(DP-23)는 상태가 없다 — 매일 그 배치의 기사만으로 재계산한다(전역 등록 없음).
"""

import re
from collections import Counter, defaultdict

from common import config
from common.dictionaries import Dictionaries

# 영어·독일어 불용어 — 튜닝 값이 아니라 언어 상수(닫힌 품사: 관사·전치사·대명사·조동사·
# 의문사). 여기 없는 잡음(일반 동사·언론사명·월 이름)은 블랙리스트(FR-013)로 보강한다.
# 001 schema.sql `keyword.lang CHECK (lang IN (...))`와 **같아야 한다.**
# 어긋나면 배치가 CheckViolation으로 죽는다(2026-09-03 관통에서 실제로 겪었다).
KEYWORD_LANGS = frozenset({"ko", "en", "zh", "ja", "de"})

_STOPWORDS = {
    "en": frozenset(
        "a an and are as at be but by for from has have in is it its of on or that the this "
        "to was were will with not no he she they we you i said says after over under new "
        "more most than then their there its his her our your "
        # 실측 보강(2026-09-01 GDELT) — 'what we know about' 류가 대표 키워드로 샜다
        "about above across against all amid among any because been being both can could "
        "despite did do does done during each few had here if into just may might must now "
        "off only other out own same should so some such through until up very what when "
        "where which while who whom why would "
        "here's there's it's what's that's i'm we're they're you're don't doesn't didn't "
        "isn't aren't won't can't".split()
    ),
    "de": frozenset(
        "der die das den dem des ein eine einer eines und oder aber ist sind war waren im in "
        "am an auf für von zu mit bei nach über nicht auch als wie sich hat haben "
        "wird werden "
        # 실측 보강 — 'entscheidet jetzt'·'alles' 류
        "alles aus bis dass doch durch er es gegen ich jetzt kann man mehr noch nur ohne "
        "schon sein seit sie so soll um vor wenn wieder wir worden wurde zum zur".split()
    ),
}

# 라틴 문자는 발음 부호까지 한 단어로 — ASCII만 받으면 Grünheide가 'gr'·'nheide'로 쪼개진다.
_LATIN = r"a-zA-ZÀ-ÖØ-öø-ɏ"
_WORD_RE = re.compile(rf"[{_LATIN}][{_LATIN}0-9\-']+|[가-힣]{{2,}}|\d{{2,}}[a-zA-Z%]+")
_CJK_RE = re.compile(r"[一-鿿぀-ヿ]{2,}")


def media_excluded_entities(articles: list[dict]) -> dict[str, set[str]]:
    """매체별 문서 빈도 ≥ CONTAM_DF_THRESHOLD (기사 수 ≥ CONTAM_MIN_ARTICLES인 매체만)
    인 개체명을 {매체: {개체명(소문자)}}로 반환. 매일 재계산 — 입력 밖의 상태 없음."""
    per_media_total: Counter = Counter()
    per_media_entity: dict[str, Counter] = defaultdict(Counter)
    for art in articles:
        source = art["source"]
        per_media_total[source] += 1
        for entity in set(e.lower() for e in art.get("entities") or []):
            per_media_entity[source][entity] += 1

    excluded: dict[str, set[str]] = {}
    for source, total in per_media_total.items():
        if total < config.CONTAM_MIN_ARTICLES:
            continue  # 소량 매체 오탐 방지 — 하한 미달은 판정하지 않는다
        hit = {e for e, n in per_media_entity[source].items()
               if n / total >= config.CONTAM_DF_THRESHOLD}
        if hit:
            excluded[source] = hit
    return excluded


def ambient_entities(articles: list[dict]) -> set[str]:
    """파티션 문서 빈도 ≥ AMBIENT_DF_THRESHOLD인 개체명(소문자).

    `media_excluded_entities`가 **한 매체 안의** 반복을 잡는 것과 달리, 이쪽은 파티션
    전역에 퍼진 개체명을 잡는다(S15P21E103-205). 매체가 갈려 있으면 매체별 임계에
    걸리지 않는데, 기저율이 높으면 군집 내 언급 비율 임계가 변별력을 잃는다.
    매체 오염과 마찬가지로 매일 재계산하며 전역 블랙리스트에 올리지 않는다.
    """
    total = len(articles)
    if total < config.AMBIENT_MIN_ARTICLES:
        return set()  # 소량 파티션 오탐 방지 — 하한 미달은 판정하지 않는다
    df: Counter = Counter()
    for art in articles:
        df.update({e.lower() for e in art.get("entities") or []})
    return {e for e, n in df.items() if n / total >= config.AMBIENT_DF_THRESHOLD}


def passed_entities(article: dict, excluded: dict[str, set[str]]) -> list[str]:
    """오염 제외를 통과한 개체명(소문자). T027 후보·T031 직접 매핑이 공유하는 입력."""
    banned = excluded.get(article["source"], set())
    return [e.lower() for e in article.get("entities") or [] if e.lower() not in banned]


def _tokenize(text: str, lang: str) -> list[str]:
    """원문 순서 그대로의 토큰. 불용어 제거는 하지 않는다 — n-gram이 원문 인접성을
    보려면 여기서 빼면 안 된다(_grams 참조)."""
    text = text.lower()
    if lang == "ko":
        return _kiwi_nouns(text)
    if lang in ("zh", "ja"):
        # ponytail: CJK는 전용 분절기 없이 연속 문자 런 단위 — 커버리지 실측(T048) 후
        # 필요하면 jieba/fugashi 도입
        return _CJK_RE.findall(text)
    return _WORD_RE.findall(text)


def keyword_lang(article_lang: str) -> str:
    """저장용 언어 코드. 001 `keyword.lang` CHECK가 5개만 받는다.

    기사 언어는 그대로 두고(`raw/news.lang`은 진실을 보존한다) **키워드 행에 넣는 값만**
    허용 집합으로 좁힌다. GDELT 번역 스트림은 우리가 안 보는 언어도 실어 오는데
    (2026-09-03 관통에서 슬로베니아어 기사가 `lang='slv'`로 들어와 CHECK 위반으로
    배치가 죽었다), 그런 기사도 군집에는 값이 있다 — e5는 언어가 달라도 같은 사건을
    묶는다(§3). 버리지 않고 `en`으로 접는 이유는 **토큰화가 이미 그렇게 하고 있어서**다:
    `_tokenize`·`_grams`가 ko·zh·ja 외 전부를 라틴 어절 규칙 + 영어 불용어로 처리한다.
    """
    return article_lang if article_lang in KEYWORD_LANGS else "en"


def _grams(tokens: list[str], lang: str) -> list[str]:
    """유니그램 + 바이그램. 불용어는 유니그램에서 빼고, 바이그램은 불용어가 한쪽이라도
    끼면 만들지 않는다.

    불용어를 먼저 걸러낸 뒤 이어 붙이면 원문에 붙어 있지도 않던 조합이 생긴다 —
    'what we know about' → 'what know'·'know about'(2026-09-01 실측에서 관측).
    ko·zh·ja는 분절기가 이미 명사만 주므로 불용어 집합이 비어 있다.
    """
    stop = frozenset() if lang in ("ko", "zh", "ja") else _STOPWORDS.get(lang, _STOPWORDS["en"])
    grams = [t for t in tokens if t not in stop]
    grams += [
        f"{a} {b}"
        for a, b in zip(tokens, tokens[1:], strict=False)
        if a not in stop and b not in stop
    ]
    return grams


_kiwi = None


def _kiwi_nouns(text: str) -> list[str]:
    global _kiwi
    if _kiwi is None:  # 지연 로딩 — 단위 테스트·비한국어 파티션은 kiwipiepy 불필요
        from kiwipiepy import Kiwi

        _kiwi = Kiwi()
    return [
        tok.form for tok in _kiwi.tokenize(text)
        if tok.tag.startswith("NN") and len(tok.form) >= 2
    ]


def extract_candidates(
    article: dict,
    dicts: Dictionaries,
    blacklist: set[str],
    excluded: dict[str, set[str]],
) -> tuple[set[tuple[str, str]], dict[tuple[str, str], str]]:
    """기사 하나의 키워드 후보.

    반환: (후보 {(term, lang)}, 별칭 {(원문 표기, lang): 한국어 대표 키워드}).
    정규화 사전에 있으면 한국어 대표 키워드로 누적(lang='ko')하고 원문 표기는 별칭.
    블랙리스트는 정규화 전·후 모두 걸러낸다(FR-013).
    """
    # 토큰화는 **기사의 실제 언어**로 한다(슬로베니아어 기사는 라틴 어절 규칙이 맞다).
    # 저장용 코드만 허용 집합으로 접는다 — 001 `keyword.lang` CHECK가 5개만 받는다.
    lang = article["lang"]
    stored_lang = keyword_lang(lang)
    text = f"{article.get('title', '')} {article.get('summary', '')}"
    # 통계적 추출 — 유니그램 + 바이그램 (제목·요약은 짧아 상위 선별 불필요)
    grams = _grams(_tokenize(text, lang), lang)
    # ponytail: KeyBERT류 임베딩 정제(FR-006 "의미 유사도 정제")는 생략 —
    # c-TF-IDF가 변별을 맡는다. 품질 실측(T048) 후 필요하면 추가.
    entities = passed_entities(article, excluded)

    candidates: set[tuple[str, str]] = set()
    aliases: dict[tuple[str, str], str] = {}
    for term, term_lang in [(g, stored_lang) for g in grams] + [(e, "en") for e in entities]:
        if term in blacklist:
            continue
        canonical = dicts.keyword_normalize.get((term, term_lang))
        if canonical is not None:
            if canonical in blacklist:
                continue
            aliases[(term, term_lang)] = canonical
            candidates.add((canonical, "ko"))
        else:
            candidates.add((term, term_lang))
    return candidates, aliases
