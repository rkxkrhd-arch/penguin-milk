"""군집 대표 키워드 — c-TF-IDF (T030, FR-008).

각 군집을 문서 하나로 합쳐 TF-IDF를 구하면 그 군집을 **다른 군집과 구별하는** 단어가
위로 온다. 값싸고 결정론적이라 LLM보다 먼저 돈다.

⚠️ IDF는 **같은 파티션(국가×날짜) 안의 군집들** 기준이다. 그래서 그날 같은 업종 군집이
여럿이면 그 업종어가 상위에서 밀린다 — 대표 키워드를 업종 판정에 쓰지 않는 이유(arch §3).
입력 어휘는 T027 통과분(정규화·블랙리스트·오염 제외 후)이어야 한다.
"""

import math
from collections import Counter

from common import config


def top_keywords(clusters: list[list[str]]) -> list[list[tuple[str, float]]]:
    """파티션 안의 군집별 상위 TOP_KEYWORDS개 [(term, weight)] — weight 내림차순.

    weight = (군집 내 빈도 / 군집 토큰 수) × (ln(군집 수 / 그 단어가 나온 군집 수) + 1)
    동점은 사전순으로 끊는다 — 재실행 결과가 흔들리지 않게(FR-028).
    """
    n_clusters = len(clusters)
    if n_clusters == 0:
        return []

    doc_freq: Counter = Counter()
    for tokens in clusters:
        doc_freq.update(set(tokens))

    out: list[list[tuple[str, float]]] = []
    for tokens in clusters:
        total = len(tokens)
        if total == 0:
            out.append([])
            continue
        counts = Counter(tokens)
        scored = [
            (term, (count / total) * (math.log(n_clusters / doc_freq[term]) + 1.0))
            for term, count in counts.items()
        ]
        scored.sort(key=lambda kv: (-kv[1], kv[0]))
        out.append(scored[: config.TOP_KEYWORDS])
    return out
