"""T009 — 한글 자모 분해.

specs/001-foundation/contracts/jamo-decomposition.md의 테스트 벡터 그대로.
006(Java)과 같은 문자열을 만들어야 pg_trgm 유사도가 성립한다.
"""

import pytest

from common.jamo import decompose

# 계약 문서의 벡터 전부 (엔비디아 행은 계약이 명시한 정답 ㅇㅔㄴㅂㅣㄷㅣㅇㅏ)
VECTORS = [
    ("반도체", "ㅂㅏㄴㄷㅗㅊㅔ"),
    ("반도채", "ㅂㅏㄴㄷㅗㅊㅐ"),
    ("금리", "ㄱㅡㅁㄹㅣ"),
    ("거리", "ㄱㅓㄹㅣ"),
    ("삶", "ㅅㅏㄻ"),
    ("엔비디아", "ㅇㅔㄴㅂㅣㄷㅣㅇㅏ"),
    ("Fed", "Fed"),
    ("SK하이닉스", "SKㅎㅏㅇㅣㄴㅣㄱㅅㅡ"),
    ("수출 규제", "ㅅㅜㅊㅜㄹ ㄱㅠㅈㅔ"),
    ("", ""),
    ("ㄱㄴ", "ㄱㄴ"),
]


@pytest.mark.parametrize(("term", "expected"), VECTORS)
def test_contract_vectors(term, expected):
    assert decompose(term) == expected


def test_no_normalization_side_effects():
    # 대소문자 변환·공백 제거·NFC/NFD를 하지 않는다 — 호출자의 몫 (계약 규칙 3)
    assert decompose("ABC def") == "ABC def"
    assert decompose("漢字123") == "漢字123"
