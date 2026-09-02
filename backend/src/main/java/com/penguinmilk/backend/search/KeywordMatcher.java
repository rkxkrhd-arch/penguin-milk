package com.penguinmilk.backend.search;

import com.penguinmilk.backend.common.text.Jamo;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;

/**
 * 검색어를 사전과 대조할 수 있는 형태로 바꾸고, 매칭 결과를 정렬한다 —
 * 006 {@code contracts/search-matching.md} §1·§2·§5.
 *
 * <p><b>DB를 모른다.</b> 이 클래스에는 쿼리도 리포지토리도 없다(헌법 VI·006 R-09). 매칭 규칙이
 * 이 기능의 핵심 난이도인데, Testcontainers를 띄워야만 검증되는 로직은 잘 검증되지 않기 때문이다.
 * 수백 개 케이스를 밀리초에 돌릴 수 있어야 규칙을 자신 있게 고칠 수 있다.
 *
 * <p>자모 분해는 여기서 구현하지 않고 {@link Jamo}에 맡긴다. 규칙의 진실은 001
 * {@code contracts/jamo-decomposition.md} 하나이고, 007이 {@code keyword.term_jamo}를 같은 규칙으로
 * 채운다 — 여기서 갈리면 사전에 있는 단어를 못 찾는다.
 */
public final class KeywordMatcher {

    /** 계약 {@code minLength: 2} · FR-001. 정규화 뒤 이 길이 미만이면 검색을 실행하지 않는다. */
    public static final int MIN_QUERY_LENGTH = 2;

    /**
     * 계약 {@code maxLength: 50}. 넘으면 거부한다 — 긴 입력은 단어마다 {@code ILIKE '%…%'}와
     * trigram 비교로 번져 사전 전체를 훑게 만든다. 사람이 칠 검색어는 이보다 짧다.
     */
    public static final int MAX_QUERY_LENGTH = 50;

    /** 매칭 키워드 상한 — FR-002 ①. */
    public static final int MAX_MATCHED_KEYWORDS = 10;

    private KeywordMatcher() {
    }

    /**
     * 검색어 한 덩어리를 대조 가능한 단어들로 쪼갠다.
     *
     * @param raw 사용자가 친 그대로
     * @return 정규화된 단어 목록. 검색을 실행하면 안 되는 입력이면 <b>빈 목록</b>
     */
    public static List<Word> normalize(String raw) {
        if (raw == null) {
            return List.of();
        }
        // ① trim ② 연속 공백을 하나로 ③ 소문자 — 순서는 계약 §1 표 그대로.
        // 소문자화가 3단계인 이유: keyword_alias.alias가 소문자로 정규화돼 저장된다(schema.sql 주석).
        // 별칭 조회가 그 형태를 기대하므로 쪼개기 전에 맞춰 둔다. 한글에는 대소문자가 없어 무해하다.
        String cleaned = raw.strip().replaceAll("\\s+", " ").toLowerCase(Locale.ROOT);

        // 길이는 **공백을 포함한 전체**로 잰다. 계약의 `minLength: 2`가 q 전체에 걸린 값이고
        // 스펙도 "2자 미만·공백만"이라고만 한다(FR-001·US4-3) — 여기서 더 엄격하게 굴면 계약과 갈린다.
        //
        // 그래서 단어 하나가 1자인 것은 막지 않는다. 막으면 스펙 시나리오 US1-9(`칩 수출 통제`)가
        // 깨진다 — `칩`은 1자짜리 별칭이다(seed의 keyword_alias). 한 글자만 친 경우(`반`)는
        // 전체 길이 규칙이 이미 걸러 낸다.
        if (cleaned.length() < MIN_QUERY_LENGTH || cleaned.length() > MAX_QUERY_LENGTH) {
            return List.of();
        }

        List<Word> words = new ArrayList<>();
        for (String token : cleaned.split(" ")) {
            if (!token.isBlank()) {
                words.add(new Word(token, hasHangul(token) ? Jamo.decompose(token) : null));
            }
        }
        return words;
    }

    /**
     * 대조할 단어 하나.
     *
     * @param text 정규화된 원문 — {@code keyword.term}·{@code keyword_alias.alias}·업종명과 비교한다
     * @param jamo 자모로 푼 것. <b>한글이 없으면 {@code null}</b> — 그때는 {@code term}과 비교한다
     *     ({@code keyword.term_jamo}도 비한글 행에서는 null이다)
     */
    public record Word(String text, String jamo) {

        /** 유사 매칭에 쓸 문자열. 한글이면 자모, 아니면 원문. */
        public String similarityKey() {
            return jamo != null ? jamo : text;
        }

        /** 한글이면 {@code term_jamo} 컬럼과, 아니면 {@code term} 컬럼과 비교해야 한다. */
        public boolean comparesAgainstJamoColumn() {
            return jamo != null;
        }
    }

    /** 한글 음절이 하나라도 있는가. 있으면 자모로 푼다(계약 §2). */
    private static boolean hasHangul(String text) {
        return text.codePoints().anyMatch(cp -> cp >= 0xAC00 && cp <= 0xD7A3);
    }

    /**
     * 매칭 키워드 정렬(계약 §5) — 완전 → 접두 → 부분 → 유사도 내림차순 → {@code doc_freq} 내림차순.
     *
     * <p>동점에 {@code doc_freq}를 쓰는 이유: 초보자가 찾는 것은 대개 흔한 키워드다. 희귀 키워드를
     * 위로 올리면 정확히 그 단어를 아는 사람에게만 유리하다.
     *
     * <p>상한 {@value #MAX_MATCHED_KEYWORDS}개는 여기서 자른다 — `금`처럼 2자인데 광범위한 검색어가
     * 사전 절반을 끌고 오는 것을 막는다(spec Edge Case).
     */
    public static <T> List<T> rankAndCap(List<T> candidates, MatchInfo<T> info) {
        return candidates.stream()
                .sorted(Comparator
                        .comparingInt((T c) -> tier(info.term(c), info.queries(c)))
                        .thenComparing(info::similarity, Comparator.reverseOrder())
                        .thenComparing(info::docFreq, Comparator.reverseOrder())
                        .thenComparing(info::term))
                .limit(MAX_MATCHED_KEYWORDS)
                .toList();
    }

    /** 0 = 완전 일치, 1 = 접두, 2 = 부분, 3 = 유사만. 낮을수록 위. */
    private static int tier(String term, List<String> queries) {
        String t = term.toLowerCase(Locale.ROOT);
        for (String q : queries) {
            if (t.equals(q)) {
                return 0;
            }
        }
        for (String q : queries) {
            if (t.startsWith(q)) {
                return 1;
            }
        }
        for (String q : queries) {
            if (t.contains(q)) {
                return 2;
            }
        }
        return 3;
    }

    /**
     * 정렬에 필요한 값을 후보에서 꺼내는 방법. 후보 타입(리포지토리 프로젝션)을 이 클래스가 알지 않으려고
     * 밖에서 넣는다 — 그래야 이 클래스가 DB를 모르는 채로 남는다.
     */
    public interface MatchInfo<T> {

        String term(T candidate);

        double similarity(T candidate);

        int docFreq(T candidate);

        /** 정규화된 검색 단어들 — 완전/접두/부분 판정에 쓴다. */
        List<String> queries(T candidate);
    }
}
