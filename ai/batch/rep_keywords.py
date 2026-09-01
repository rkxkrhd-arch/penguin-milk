"""자체 c-TF-IDF 대표 키워드 (T030, FR-008).

IDF는 **같은 파티션 안의 군집들 기준**(호출 한 번 = 파티션 하나)으로 계산한다.
파티션 안에 같은 업종 군집이 많은 날일수록 업종어의 IDF가 떨어져 상위에서 밀린다 —
의도된 동작(arch §3). 입력은 T027 통과분(정규화·블랙리스트·오염 제외 후) 토큰이어야
한다 — 원문 토큰을 넣으면 정규화 사전 효과(`semiconductor`→`반도체`)가 사라진다.
"""

import math
from collections import Counter

from common import config


def top_keywords(clusters: list[list[str]]) -> list[list[tuple[str, float]]]:
    """클러스터별 토큰 리스트 → 클러스터별 상위 TOP_KEYWORDS개 (term, weight) 내림차순."""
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
        results.append(weighted[: config.TOP_KEYWORDS])
    return results
