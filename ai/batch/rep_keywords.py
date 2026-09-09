"""자체 c-TF-IDF 대표 키워드 (T030, FR-008).

IDF는 **같은 파티션 안의 군집들 기준**(호출 한 번 = 파티션 하나)으로 계산한다.
파티션 안에 같은 업종 군집이 많은 날일수록 업종어의 IDF가 떨어져 상위에서 밀린다 —
의도된 동작(arch §3). 입력은 T027 통과분(정규화·블랙리스트·오염 제외 후) 토큰이어야
한다 — 원문 토큰을 넣으면 정규화 사전 효과(`semiconductor`→`반도체`)가 사라진다.
"""

import math
from collections import Counter

from common import config


def _words(term: str) -> list[str]:
    """비교용 어절. 대소문자와 공백 수는 후보 경로마다 다르므로(`_grams`는 소문자·단일
    공백, 정규화 사전의 대표어와 원천 개체명은 그렇지 않다) 여기서 접는다."""
    return term.casefold().split()


def _subsumes(short: str, long: str) -> bool:
    """`short`의 어절이 `long`의 어절 안에 **이어서** 들어 있는가.

    **어절 단위다. 부분 문자열이 아니다.** 처음에는 한국어를 부분 문자열로 봤다가 코드리뷰
    (2026-09-09)에서 둘을 받았다 — `삼성`이 `삼성전자`를 지우고(다른 대상이다), 혼합
    문자열에서 `rate`가 `corporate 실적`에 걸린다. 관측된 두 쌍(`라이온즈 ⊂ 삼성 라이온즈`,
    `삼성라이온즈파크 ⊂ 대구 삼성라이온즈파크`)은 둘 다 **바이그램과 그 구성 유니그램**의
    관계라 어절 판정으로 충분하다. 붙여 쓴 `삼성라이온즈파크`와 `라이온즈`는 남는데, 구장과
    구단은 다른 대상이라 남는 것이 맞다.
    """
    inner, outer = _words(short), _words(long)
    if not inner or len(inner) >= len(outer):
        return False
    return any(
        outer[i : i + len(inner)] == inner for i in range(len(outer) - len(inner) + 1)
    )


def _overlaps(term: str, chosen: list[str]) -> bool:
    """이미 고른 말과 겹치는가 — 포함 관계이거나, 접으면 같은 표기(`Interest  Rate`와
    `interest rate`)인 경우. 후보는 원문 표기별로 세어지므로 표기 변형이 따로 들어온다
    (코드리뷰 2회차 2026-09-09)."""
    words = _words(term)
    return any(
        _words(c) == words or _subsumes(term, c) or _subsumes(c, term) for c in chosen
    )


def top_keywords(clusters: list[list[str]]) -> list[list[tuple[str, float]]]:
    """클러스터별 토큰 리스트 → 클러스터별 상위 TOP_KEYWORDS개 (term, weight) 내림차순.

    **서로 포함하는 두 말은 하나만 남긴다** (S15P21E103-183). 유니그램과 그것을 품은
    바이그램은 거의 언제나 함께 상위에 오른다 — 같은 기사에서 같은 횟수로 세어지기
    때문이다. 2026-09-09 토픽 레포트에서 여덟 자리 중 넷이 그렇게 겹쳤다.

        타이거즈 · 대구 · 라이온즈 · 삼성 라이온즈 · 감독
        · 대구 삼성라이온즈파크 · 삼성라이온즈파크 · 자리

    `라이온즈 ⊂ 삼성 라이온즈`, `삼성라이온즈파크 ⊂ 대구 삼성라이온즈파크`다. 이 쌍이
    `topic_keyword`로 저장되면 006 검색 결과에 같은 것이 칩 둘로 보인다.

    가중이 높은 쪽을 남기고 겹치는 쪽은 건너뛴다. 건너뛴 자리는 다음 순위가 채운다 —
    겹치지 않는 후보가 모자라면 TOP_KEYWORDS보다 적게 나올 수 있다. 어느 쪽이 "더 좋은"
    검색어인지는 여기서 정하지 않는다 — 가중이 그 군집에서의 변별력이고, 그것이 유일하게
    재현 가능한 기준이다.
    """
    n = len(clusters)
    doc_freq: Counter = Counter()
    term_freqs = [Counter(terms) for terms in clusters]
    for counts in term_freqs:
        for term in counts:
            doc_freq[term] += 1

    results = []
    for counts in term_freqs:
        weighted = [
            (term, tf * math.log(n / doc_freq[term])) if doc_freq[term] else (term, 0.0)
            for term, tf in counts.items()
        ]
        weighted.sort(key=lambda tw: (-tw[1], tw[0]))  # 동점은 사전순 — 재현성(FR-028)
        picked: list[tuple[str, float]] = []
        for term, weight in weighted:
            if len(picked) == config.TOP_KEYWORDS:
                break
            # 빈 문자열·공백만인 후보는 어디에도 겹치지 않아 자리를 차지한다 — 원천 개체명이
            # 비어 들어오는 경로를 후보 단계가 막지 않으므로 여기서 방어한다(코드리뷰 2회차)
            if not _words(term) or _overlaps(term, [t for t, _ in picked]):
                continue
            picked.append((term, weight))
        results.append(picked)
    return results
