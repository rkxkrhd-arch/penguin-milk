package com.penguinmilk.backend.common.text;

/**
 * 한글 자모 분해 — contracts/jamo-decomposition.md가 유일한 규칙이다(006 Java ↔ 007 Python 공용 계약).
 * 한글 음절(U+AC00~U+D7A3)만 분해하고 그 외 문자는 그대로 둔다. 정규화·소문자 변환은 호출자의 몫.
 */
public final class Jamo {

    private static final char[] CHOSEONG = {
            'ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ',
            'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'
    };

    private static final char[] JUNGSEONG = {
            'ㅏ', 'ㅐ', 'ㅑ', 'ㅒ', 'ㅓ', 'ㅔ', 'ㅕ', 'ㅖ', 'ㅗ', 'ㅘ',
            'ㅙ', 'ㅚ', 'ㅛ', 'ㅜ', 'ㅝ', 'ㅞ', 'ㅟ', 'ㅠ', 'ㅡ', 'ㅢ', 'ㅣ'
    };

    /** 0번은 종성 없음 — 아무것도 붙이지 않는다. 복합 종성(ㄳ 등)은 한 글자로 둔다. */
    private static final char[] JONGSEONG = {
            0, 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ',
            'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ',
            'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'
    };

    private static final int SYLLABLE_BASE = 0xAC00;
    private static final int SYLLABLE_END = 0xD7A3;

    private Jamo() {
    }

    public static String decompose(String input) {
        StringBuilder out = new StringBuilder(input.length() * 3);
        input.codePoints().forEach(cp -> {
            if (cp >= SYLLABLE_BASE && cp <= SYLLABLE_END) {
                int idx = cp - SYLLABLE_BASE;
                out.append(CHOSEONG[idx / 588]);
                out.append(JUNGSEONG[(idx % 588) / 28]);
                int jong = idx % 28;
                if (jong != 0) {
                    out.append(JONGSEONG[jong]);
                }
            } else {
                out.appendCodePoint(cp);
            }
        });
        return out.toString();
    }
}
