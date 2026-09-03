package com.penguinmilk.backend.search;

import static org.assertj.core.api.Assertions.assertThat;

import com.penguinmilk.backend.search.KeywordMatcher.Word;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/**
 * T007 — 정규화·자모 변환·정렬 규칙(006 {@code contracts/search-matching.md} §1·§2·§5).
 *
 * <p><b>Testcontainers를 쓰지 않는다.</b> 이 규칙이 006의 핵심 난이도인데, DB를 띄워야만 돌아가면
 * 케이스를 수십 개씩 굴려 볼 수 없다. {@link KeywordMatcher}가 DB를 모르게 만든 이유가 이것이다.
 */
class KeywordMatcherTest {

    // ── §1 정규화 ────────────────────────────────────────────────

    @Test
    void trimsAndCollapsesWhitespace() {
        assertThat(KeywordMatcher.normalize("  미국   금리 "))
                .extracting(Word::text)
                .containsExactly("미국", "금리");
    }

    /**
     * 소문자화는 별칭 조회 때문이다 — {@code keyword_alias.alias}가 소문자로 정규화돼 저장된다.
     * 대문자로 오면 `Fed` 별칭이 매칭되지 않는다.
     */
    @Test
    void lowercasesSoAliasLookupWorks() {
        assertThat(KeywordMatcher.normalize("Fed")).extracting(Word::text).containsExactly("fed");
        assertThat(KeywordMatcher.normalize("NVDA")).extracting(Word::text).containsExactly("nvda");
    }

    @Test
    void splitsMultipleWords() {
        assertThat(KeywordMatcher.normalize("칩 수출 통제"))
                .extracting(Word::text)
                .containsExactly("칩", "수출", "통제");
    }

    // ── FR-001 실행하지 않는 입력 ────────────────────────────────

    /** 정규화 뒤 2자 미만이거나 공백만이면 검색을 실행하지 않는다 — 빈 목록이 그 신호다. */
    @ParameterizedTest
    @ValueSource(strings = {"반", "a", " ", "   ", "\t"})
    void tooShortOrBlankProducesNoWords(String raw) {
        assertThat(KeywordMatcher.normalize(raw)).isEmpty();
    }

    @Test
    void nullIsTreatedAsBlank() {
        assertThat(KeywordMatcher.normalize(null)).isEmpty();
    }

    @Test
    void exactlyTwoCharactersIsAllowed() {
        assertThat(KeywordMatcher.normalize("금리")).hasSize(1);
    }

    /** 계약 {@code maxLength: 50} — 경계를 정확히 본다. */
    @Test
    void lengthCapMatchesTheContract() {
        assertThat(KeywordMatcher.normalize("가".repeat(KeywordMatcher.MAX_QUERY_LENGTH))).isNotEmpty();
        assertThat(KeywordMatcher.normalize("가".repeat(KeywordMatcher.MAX_QUERY_LENGTH + 1))).isEmpty();
    }

    /**
     * <b>한 글자 단어는 막지 않는다.</b> 길이는 공백을 포함한 전체로 재고(계약 `minLength: 2`),
     * 단어별로 다시 자르지 않는다.
     *
     * <p>막으면 스펙 시나리오 US1-9(`칩 수출 통제`)가 깨진다 — `칩`은 1자짜리 별칭이다.
     * 한 글자만 친 경우(`반`)는 전체 길이 규칙이 이미 걸러 낸다.
     */
    @Test
    void oneCharacterWordsSurviveInsideALongerQuery() {
        assertThat(KeywordMatcher.normalize("칩 수출 통제"))
                .extracting(Word::text)
                .containsExactly("칩", "수출", "통제");
        assertThat(KeywordMatcher.normalize("반 도")).hasSize(2);
    }

    // ── §2 자모 변환 ─────────────────────────────────────────────

    /**
     * 한글은 자모로 푼다. 이 값이 {@code keyword.term_jamo}와 비교된다 —
     * 규칙은 001 {@code contracts/jamo-decomposition.md} 하나이고 007이 같은 규칙으로 채운다.
     */
    @Test
    void hangulIsDecomposedIntoJamo() {
        Word word = KeywordMatcher.normalize("반도체").get(0);

        assertThat(word.jamo()).isEqualTo("ㅂㅏㄴㄷㅗㅊㅔ");
        assertThat(word.comparesAgainstJamoColumn()).isTrue();
        assertThat(word.similarityKey()).isEqualTo("ㅂㅏㄴㄷㅗㅊㅔ");
    }

    /**
     * 오타 한 글자는 자모로 한 조각 차이가 된다 — 음절로 보면 3자 중 1자(33% 차이)라
     * `금리`↔`거리`(50% 차이)와 너무 가까워 임계를 어디 둬도 하나는 틀린다.
     */
    @Test
    void oneCharacterTypoDiffersByOneJamo() {
        String correct = KeywordMatcher.normalize("반도체").get(0).jamo();
        String typo = KeywordMatcher.normalize("반도채").get(0).jamo();

        assertThat(correct).hasSameSizeAs(typo);
        assertThat(differingPositions(correct, typo)).isEqualTo(1);

        // 대조군 — 다른 단어는 훨씬 멀다
        String rate = KeywordMatcher.normalize("금리").get(0).jamo();
        String distance = KeywordMatcher.normalize("거리").get(0).jamo();
        assertThat(rate).isNotEqualTo(distance);
    }

