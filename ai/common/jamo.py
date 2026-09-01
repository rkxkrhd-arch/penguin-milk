"""한글 자모 분해 (T010).

specs/001-foundation/contracts/jamo-decomposition.md가 유일한 규칙이다 —
006(Java) 구현과 같은 문자열을 만들어야 pg_trgm 유사도가 성립한다.
규칙을 바꾸려면 계약과 양쪽 구현·테스트 벡터를 함께 바꾼다.
"""

_CHO = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ"
_JUNG = "ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ"
_JONG = [
    "", "ㄱ", "ㄲ", "ㄳ", "ㄴ", "ㄵ", "ㄶ", "ㄷ", "ㄹ", "ㄺ", "ㄻ", "ㄼ", "ㄽ", "ㄾ",
    "ㄿ", "ㅀ", "ㅁ", "ㅂ", "ㅄ", "ㅅ", "ㅆ", "ㅇ", "ㅈ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ",
]  # 0번은 종성 없음 — 아무것도 붙이지 않는다

_HANGUL_BASE = 0xAC00
_HANGUL_LAST = 0xD7A3


def decompose(text: str) -> str:
    """한글 음절만 자모로 분해, 나머지 문자는 그대로. 변환·정규화는 호출자의 몫."""
    out: list[str] = []
    for ch in text:
        cp = ord(ch)
        if _HANGUL_BASE <= cp <= _HANGUL_LAST:
            idx = cp - _HANGUL_BASE
            out.append(_CHO[idx // 588])
            out.append(_JUNG[(idx % 588) // 28])
            out.append(_JONG[idx % 28])
        else:
            out.append(ch)
    return "".join(out)
