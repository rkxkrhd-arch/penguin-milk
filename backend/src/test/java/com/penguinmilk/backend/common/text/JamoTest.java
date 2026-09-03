package com.penguinmilk.backend.common.text;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

/**
 * contracts/jamo-decomposition.md 테스트 벡터 11개 — 006(Java)·007(Python)이 같은 표를 통과해야 한다.
 * 먼저 실패(헌법 IX).
 */
class JamoTest {

    @ParameterizedTest(name = "{0} -> {1}")
    @CsvSource({
            "반도체, ㅂㅏㄴㄷㅗㅊㅔ",
            "반도채, ㅂㅏㄴㄷㅗㅊㅐ",
            "금리, ㄱㅡㅁㄹㅣ",
            "거리, ㄱㅓㄹㅣ",
            "삶, ㅅㅏㄻ",
            "엔비디아, ㅇㅔㄴㅂㅣㄷㅣㅇㅏ",
            "Fed, Fed",
            "SK하이닉스, SKㅎㅏㅇㅣㄴㅣㄱㅅㅡ",
            "ㄱㄴ, ㄱㄴ"
    })
    void decompose_matchesContractVectors(String input, String expected) {
        assertThat(Jamo.decompose(input)).isEqualTo(expected);
    }

    @Test
    void decompose_keepsSpace() {
        assertThat(Jamo.decompose("수출 규제")).isEqualTo("ㅅㅜㅊㅜㄹ ㄱㅠㅈㅔ");
    }

    @Test
    void decompose_emptyString() {
        assertThat(Jamo.decompose("")).isEmpty();
    }
}
