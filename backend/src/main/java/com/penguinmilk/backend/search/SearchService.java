package com.penguinmilk.backend.search;

import com.penguinmilk.backend.company.CompanyDetailService;
import com.penguinmilk.backend.company.CompanyTopicRepository;
import com.penguinmilk.backend.company.Countries;
import com.penguinmilk.backend.company.CompanyTopicService.KeywordChip;
import com.penguinmilk.backend.company.Industries;
import com.penguinmilk.backend.search.KeywordMatcher.Word;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 키워드 검색(006 US1) — 001 계약 {@code GET /api/search}.
 *
 * <h4>2단계 실행</h4>
 * 계약이 말하는 4단계 대조(키워드 → 별칭 → 업종명 → 제목)를 <b>2단계로 접는다</b>(R-04).
 *
 * <ol>
 *   <li><b>매칭 키워드 확정</b> — 키워드 사전과 별칭을 한 쿼리로 본다. 이 결과가
 *       {@code matchedKeywords}뿐 아니라 추이({@code daily})·공출현({@code relatedKeywords})의
 *       공통 입력이라 한 번만 구한다.</li>
 *   <li><b>토픽 한 번에</b> — 키워드 ∪ 업종 ∪ 제목 조건을 {@code topic} 기준 단일 조회로 모은다.</li>
 * </ol>
 *
 * <p><b>중복 제거를 따로 하지 않는다</b>(SC-007). 2단계가 토픽 기준 단일 {@code SELECT}이고 조인
 * 대신 {@code EXISTS}를 쓰므로 한 토픽은 구조적으로 한 행이다. {@code DISTINCT}는 증상을 지우는
 * 방식이라 조건이 하나 늘었을 때 중복이 새로 생겨도 아무도 모른다.
 *
 * <p><b>환율을 만지지 않는다</b>(R-08·헌법 III). 종목 바로가기의 원화 현재가는
 * {@link CompanyDetailService#detail}이 만든 값을 그대로 싣는다 — {@code -9}의 ArchUnit
 * {@code krwConversionHappensOnlyInKnownPlaces}가 {@code search} 패키지를 허용 목록에 넣지 않았다.
 * 규칙 이전에, <b>종목 상세 화면과 검색 바로가기가 같은 종목에 다른 원화 가격을 보이면 안 된다</b> —
 * 그래서 같은 메서드를 부른다. 002가 {@code T042}에서 스크리너를 {@code ScreenerService}로
 * 분리하면서 단일 종목 경로는 {@code CompanyDetailService} 하나가 됐다.
 *
 * <p>조회 실패에 {@code try/catch}를 두지 않는다 — 에러 출구는 전역 핸들러 하나다(001 R-06).
 * 단 하나의 예외가 종목 바로가기이고, 그것은 <b>이 클래스가 아니라</b>
 * {@link CompanyShortcutLookup}에 있다 — 트랜잭션 경계가 필요해서다(이유는 그 클래스에).
 * 화면은 결과 영역만 `일시적으로 불러올 수 없습니다 · 다시 시도`로 바꾼다(001 FR-029).
 */
@Service
public class SearchService {

    /**
     * 유사 매칭 임계. <b>이 숫자의 진실은 {@code SearchMatchingIT}다</b>(R-03) — 통과해야 할 사례와
     * 걸러야 할 반례(`금리`≉`거리`)를 그 테스트가 표로 갖고 있고, 이 값은 그 표를 만족시키는
     * 파생물이다. 값을 바꾸려면 표를 먼저 바꾼다.
     */
    static final double SIMILARITY_THRESHOLD = 0.4;

    /** 계약 {@code Page} — 페이지 크기 20 고정(FR-010). */
    static final int PAGE_SIZE = 20;

    /** 공출현 칩 상한과 숨김 기준(FR-015). 3개 미만이면 줄을 숨긴다 — 억지로 채우지 않는다. */
    static final int RELATED_CHIPS = 5;
    static final int RELATED_CHIPS_MIN = 3;

    /**
     * 1단계에서 받아 올 후보 수. 최종 10개(계약 §5)보다 넉넉해야 등급 정렬이 성립한다 —
     * 유사도가 낮은 접두 일치가 SQL 단계에서 잘리면 안 되기 때문이다.
     */
    static final int CANDIDATE_CAP = KeywordMatcher.MAX_MATCHED_KEYWORDS * 5;

    /** 추이 그래프 창 — 최근 90일(FR-007, 계약 §10). */
    static final int TREND_DAYS = 90;

    /** 급증 판정 배수 — 창 평균의 2배 이상(계약 §10). */
    static final int SPIKE_MULTIPLE = 2;

    /** 0건 제안이 "요즘"으로 보는 창과 개수(FR-009, 계약 §8). */
    static final int SUGGESTION_RECENT_DAYS = 7;
    static final int SUGGESTIONS = 3;

    private final SearchRepository searchRepository;
    private final CompanyShortcutLookup companyShortcutLookup;
    private final CompanyTopicRepository companyTopicRepository;
    private final SpikingKeywordBoard spikingKeywordBoard;

    public SearchService(SearchRepository searchRepository, CompanyShortcutLookup companyShortcutLookup,
            CompanyTopicRepository companyTopicRepository, SpikingKeywordBoard spikingKeywordBoard) {
        this.searchRepository = searchRepository;
        this.companyShortcutLookup = companyShortcutLookup;
        this.companyTopicRepository = companyTopicRepository;
        this.spikingKeywordBoard = spikingKeywordBoard;
    }

    @Transactional(readOnly = true)
    public SearchResponse search(String q, int page, SearchFilters filters) {
        SearchResponse.DailyWindow window =
                SearchResponse.DailyWindow.of(filters.anchor(), TREND_DAYS);

        List<Word> words = KeywordMatcher.normalize(q);
        if (words.isEmpty()) {
            // 컨트롤러가 이미 막았어야 한다. 여기 오면 계약(minLength: 2)과 어긋난 것이라 빈 응답이 안전하다.
            return SearchResponse.empty(q, page, window);
        }

        // ── 1단계 — 매칭 키워드 확정 (R-04) ──
        String texts = join(words, Word::text);
        String keys = join(words, Word::similarityKey);
        List<String> queries = words.stream().map(Word::text).toList();

        // SQL은 유사도만 안다. 계약 §5의 최종 순서(완전 → 접두 → 부분 → 유사도 → doc_freq)는
        // KeywordMatcher가 판정하므로 넉넉한 후보를 받아 **여기서** 자른다. SQL에서 먼저 10개로
        // 자르면 유사도가 낮은 접두 일치가 잘려 나가 계약 순서를 만들 수 없다.
        List<SearchRepository.MatchedKeyword> matched = KeywordMatcher.rankAndCap(
                searchRepository.findMatchedKeywords(texts, keys, SIMILARITY_THRESHOLD, CANDIDATE_CAP),
                matchInfo(queries));

        List<Long> keywordIds = matched.stream().map(SearchRepository.MatchedKeyword::getId).toList();
        List<KeywordChip> matchedChips = matched.stream()
                .map(m -> new KeywordChip(m.getId(), m.getTerm()))
                .toList();

        // ── 업종명 (FR-002 ③) — 완전 일치만. `반도체`처럼 업종명이면서 키워드면 합집합이다 ──
        List<String> industries = new ArrayList<>();
        for (Word word : words) {
            String code = Industries.codeOf(word.text());
            if (code != null) {
                industries.add(code);
            }
        }

        // ── 종목 바로가기 (FR-016) — id만 찾고 값은 company에 물어본다 (R-08) ──
        // 이름을 `alias…`로 못박는다. 필터의 `filters.companyId()`(FR-014)와 **방향이 반대**여서다 —
        // 이건 결과를 넓히고 그건 좁힌다. 한 이름으로 쓰면 언젠가 서로 바뀐다(SearchFilters 표 참고).
        Long aliasCompanyId = searchRepository.findCompanyIdByAlias(texts);
        SearchResponse.CompanyShortcut shortcut =
                aliasCompanyId == null ? null : companyShortcutLookup.orNull(aliasCompanyId);

        // ── 2단계 — 토픽 한 번에 (R-04). DISTINCT 없이 구조로 중복을 막는다 ──
        String keywordIdCsv = csv(keywordIds);
        String industryCsv = String.join(",", industries);

        // aliasCompanyId를 함께 넘긴다 — 종목 별칭 검색은 바로가기만이 아니라 그 종목의 관련 토픽까지
        // 결과에 합친다(FR-016 · US1-10 "검색 `엔비디아` = 엔비디아 상세의 관련 뉴스").
        // 정렬의 "매칭된 검색 단어 수"(계약 §6)가 쓰는 대응. keywordIdCsv와 같은 집합을
        // 단어별로 나눠 담은 것이라 둘이 갈릴 방법이 없다 — 같은 matched 목록에서 만든다.
        String wordKeywordIds = wordKeywords(words, matched);

        List<SearchRepository.TopicHit> hits = searchRepository.findTopics(
                texts, wordKeywordIds, keywordIdCsv, industryCsv, aliasCompanyId,
                filters.country(), filters.industry(), filters.from(), filters.until(), filters.on(),
                filters.companyId(), PAGE_SIZE + 1, page * PAGE_SIZE);

        boolean hasMore = hits.size() > PAGE_SIZE;
        List<SearchRepository.TopicHit> pageHits = hasMore ? hits.subList(0, PAGE_SIZE) : hits;
        long total = searchRepository.countTopics(texts, keywordIdCsv, industryCsv, aliasCompanyId,
                filters.country(), filters.industry(), filters.from(), filters.until(), filters.on(),
                filters.companyId());

        List<SearchResponse.Item> items = toItems(pageHits);

        // ── 공출현 칩 (FR-015) — 제안일 뿐, 결과에 섞지 않는다. 3개 미만이면 화면이 줄을 숨긴다 ──
        List<KeywordChip> related = keywordIds.isEmpty() ? List.of()
                : searchRepository.findRelatedKeywords(keywordIdCsv, RELATED_CHIPS).stream()
                        .map(r -> new KeywordChip(r.getId(), r.getTerm()))
                        .toList();
        if (related.size() < RELATED_CHIPS_MIN) {
            related = List.of();
        }

        // ── 추이 그래프 (FR-007) — 매칭 키워드가 없으면 그릴 것이 없다 ──
        // 기준일은 필터가 들고 있는 것과 같은 것을 쓴다. 결과 목록과 그래프가 다른 기준일을 보면
        // 그래프만 하루 어긋난다(SearchRepository.findDailyCounts 주석). 세션 안에서는 그 값이
        // `asOf`라 그래프도 그 주차에서 끝난다 — 막대를 눌렀을 때(FR-007) 상한 밖 날짜가
        // 나올 수 없는 근거가 이것이다.
        List<SearchResponse.DailyPoint> daily = keywordIds.isEmpty() ? List.of()
                : toDaily(searchRepository.findDailyCounts(keywordIdCsv, TREND_DAYS, filters.anchor()));

        // ── 0건 제안 (FR-009) — 두 종류의 0건을 가른다 ──
        //
        // 필터 때문에 0건이면 **걷어내면 결과가 있다.** 그때 다른 키워드를 제안하면 사용자를
        // 엉뚱한 곳으로 보낸다 — 필요한 안내는 "필터를 푸세요" 하나다. 화면도 그 분기를 쓴다.
        //
        // 반대로 필터가 없는데 0건이면 해제할 것이 없으므로 제안이 유일한 출구다. 계약 §8은 이
        // 경우를 "매칭 키워드가 아예 없음"으로 적었지만, **키워드는 잡혔는데 연결된 토픽이 없는**
        // 경우도 같은 처지다(사전에는 있지만 라벨 있는 토픽이 없는 키워드). 그때 제안을 비우면
        // 빈 화면에 문구만 남아 SC-004("0건 화면 100%에 제안 또는 해제 안내")를 어긴다.
        // 그래서 조건을 `필터 없이 0건`으로 넓혔다 — 계약 §8에 그 판단을 적어 두었다.
        // 첫 화면 칩(TrendingKeywordService)과 같은 캐시를 읽는다 — SC-010 "칩과 제안이 100% 일치".
        // 필터가 없을 때만 오므로 anchor는 존이 고정된 오늘이다(SearchFilters.anchor).
        List<KeywordChip> suggestions = total == 0 && !filters.any()
                ? spikingKeywordBoard.top(filters.anchor(), SUGGESTIONS)
                : List.of();

        return new SearchResponse(q, total, matchedChips, related, shortcut, items, daily,
                window, suggestions, page, hasMore);
    }

    /**
     * 급증일을 표시한다 — <b>이 창 안의 평균보다 {@value #SPIKE_MULTIPLE}배 이상</b>(계약 §10).
     *
     * <p><b>007이 계산해 둔 {@code spike_ratio}를 쓰지 않는다.</b> 그 값은 007이 정한 창(수집
     * 파이프라인의 기준)에서 나온 것이고 006이 그리는 창은 90일이다. 창이 다르면 같은 날이 한쪽에서
     * 급증이고 다른 쪽에서 아닐 수 있는데, 화면에 강조된 막대와 그 옆의 숫자가 어긋나면 사용자는
     * 어느 쪽도 믿지 못한다({@code data-model.md}).
     *
     * <p><b>평균의 분모는 {@value #TREND_DAYS}다 — 행이 있는 날 수가 아니다.</b> 처음에는 관측된
     * 날로 나눴다. "행이 없는 날은 뉴스가 0건이 아니라 집계가 안 된 날이니 0으로 세면 안 된다"는
     * 이유였는데, <b>그 판단이 거꾸로였다</b>(코드리뷰 2026-09-02).
     *
     * <p>007이 키워드가 생기기 전 날짜에 0행을 쓰지 않으면, 관측된 날로 나누는 쪽은 평균을
     * <b>올려서</b> 급증을 가린다. 최근 7일만 하루 10건인 키워드는 평균이 10이 되어 임계가 20이
     * 되고 <b>아무 날도 급증이 아니다</b> — 그런데 그것이야말로 이 기능이 보여 주려는 급증이다
     * (seed의 `관세`가 정확히 그 시나리오다). 90으로 나누면 평균이 0.8이라 그 7일이 켜진다.
     *
     * <p>창 전체를 분모로 보는 것은 계약 §10의 문장 그대로이기도 하다 — "조회한 <b>90일 창</b>
     * 평균". 창이 기준이므로 자료가 없는 구간도 창의 일부다.
     *
     * <p>0건인 날은 급증이 될 수 없다. 창이 전부 0이면 평균도 0이고 {@code 0 >= 0}이 참이라
     * 모든 날에 불이 켜진다 — 사전에 아직 아무것도 없는 키워드가 그렇다.
     *
     * <p>경계는 <b>포함</b>이다({@code >=}) — 계약이 "2배 이상"이라고 적었다.
     *
     * <p>{@code private}이 아닌 이유: 이 판정이 US3의 전부인데 DB를 띄워야만 검증되면 경계
     * 케이스를 굴려 볼 수 없다. {@code SearchDailyRuleTest}가 Testcontainers 없이 본다.
     */
    static List<SearchResponse.DailyPoint> toDaily(List<SearchRepository.DailyCount> counts) {
        if (counts.isEmpty()) {
            return List.of();
        }
        double average = counts.stream().mapToLong(SearchRepository.DailyCount::getDocCount).sum()
                / (double) TREND_DAYS;

        return counts.stream()
                .map(row -> new SearchResponse.DailyPoint(row.getObsDate(), row.getDocCount(),
                        row.getDocCount() > 0 && row.getDocCount() >= SPIKE_MULTIPLE * average))
                .toList();
    }

    /**
     * 결과 행에 대표 키워드 칩을 붙인다. <b>토픽마다 쿼리를 날리지 않는다</b> — 002
     * {@code CompanyTopicRepository.findKeywords(topicIds)}가 이미 쓰는 배치 패턴을 그대로 따른다.
     * 여기서 N+1이 새면 R-05의 쿼리 수 예산(8)이 바로 깨진다.
     *
     * <p>{@code articleHighlight}는 1차에 항상 null이다 — FR-011은 SHOULD이고 계약에 필드만 있다.
     */
    private List<SearchResponse.Item> toItems(List<SearchRepository.TopicHit> hits) {
        if (hits.isEmpty()) {
            return List.of();
        }
        List<Long> topicIds = hits.stream().map(SearchRepository.TopicHit::getId).toList();

        Map<Long, List<KeywordChip>> chips = new LinkedHashMap<>();
        for (CompanyTopicRepository.TopicKeyword row : companyTopicRepository.findKeywords(topicIds)) {
            chips.computeIfAbsent(row.getTopicId(), id -> new ArrayList<>())
                    .add(new KeywordChip(row.getKeywordId(), row.getTerm()));
        }

        return hits.stream()
                .map(hit -> new SearchResponse.Item(hit.getId(), hit.getOccurredOn(),
                        Countries.of(hit.getCountryCode()), hit.getIndustry(), hit.getTitle(),
                        hit.getDirection(), hit.getImpact(),
                        chips.getOrDefault(hit.getId(), List.of()), null))
                .toList();
    }

    /**
     * {@link KeywordMatcher}가 후보에서 정렬 값을 꺼내는 방법. 리포지토리 프로젝션 타입을
     * {@code KeywordMatcher}가 알지 않게 하려고 여기서 넣는다 — 그래야 그 클래스가 DB를 모르는
     * 순수 함수로 남고 Testcontainers 없이 검증된다(R-09).
     */
    private static KeywordMatcher.MatchInfo<SearchRepository.MatchedKeyword> matchInfo(List<String> queries) {
        return new KeywordMatcher.MatchInfo<>() {
            @Override
            public String term(SearchRepository.MatchedKeyword c) {
                return c.getTerm();
            }

            @Override
            public double similarity(SearchRepository.MatchedKeyword c) {
                return c.getSimilarity() == null ? 0 : c.getSimilarity();
            }

            @Override
            public int docFreq(SearchRepository.MatchedKeyword c) {
                return c.getDocFreq() == null ? 0 : c.getDocFreq();
            }

            @Override
            public List<String> queries(SearchRepository.MatchedKeyword c) {
                return queries;
            }
        };
    }

    /**
     * 1단계가 해소한 <b>단어 → 키워드 id</b> 대응을 정렬이 읽을 수 있는 문자열로 만든다
     * (계약 §6 · {@code SearchRepository.findTopics}의 {@code wordKeywords}).
     *
     * <p>형태는 {@code "1;2|5|"}다. 단어 사이는 {@code |}, 한 단어의 id 사이는 {@code ;}이고
     * <b>순서가 {@code words}와 같다</b>. 아무것도 잡지 못한 단어의 자리는 빈 문자열로 남는다 —
     * 자리를 비우지 않고 남겨야 SQL이 {@code with ordinality}로 단어와 짝을 맞출 수 있다.
     *
     * <p>입력은 <b>최종 매칭 키워드</b>({@code rankAndCap}을 거친 10개)다. 후보 전체가 아니다.
     * 2단계 {@code keywordIds}가 그 10개이므로, 정렬이 쓰는 집합과 조회가 쓰는 집합이 같아야 한다.
     *
     * <p>{@code getWords()}가 비어 있는 경우는 없다 — 어떤 단어에도 걸리지 않은 키워드는 1단계
     * 결과에 아예 오지 않는다. 그래도 방어해 둔다. 이 값이 null이면 정렬만 근사로 돌아가고 결과
     * 집합은 그대로이므로, 여기서 예외를 던져 검색 전체를 실패시킬 이유가 없다.
     */
    private static String wordKeywords(List<Word> words,
            List<SearchRepository.MatchedKeyword> matched) {
        Map<String, List<Long>> idsByWord = new LinkedHashMap<>();
        for (Word word : words) {
            idsByWord.put(word.text(), new ArrayList<>());
        }

        for (SearchRepository.MatchedKeyword keyword : matched) {
            String words0 = keyword.getWords();
            if (words0 == null) {
                continue;
            }
            for (String word : words0.split(SearchRepository.WORD_DELIMITER)) {
                List<Long> ids = idsByWord.get(word);
                // 1단계가 정규화된 단어를 그대로 되돌려 주므로 키가 맞는다. 맞지 않으면 그 단어는
                // 정렬에서 빠지고, 그건 이 변경 이전의 동작과 같다.
                if (ids != null && !ids.contains(keyword.getId())) {
                    ids.add(keyword.getId());
                }
            }
        }

        return words.stream()
                .map(word -> csv(idsByWord.get(word.text()), ";"))
                .reduce((a, b) -> a + "|" + b)
                .orElse("");
    }

    private static String csv(List<Long> ids) {
        return csv(ids, ",");
    }

    /** 기존 쉼표 이음을 일반화한 것. 구분자만 다르고 규칙은 같다. */
    private static String csv(List<Long> ids, String delimiter) {
        return ids.stream().map(String::valueOf).reduce((a, b) -> a + delimiter + b).orElse("");
    }

    private static String join(List<Word> words, java.util.function.Function<Word, String> part) {
        return words.stream().map(part).reduce((a, b) -> a + SearchRepository.WORD_DELIMITER + b).orElse("");
    }
}