    /**
     * 한글이 없으면 자모 변환하지 않는다. {@code keyword.term_jamo}도 그런 행에서는 null이라
     * ({@code seed/R__004_topics.sql}의 `Fed`·`semiconductor`) {@code term}과 비교해야 한다.
     */
    @ParameterizedTest
    @ValueSource(strings = {"fed", "semiconductor", "nvda", "ai"})
    void nonHangulKeepsOriginalForm(String raw) {
        Word word = KeywordMatcher.normalize(raw).get(0);

        assertThat(word.jamo()).isNull();
        assertThat(word.comparesAgainstJamoColumn()).isFalse();
        assertThat(word.similarityKey()).isEqualTo(raw);
    }

    /** 한글이 섞여 있으면 푼다 — 섞인 단어를 원문으로만 비교하면 오타를 못 잡는다. */
    @Test
    void mixedScriptIsDecomposed() {
        Word word = KeywordMatcher.normalize("ai반도체").get(0);

        assertThat(word.comparesAgainstJamoColumn()).isTrue();
        assertThat(word.jamo()).contains("ㅂㅏㄴ");
    }

    // ── §5 정렬 ──────────────────────────────────────────────────

    private record Candidate(String term, double similarity, int docFreq) {
    }

    private static KeywordMatcher.MatchInfo<Candidate> info(String... queries) {
        return new KeywordMatcher.MatchInfo<>() {
            @Override
            public String term(Candidate c) {
                return c.term();
            }

            @Override
            public double similarity(Candidate c) {
                return c.similarity();
            }

            @Override
            public int docFreq(Candidate c) {
                return c.docFreq();
            }

            @Override
            public List<String> queries(Candidate c) {
                return List.of(queries);
            }
        };
    }

    @Test
    void exactBeatsPrefixBeatsPartialBeatsSimilarOnly() {
        List<Candidate> candidates = List.of(
                new Candidate("수출반도체", 0.5, 10),    // 부분
                new Candidate("반도체장비", 0.6, 10),    // 접두
                new Candidate("반도채", 0.9, 10),        // 유사만
                new Candidate("반도체", 0.7, 10));       // 완전

        assertThat(KeywordMatcher.rankAndCap(candidates, info("반도체")))
                .extracting(Candidate::term)
                .containsExactly("반도체", "반도체장비", "수출반도체", "반도채");
    }

    /** 같은 등급이면 유사도 내림차순. */
    @Test
    void withinTierHigherSimilarityWins() {
        List<Candidate> candidates = List.of(
                new Candidate("가나다", 0.41, 10),
                new Candidate("라마바", 0.88, 10));

        assertThat(KeywordMatcher.rankAndCap(candidates, info("없는말")))
                .extracting(Candidate::term)
                .containsExactly("라마바", "가나다");
    }

    /** 유사도까지 같으면 흔한 키워드가 위 — 초보자가 찾는 것은 대개 흔한 쪽이다. */
    @Test
    void ontieMoreCommonKeywordWins() {
        List<Candidate> candidates = List.of(
                new Candidate("반도체소재", 0.7, 5),
                new Candidate("반도체장비", 0.7, 90));

        assertThat(KeywordMatcher.rankAndCap(candidates, info("반도체")))
                .extracting(Candidate::term)
                .containsExactly("반도체장비", "반도체소재");
    }

    /** `금`처럼 2자인데 광범위한 검색어가 사전 절반을 끌고 오는 것을 막는다(spec Edge Case). */
    @Test
    void capsAtTenKeywords() {
        List<Candidate> many = new java.util.ArrayList<>();
        for (int i = 0; i < 25; i++) {
            many.add(new Candidate("키워드" + i, 0.5, i));
        }

        assertThat(KeywordMatcher.rankAndCap(many, info("키워드")))
                .hasSize(KeywordMatcher.MAX_MATCHED_KEYWORDS);
    }

    /** 정렬이 결정적이어야 한다 — 같은 입력에 매번 같은 순서. 페이지 사이에서 행이 새지 않게. */
    @Test
    void orderIsDeterministicWhenEverythingTies() {
        List<Candidate> candidates = List.of(
                new Candidate("나", 0.5, 1),
                new Candidate("가", 0.5, 1),
                new Candidate("다", 0.5, 1));

        assertThat(KeywordMatcher.rankAndCap(candidates, info("없는말")))
                .extracting(Candidate::term)
                .containsExactly("가", "나", "다");
    }

    private static int differingPositions(String a, String b) {
        int diff = 0;
        for (int i = 0; i < Math.min(a.length(), b.length()); i++) {
            if (a.charAt(i) != b.charAt(i)) {
                diff++;
            }
        }
        return diff + Math.abs(a.length() - b.length());
    }
}
