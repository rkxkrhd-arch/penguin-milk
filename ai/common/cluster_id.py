"""군집 식별자 (T008, research R7 — FR-014·SC-012).

`sha256(정렬된 article_key 목록)[:16]`. 후병합까지 끝난 **최종 구성**으로 계산한다.
같은 입력·같은 시드 → 같은 구성 → 같은 식별자. 구성이 다르면 다른 식별자인 것도
의도다 — 제목 보존(FR-018)은 "같은 군집"에만 적용돼야 한다.
"""

import hashlib
from collections.abc import Iterable


def cluster_id(article_keys: Iterable[str]) -> str:
    keys = list(article_keys)
    if len(set(keys)) != len(keys):
        raise ValueError("article_key 중복 — 상류 URL 병합(FR-005)이 깨졌다")
    digest = hashlib.sha256("\n".join(sorted(keys)).encode("utf-8")).hexdigest()
    return digest[:16]
