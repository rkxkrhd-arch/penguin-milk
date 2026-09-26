package com.penguinmilk.backend.search;

import com.penguinmilk.backend.company.Company;
import java.time.LocalDate;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/**
 * 006 검색의 <b>모든 네이티브 SQL</b>이 여기 있다(헌법 VI·R-09). 서비스는 조립만 한다.
 *
 * <p>엔티티는 {@link Company}에 붙였지만 이 리포지토리는 회사를 다루지 않는다 —
 * Spring Data가 리포지토리마다 엔티티 하나를 요구해서 아무 읽기 전용 엔티티를 빌린 것이다.
 * 조회는 전부 네이티브 SQL 프로젝션이다.
 *
 * <h4>단어 목록을 넘기는 방법</h4>
 * 검색어가 여러 단어일 수 있는데(`미국 금리`) 단어마다 쿼리를 날리면 R-05의 쿼리 수 예산이 깨진다.
 * 그래서 단어들을 <b>공백으로 이어</b> 한 문자열로 넘기고 SQL에서 {@code string_to_array(…, ' ')}로
 * 편다. 배열 파라미터 바인딩을 피하려는 것이다.
 *
 * <p>공백이 구분자로 안전한 이유: 단어는 애초에 공백으로 쪼갠 결과라 공백을 포함할 수 없다
 * ({@link KeywordMatcher#normalize}). 제어 문자 같은 것을 쓸 이유가 없다.
 *
 * <h4>유사 매칭이 인덱스를 타는 방법</h4>
 * {@code similarity(a, b) >= 0.4}만 쓰면 GIN 인덱스를 못 탄다. {@code %} 연산자는 타지만 임계가
 * GUC({@code pg_trgm.similarity_threshold}, 기본 0.3)에 묶인다. 그래서 <b>둘을 함께</b> 쓴다 —
 * {@code %}가 인덱스로 후보를 좁히고(0.3), {@code similarity >= :threshold}가 정확히 거른다(0.4).
 * 0.4 &gt; 0.3이라 인덱스 필터가 항상 상위집합이므로 결과가 새지 않는다.
 */
public interface SearchRepository extends JpaRepository<Company, Long> {

    /** 단어 목록을 잇는 구분자 — 정규화된 단어에는 공백이 없다. */
    String WORD_DELIMITER = " ";

    // ────────────────────────────────────────────────────────────────────────
    // SQL 조각 — 같은 조건을 두 번 쓰지 않기 위한 것
    //
    // 결과 목록과 건수는 **반드시 같은 조건**이어야 한다. 갈리면 화면이 `14건`이라 말하고
    // 13개를 그린다 — 사용자가 21번째를 못 찾는 것보다 나쁜, 조용한 거짓말이다. US1에서는
    // 조건이 세 벌(findTopics의 WHERE·ORDER BY, countTopics) 있었고 US2의 필터 다섯 개를
    // 그대로 더하면 다섯 벌이 됐다. 그래서 조각을 상수로 뽑아 **정의를 한 곳으로** 모았다.
    //
    // 애노테이션 값은 상수식이어야 하는데 텍스트 블록도 문자열 리터럴이라 상수이고,
    // 상수끼리의 연결도 상수다. 그래서 @Query에 그대로 이어 붙일 수 있다.
    // ────────────────────────────────────────────────────────────────────────

    /**
     * 계약 §3 <b>①~③</b>으로 잡힌 토픽 — 키워드 ∪ 업종명 ∪ 종목 별칭 관련.
     *
     * <p>제목(④)이 빠져 있는 것이 요점이다. 제목은 <b>2순위</b>라 정렬의 첫 키가 "이 조건으로
     * 잡혔는가"이고(§3 ④), 그래서 이 조각만 따로 필요하다.
     *
     * <p>{@code aliasCompanyId}는 검색어가 별칭일 때 결과를 <b>넓힌다</b>(FR-016) —
     * 좁히는 {@code scopeCompanyId}(FR-014)와 방향이 반대다. 자세한 표는
     * {@link SearchFilters} docblock에.
     *
     * <h4>참/거짓이 아니라 id 목록이다 ({@code S15P21E103-291})</h4>
     * 갈래마다 {@code t.id}·{@code t.industry}를 받아 쓰는 {@code EXISTS}였는데, 그러면 바깥
     * {@code topic} 행마다 다시 실행된다. 플래너는 그런 서브플랜의 선택도를 추정하지 못해
     * 기본값 0.5를 쓰고, {@code OR}로 묶이면 0.75가 된다 — 2026-09-21 pm 실측에서 행 추정이
     * 35,697인데 실제는 407이었고, 그 추정으로 매긴 비용 1,262,097이 JIT까지 불러 1,029ms가 됐다.
     *
     * <p>그래서 <b>바깥 행을 참조하지 않는 네 개의 {@code select}</b>로 바꿨다. 각각 한 번만
     * 돌고, {@link #MATCH_WHERE}가 {@code t.id in (…)}으로 받으면 플래너가 세미 조인으로 풀어
     * 실제에 가까운 행 수를 추정한다(502 대 408).
     *
     * <p>업종·별칭 갈래의 {@code <> ''}·{@code is not null} 가드는 값이 비었을 때 그 갈래를
     * {@code One-Time Filter: false}로 접게 한다. 없으면 검색어가 업종명이 아닐 때에도
     * {@code topic}을 한 번 더 훑는다.
     */
    String PRIMARY_IDS = """
        select tk.topic_id
          from topic_keyword tk
         where tk.keyword_id = any (case when :keywordIds = '' then '{}'::bigint[]
                                        else string_to_array(:keywordIds, ',')::bigint[] end)
        union
        select t2.id
          from topic t2
        where :industries <> ''
          and t2.industry = any (string_to_array(:industries, ','))
        union
        select tc.topic_id
          from topic_company tc
        where tc.company_id = cast(:aliasCompanyId as bigint)
        union
        select t3.id
          from topic t3
        where cast(:aliasCompanyId as bigint) is not null
           and t3.industry = (select c.industry from company c
                              where c.id = cast(:aliasCompanyId as bigint))""";

    /**
     * 계약 §3 <b>④</b> — 제목 부분 일치. 자모 유사는 1차에 없다({@code S15P21E103-128}).
     *
     * <p><b>{@code unnest}가 바깥이고 {@code topic}이 안쪽인 것이 요점이다.</b> 이 순서라야
     * {@code t4}에 닿는 시점에 패턴이 상수로 정해져 있고, 그때만 {@code idx_topic_title_trgm}이
     * 인덱스 조건으로 쓰인다. 이것을 {@code exists (… where t.title ilike …)}로 되돌리면
     * 제목이 바깥 행에서 오는 값이 되어 인덱스가 있어도 계획에서 사라지고, 행마다 본문을 읽는다
     * (2026-09-21 pm 실측 {@code loops=46943} · 46,763행을 꺼내서 버림).
     * {@code SearchQueryShapeIT}가 그 회귀를 인덱스 이름으로 잡는다.
     */
    String TITLE_IDS = """
        select t4.id
          from unnest(string_to_array(:words, ' ')) as w(text)
          join topic t4 on t4.title ilike '%' || w.text || '%'""";

    /**
     * 계약 §7 필터 — 전부 조합 가능하고 <b>기본 전체</b>(FR-005).
     *
     * <p>{@code null}이면 조건이 사라지는 형태({@code param is null or …})다. 조건을 자바에서
     * 문자열로 이어 붙이지 않는 이유: 그러면 쿼리 모양이 필터 조합마다 달라져 <b>플랜 캐시가
     * 조합 수만큼 갈리고</b>, 조합을 하나 놓쳤을 때 그 조합만 조용히 필터 없이 돈다.
     *
     * <p>{@code from}과 {@code on}은 동시에 채워지지 않는다 — {@code date}가 {@code period}를
     * 이기는 규칙을 {@link SearchFilters}가 이미 해소했다. 그래서 여기서는 둘을 그냥 얹는다.
     *
     * <p><b>{@code until}은 그 둘과 함께 걸린다</b>(006 FR-017). 기준 시점은 {@code period}·
     * {@code date}와 겨루는 셋째 축이 아니라 <b>그 위에 얹는 상한</b>이라서다. 이것이 없으면
     * {@code asOf}가 창의 시작만 옮겨 2020년 주차에서 2026년 기사가 딸려 온다.
     *
     * <p>{@code scopeCompanyId}의 "관련" 정의는 002 FR-017 그대로 — 직접 영향 ∪ 그 종목의 업종.
     * {@link #PRIMARY_IDS}의 별칭 분기와 <b>같은 조건이고 방향만 반대다</b>({@code is null or}
     * 대 {@code is not null and}). 한쪽만 고치면 검색 진입과 필터가 다른 집합을 보게 된다.
     *
     * <p><b>002 {@code CompanyTopicRepository.findRelated}와는 두 벌이다.</b> 그쪽은
     * {@code join company c} + {@code left join topic_company tc} 형태이고 여기는 {@code EXISTS}다 —
     * {@code join}을 쓰면 토픽이 종목 수만큼 불어나 {@code DISTINCT}가 필요해지고, 그건 R-04가
     * 구조로 막아 둔 중복이다. 조각을 공유하려면 002의 쿼리를 EXISTS로 다시 써야 해서
     * 그 스펙 담당자와 협의할 일이라 1차에 합치지 않았다. 의미는 같고 양쪽에 테스트가 있다.
     * 근거와 재검토 조건은 {@code contracts/search-matching.md} §7, 후속은 {@code S15P21E103-128}.
     */
    String FILTERS = """
            and (cast(:country as text) is null or t.country_code = cast(:country as text))
            and (cast(:industryFilter as text) is null or t.industry = cast(:industryFilter as text))
            and (cast(:fromDate as date) is null or t.occurred_on >= cast(:fromDate as date))
            and (cast(:untilDate as date) is null or t.occurred_on <= cast(:untilDate as date))
            and (cast(:onDate as date) is null or t.occurred_on = cast(:onDate as date))
            and (cast(:scopeCompanyId as bigint) is null
                 or exists (select 1 from topic_company tc
                            where tc.topic_id = t.id
                              and tc.company_id = cast(:scopeCompanyId as bigint))
                 or t.industry = (select c.industry from company c
                                  where c.id = cast(:scopeCompanyId as bigint)))""";

    /**
     * 결과 목록과 건수가 <b>공유하는</b> {@code where} 절. 이 상수가 하나라는 것이
     * "{@code N건}과 목록이 갈리지 않는다"의 근거다.
     *
     * <p>{@code t.industry is not null} — 라벨 없는 군집은 저장되되 노출되지 않는다(007 FR-014).
     * 계약 {@code TopicRow}가 {@code industry}를 필수로 요구하기도 한다. 002
     * {@code CompanyTopicRepository.findRelated}와 같은 규칙이다.
     */
    String MATCH_WHERE = """
        where t.industry is not null
          and t.id in (""" + PRIMARY_IDS + "\nunion\n" + TITLE_IDS + ")\n" + FILTERS;

    /** 1단계 결과 — 매칭된 키워드 하나(006 R-04). */
    interface MatchedKeyword {

        Long getId();

        String getTerm();

        Integer getDocFreq();

        Double getSimilarity();

        /**
         * 이 키워드를 잡은 <b>입력 단어들</b>을 공백으로 이은 것.
         *
         * <p>정렬의 "매칭된 검색 단어 수"(§6)가 이 대응을 쓴다. 이것이 없으면 그 수를 입력
         * 문자열로 다시 세게 되고, 그러면 <b>오타나 별칭으로 들어온 단어는 어느 토픽에서도
         * 세어지지 않는다</b> — {@code 반도채}는 {@code keyword.term ILIKE '%반도채%'}에 걸리지
         * 않는다. 1단계가 이미 그 단어를 {@code 반도체}로 해소해 두었는데 2단계가 그 사실을
         * 모르는 것이 문제였다({@code S15P21E103-128} ②).
         */
        String getWords();
    }

    /**
     * <b>1단계 — 매칭 키워드 후보</b>(R-04). 이 결과가 결과 목록·추이·공출현의 공통 입력이다.
     *
     * <p>대조는 계약 {@code search-matching.md} §3 ①②:
     * <ul>
     *   <li>{@code term ILIKE '%단어%'} — 부분 문자열. `반도` → `반도체`</li>
     *   <li>{@code term_jamo}(한글) 또는 {@code term}(비한글) 유사 일치. `반도채` → `반도체`</li>
     *   <li>{@code keyword_alias} <b>완전 일치</b> — 별칭은 "같은 것의 다른 이름"을 잇는 정확한 표이지
     *       검색 인덱스가 아니다. 부분·유사까지 허용하면 `fed`가 `federal`을 끌어와 정밀도가 무너진다</li>
     * </ul>
     *
     * <p>별칭이 대표 키워드로 접히므로, 키워드와 별칭이 동시에 매칭돼도({@code 금리} 입력 →
     * 키워드 `금리` + 별칭 `기준금리→금리`) {@code group by}가 한 줄로 합친다(spec Edge Case).
     *
     * <p><b>자르는 순서가 계약 순서와 같아야 한다.</b> 계약 §5는 완전 → 접두 → 부분 → 유사도 →
     * {@code doc_freq}다. 유사도만으로 잘라 놓고 나중에 자바에서 재정렬하면, 유사도가 높은 흐릿한
     * 후보가 유사도 낮은 <b>접두 일치를 밀어내고 잘려 나간다</b> — 재정렬해도 이미 없는 것은 못
     * 되살린다. 그래서 등급({@code tier})을 SQL에서 함께 계산해 같은 기준으로 자른다.
     *
     * <p>최종 정렬과 10개 상한은 {@link KeywordMatcher#rankAndCap}이 맡는다. SQL이 이미 같은 순서로
     * 주지만 계약의 주인은 그 순수 함수이고, 그래야 규칙을 DB 없이 검증할 수 있다(R-09).
     *
     * <h4>단어 대응을 함께 돌려준다</h4>
     * {@link MatchedKeyword#getWords()}가 "이 키워드를 잡은 입력 단어들"이다. 2단계 정렬이 그것을
     * 쓴다(§6).
     *
     * <p><b>{@code group by}를 풀지 않고 집계로 뽑는다.</b> 단어별 행을 그대로 내보내는 방법도
     * 있지만, 그러면 매칭 키워드 집계(§5)를 자바에서 다시 해야 하고 응답의 다른 세 필드
     * ({@code matchedKeywords}·{@code daily}·{@code relatedKeywords})가 모두 그 집합을 입력으로
     * 쓰므로 파급이 크다(R-04). {@code string_agg}면 집계를 그대로 두고도 대응이 남는다.
     *
     * <h4>2글자 단어는 바이그램 표로 ({@code S15P21E103-292})</h4>
     * 트라이그램은 3글자가 최소 단위다. {@code '%금리%'}에서는 온전한 조각을 하나도 못 만들어
     * {@code idx_keyword_term_trgm}을 타고도 {@code keyword} 18만 행을 전부 후보로 올렸다가 버린다
     * (2026-09-23 pm 실측 886ms, 4글자 {@code 삼성전자}는 같은 쿼리가 6ms). 인기 검색어 상위 500개 중
     * 11%가 2글자라 예외가 아니다. 그래서 {@code w}를 길이로 갈라, 2글자 부분 일치는
     * {@code keyword_bigram}(모든 키워드의 2글자 창을 미리 뽑아 둔 표, V10)에서 완전 일치로 찾는다.
     * {@code '%금리%'}와 같은 집합이고(80건 동일), 임시 표로 흉내 내 재 보니 913ms → 10.4ms였다.
     * 유사 매칭은 2.1ms라 길이와 무관하게 그대로 둔다.
     *
     * <p>플래그를 조건 안에 넣지 않고 목록을 가른 이유는 {@code S15P21E103-291}과 같다 — 실행 시점
     * 값은 인덱스 조건으로 내려가지 않는다.
     *
     * @param words 정규화된 단어들을 {@link #WORD_DELIMITER}로 이은 것
     * @param keys 같은 순서의 유사 매칭 키(한글이면 자모, 아니면 원문)
     * @param candidateCap 후보 상한 — 최종 10개보다 넉넉해야 한다
     */
    @Query(value = """
            with w as (
                select unnest(string_to_array(:words, ' ')) as text,
                       unnest(string_to_array(:keys,  ' ')) as key
            ),
            -- 길이로 가른다. 3글자 이상은 트라이그램 인덱스가 부분 일치를 받아 주지만, 2글자는
            -- 온전한 조각을 못 만들어 인덱스가 아무것도 걸러 주지 못한다(S15P21E103-292 · 금리 886ms).
            -- 플래그를 조건 안에 넣으면 인덱스 조건으로 내려가지 않으므로 목록 자체를 가른다.
            w_long as (select * from w where char_length(text) >= 3),
            w_short as (select * from w where char_length(text) = 2),
            direct as (
                select k.id, k.term, k.doc_freq,
                       min(case
                             when lower(k.term) = w.text                then 0
                             when k.term ilike w.text || '%'            then 1
                             when k.term ilike '%' || w.text || '%'     then 2
                             else 3
                           end) as tier,
                       max(case
                             when lower(k.term) = w.text then cast(1.0 as real)
                             else greatest(
                                 similarity(coalesce(k.term_jamo, ''), w.key),
                                 similarity(k.term, w.key))
                           end) as similarity,
                       -- 어느 단어가 이 키워드를 잡았는지 남긴다(§6 · MatchedKeyword.getWords)
                       string_agg(distinct w.text, ' ') as words
                from keyword k
                join w_long w on k.term ilike '%' || w.text || '%'
                       or (k.term_jamo % w.key and similarity(k.term_jamo, w.key) >= :threshold)
                       or (k.term      % w.key and similarity(k.term,      w.key) >= :threshold)
                group by k.id, k.term, k.doc_freq
            ),
            shortDirect as (
                -- 2글자 부분 일치는 keyword_bigram에서 완전 일치로 찾는다. '%금리%'와 같은 집합이다
                select k.id, k.term, k.doc_freq,
                       min(case
                             when lower(k.term) = w.text                then 0
                             when k.term ilike w.text || '%'            then 1
                             else 2
                           end) as tier,
                       max(case
                             when lower(k.term) = w.text then cast(1.0 as real)
                             else greatest(
                                 similarity(coalesce(k.term_jamo, ''), w.key),
                                 similarity(k.term, w.key))
                           end) as similarity,
                       string_agg(distinct w.text, ' ') as words
                from w_short w
                join keyword_bigram kb on kb.bigram = lower(w.text)
                join keyword k on k.id = kb.keyword_id
                group by k.id, k.term, k.doc_freq
            ),
            shortFuzzy as (
                -- 2글자 유사 일치. 오타 보정은 길이와 무관하게 그대로 둔다(2.1ms짜리다)
                select k.id, k.term, k.doc_freq, 3 as tier,
                       max(greatest(
                           similarity(coalesce(k.term_jamo, ''), w.key),
                           similarity(k.term, w.key))) as similarity,
                       string_agg(distinct w.text, ' ') as words
                from keyword k
                join w_short w on (k.term_jamo % w.key and similarity(k.term_jamo, w.key) >= :threshold)
                                or (k.term      % w.key and similarity(k.term,      w.key) >= :threshold)
                group by k.id, k.term, k.doc_freq
            ),
            viaAlias as (
                -- 별칭은 완전 일치로만 잡히므로 등급 0이다
                select k.id, k.term, k.doc_freq, 0 as tier, cast(1.0 as real) as similarity,
                       w.text as words
                from keyword_alias a
                join w on a.alias = w.text
                join keyword k on k.id = a.keyword_id
                where a.keyword_id is not null
            )
            select id as id, term as term, doc_freq as docFreq, max(similarity) as similarity,
                   string_agg(words, ' ') as words
            from (select * from direct
                  union all select * from shortDirect
                  union all select * from shortFuzzy
                  union all select * from viaAlias) m
            group by id, term, doc_freq
            order by min(tier) asc, max(similarity) desc, doc_freq desc, term
            limit :candidateCap
            """, nativeQuery = true)
    List<MatchedKeyword> findMatchedKeywords(@Param("words") String words,
                                             @Param("keys") String keys,
                                             @Param("threshold") double threshold,
                                             @Param("candidateCap") int candidateCap);

    /**
     * 검색어가 <b>종목</b> 별칭이면 그 종목 id(FR-016). 별칭은 완전 일치만.
     *
     * <p>여기서 시세·원화 환산을 하지 않는다 — {@code search}는 환율을 만질 수 없다(R-08).
     * id만 돌려주고 {@code company} 패키지에 값을 물어본다.
     */
    @Query(value = """
            select a.company_id
            from keyword_alias a
            join unnest(string_to_array(:words, ' ')) as w(text) on a.alias = w.text
            where a.company_id is not null
            limit 1
            """, nativeQuery = true)
    Long findCompanyIdByAlias(@Param("words") String words);

    /** 2단계 결과 — 결과 행 하나. 대표 키워드 칩은 별도 배치 조회로 붙인다(N+1 방지). */
    interface TopicHit {

        Long getId();

        LocalDate getOccurredOn();

        String getCountryCode();

        String getIndustry();

        String getTitle();

        String getDirection();

        String getImpact();
    }

    /**
     * <b>2단계 — 토픽을 한 번에</b>(R-04). 계약 {@code search-matching.md} §3 ①~④의 합집합.
     *
     * <p><b>{@code DISTINCT}가 없는 것이 요점이다.</b> {@code topic}을 기준으로 한 번만 조회하고
     * 조건을 {@code t.id in (…)}으로 붙이므로 한 토픽은 구조적으로 한 행이다(SC-007) —
     * {@code IN}은 세미 조인이라 안쪽이 같은 id를 몇 번 내든 바깥은 한 번만 나온다. 그래서
     * 안쪽 합집합도 {@code union all}이 아니라 <b>{@code union}</b>이어야 한다. 조인으로 붙였다면
     * 키워드 수만큼 행이 불어나 {@code DISTINCT}로 지워야 했을 텐데, 그건 증상을 지우는 방식이라
     * 조건이 하나 늘었을 때 중복이 새로 생겨도 아무도 모른다.
     *
     * <p>조건은 {@link #MATCH_WHERE} 하나이고 {@link #countTopics}가 <b>같은 상수</b>를 쓴다.
     * 필터(§7)도 그 안에 들어 있다 — 목록과 건수가 갈릴 방법이 없다.
     *
     * <h4>종목 관련 토픽도 합친다 (FR-016)</h4>
     * 검색어가 종목 별칭이면 바로가기만 띄우는 것이 아니라 <b>그 종목의 관련 토픽을 결과에 합친다</b>.
     * 관련의 정의는 002 FR-017 그대로 — 직접 영향({@code topic_company}) ∪ 그 종목의 업종.
     * `엔비디아`를 친 사람이 원하는 것은 그 종목 소식이지 `엔비디아`라는 <i>단어</i>가 붙은 토픽만이
     * 아니다(spec US1-10: "검색 `엔비디아` = 엔비디아 상세의 관련 뉴스").
     *
     * <h4>정렬 — 제목은 2순위다</h4>
     * 계약 §3이 제목 매칭을 <b>2순위</b>로 못박는다. 그래서 첫 번째 정렬 키가 "①~③으로 잡혔는가"다.
     * 이것이 없으면 제목에 두 단어가 우연히 들어간 토픽이 진짜 키워드 매칭 토픽을 밀어낸다.
     * 그 안에서 매칭 단어 수 → 최신순 → id 순이다. {@code id}는 같은 날짜의 순서를 결정적으로
     * 만드는 마지막 열쇠다 — 없으면 페이지 사이에서 행이 새거나 겹친다.
     *
     * <p>단어 수는 <b>1단계가 해소한 대응</b>으로 센다({@code wordKeywords}). 단어 문자열을
     * {@code keyword.term}과 다시 대조하면 오타나 별칭으로 들어온 단어가 어느 토픽에서도 세어지지
     * 않는다 — {@code 반도채 수출}에서 {@code 반도채}가 0이 되어, 두 단어를 다 가진 토픽과 한
     * 단어만 가진 토픽이 같은 점수를 받고 날짜순으로 섞였다({@code S15P21E103-128} ②).
     *
     * <p>제목 매칭은 그대로 문자열로 본다. 제목은 사전과 무관하므로 해소할 대응이 없다. 제목의
     * 자모 유사 매칭은 아직 없고 그것은 별개 항목이다({@code S15P21E103-128} ①).
     *
     * @param keywordIds 1단계 매칭 키워드 id를 쉼표로 이은 것. 없으면 빈 문자열
     * @param wordKeywords 같은 id를 <b>단어별로 나눠</b> 담은 것. 단어 사이는 {@code |},
     *     한 단어의 id 사이는 {@code ;}이고 <b>순서가 {@code words}와 같다</b>. 어떤 단어가
     *     아무것도 잡지 못했으면 그 자리는 빈 문자열이다. 합집합은 {@code keywordIds}와 같다 —
     *     같은 1단계 결과에서 만들기 때문이다({@code SearchService.wordKeywords})
     * @param industries 업종 코드를 쉼표로 이은 것(FR-002 ③ — 검색어가 업종명일 때 <b>넓힌다</b>).
     *     없으면 빈 문자열. 사용자가 고른 업종 <b>필터</b>는 {@code industryFilter}다
     * @param aliasCompanyId 검색어가 종목 별칭일 때 그 종목(FR-016 — <b>넓힌다</b>). 아니면 null
     * @param industryFilter 사용자가 고른 업종(FR-005 — <b>좁힌다</b>). 전체면 null
     * @param scopeCompanyId 002에서 진입한 종목 스코프(FR-014 — <b>좁힌다</b>). 전체면 null
     * @param limit {@code PAGE_SIZE + 1} — 21번째 행의 존재로 {@code hasMore}를 판정한다
     */
    @Query(value = """
            select t.id            as id,
                   t.occurred_on   as occurredOn,
                   t.country_code  as countryCode,
                   t.industry      as industry,
                   t.title         as title,
                   t.direction     as direction,
                   t.impact        as impact
            from topic t
            """ + MATCH_WHERE + """

            order by
                case when t.id in (""" + PRIMARY_IDS + """
                    ) then 0 else 1 end asc,
                (select count(*)
                 from unnest(string_to_array(:words, ' ')) with ordinality as w(text, pos)
                 join unnest(string_to_array(:wordKeywords, '|')) with ordinality as wk(ids, pos)
                   on wk.pos = w.pos
                 where t.title ilike '%' || w.text || '%'
                    or exists (select 1 from topic_keyword tk
                               where tk.topic_id = t.id
                                 and tk.keyword_id = any (
                                     case when wk.ids = '' then '{}'::bigint[]
                                          else string_to_array(wk.ids, ';')::bigint[] end))) desc,
                t.occurred_on desc,
                t.id desc
            limit :limit offset :offset
            """, nativeQuery = true)
    List<TopicHit> findTopics(@Param("words") String words,
                              @Param("wordKeywords") String wordKeywords,
                              @Param("keywordIds") String keywordIds,
                              @Param("industries") String industries,
                              @Param("aliasCompanyId") Long aliasCompanyId,
                              @Param("country") String country,
                              @Param("industryFilter") String industryFilter,
                              @Param("fromDate") LocalDate fromDate,
                              @Param("untilDate") LocalDate untilDate,
                              @Param("onDate") LocalDate onDate,
                              @Param("scopeCompanyId") Long scopeCompanyId,
                              @Param("limit") int limit,
                              @Param("offset") int offset);

    /**
     * {@link #findTopics}와 <b>같은 조건</b>의 건수. 화면의 `N건`이 여기서 온다(FR-003).
     *
     * <p>"같은 조건"이 주석의 약속이 아니라 <b>같은 상수</b>({@link #MATCH_WHERE})다. 조건이 갈리면
     * 화면이 `14건`이라 말하고 13개를 그린다 — 사용자는 그것을 검색이 틀렸다고 읽는다.
     */
    @Query(value = """
            select count(*)
            from topic t
            """ + MATCH_WHERE, nativeQuery = true)
    long countTopics(@Param("words") String words,
                     @Param("keywordIds") String keywordIds,
                     @Param("industries") String industries,
                     @Param("aliasCompanyId") Long aliasCompanyId,
                     @Param("country") String country,
                     @Param("industryFilter") String industryFilter,
                     @Param("fromDate") LocalDate fromDate,
                     @Param("untilDate") LocalDate untilDate,
                     @Param("onDate") LocalDate onDate,
                     @Param("scopeCompanyId") Long scopeCompanyId);

    /** 추이 그래프의 한 점 — 그날 매칭 키워드 전부의 문서 수 합. */
    interface DailyCount {

        LocalDate getObsDate();

        Long getDocCount();
    }

    /**
     * 매칭 키워드들의 일별 문서 수를 <b>날짜별로 합산</b>해 최근 90일(FR-007, 계약 §10).
     *
     * <p><b>키워드마다 따로 부르지 않는다.</b> 매칭 키워드는 최대 10개이고 각 90행이니 900행을
     * 자바로 끌어와 합치면 R-05의 쿼리 예산은 지켜도 메모리와 왕복이 낭비다. {@code group by}로
     * DB가 접어서 90행만 보낸다.
     *
     * <p><b>없는 날짜를 만들지 않는다.</b> 사전에 그날 행이 없으면 결과에도 없다 — 0으로 채워
     * 보내면 화면이 "그날 뉴스가 0건"이라고 그리는데, 실제로는 <b>집계가 아직 안 된 날</b>일 수도
     * 있다. 둘은 다르다. 007이 채우기 전 구간을 0으로 그리면 없는 사실을 보여 주는 것이 된다.
     * (급증 판정의 <b>분모</b>는 그와 별개로 창 전체다 — {@code SearchService.toDaily} 참고.)
     *
     * <p><b>미래 날짜를 자른다.</b> 스키마에 {@code obs_date}의 상한이 없어서 007의 타임존 사고나
     * 백필 실수로 내일 날짜가 들어올 수 있다. 그러면 그래프의 마지막 막대가 미래가 되고 평균도
     * 흔들린다 — 위쪽을 막지 않으면 "최근 90일"이라는 말이 성립하지 않는다.
     *
     * <p>{@code idx_keyword_daily_date}를 탄다 — 90일 창이 먼저 좁혀지고 그 안에서 키워드를 고른다.
     *
     * @param keywordIds 1단계 매칭 키워드 id를 쉼표로 이은 것. <b>빈 문자열이면 부르지 않는다</b>
     *     (서비스가 막는다 — 빈 배열을 얻으려고 쿼리를 날릴 이유가 없다)
     * @param days 창 길이. 계약 §10의 90
     * @param today 기준일. <b>{@code current_date}를 쓰지 않는다</b> — 그 값은 DB 세션 존을 따르고
     *     배포 컨테이너가 UTC면 KST 00~09시에 하루가 밀린다. 그러면 <b>같은 응답 안에서</b>
     *     결과 목록(컨트롤러가 KST로 고정)과 그래프의 기준일이 갈려 그래프만 어제까지 보인다.
     *     존을 고정하는 곳은 컨트롤러 하나이고 이 값은 거기서 온다({@link SearchFilters#today()})
     */
    @Query(value = """
            select d.obs_date as obsDate, sum(d.doc_count) as docCount
            from keyword_daily d
            where d.obs_date > cast(:today as date) - cast(:days as integer)
              and d.obs_date <= cast(:today as date)
              and d.keyword_id = any (string_to_array(:keywordIds, ',')::bigint[])
            group by d.obs_date
            order by d.obs_date
            """, nativeQuery = true)
    List<DailyCount> findDailyCounts(@Param("keywordIds") String keywordIds,
                                     @Param("days") int days,
                                     @Param("today") LocalDate today);

    /** 공출현 칩 하나. 여러 매칭 키워드에서 나오면 가장 좋은 순위로 접는다 — 아래 주석 참고. */
    interface RelatedKeyword {

        Long getId();

        String getTerm();

        Integer getRankBest();
    }

    /**
     * 매칭 키워드와 <b>함께 자주 언급된</b> 키워드 상위 N(FR-015).
     *
     * <p><b>{@code rank} 오름차순</b>이다 — 계약 §9가 그렇게 정했다. {@code score}가 아니다.
     * 목 데이터에서는 둘의 순서가 우연히 같지만 007이 실제 데이터를 채우면 갈릴 수 있다.
     *
     * <p>매칭 키워드가 여럿이면 같은 관련 키워드가 여러 번 나온다. 그때는 <b>가장 좋은 순위</b>
     * ({@code min(rank)})를 그 키워드의 순위로 본다 — 어느 한쪽에서 1순위였다면 그만큼 가까운 말이다.
     *
     * <p>매칭 키워드 자신은 제외한다 — `반도체`를 검색했는데 `함께 언급된: 반도체`가 뜨면 이상하다.
     * 결과에 섞지 않고 <b>제안</b>으로만 쓴다. 3개 미만이면 화면이 줄을 숨긴다(서비스가 판단).
     */
    @Query(value = """
            select k.id as id, k.term as term, min(r.rank) as rankBest
            from keyword_related r
            join keyword k on k.id = r.related_keyword_id
            where r.keyword_id = any (string_to_array(:keywordIds, ',')::bigint[])
              and r.related_keyword_id <> all (string_to_array(:keywordIds, ',')::bigint[])
            group by k.id, k.term
            order by min(r.rank) asc, max(r.score) desc, k.term
            limit :cap
            """, nativeQuery = true)
    List<RelatedKeyword> findRelatedKeywords(@Param("keywordIds") String keywordIds,
                                             @Param("cap") int cap);

    /**
     * 요즘 부쩍 늘어난 키워드 상위 N — 0건 화면의 제안(FR-009).
     *
     * <p><b>비율로 고른다</b>: {@code 최근 7일 합 ÷ 90일 일평균}(계약 §8). 절대 건수로 고르면
     * 늘 많이 나오는 말(`금리`·`실적`)만 영원히 제안된다 — "요즘"이라는 말이 무의미해진다.
     * 비율이면 조용하다가 튄 키워드가 올라온다.
     *
     * <p><b>0으로 나눌 일은 없다.</b> {@code having} 절이 최근 합이 0보다 큰 키워드만 남기고,
     * 최근 7일은 90일 창 <b>안에</b> 있으므로 최근 합 > 0이면 90일 합도 > 0이다. 최근에 한 건도
     * 없는 키워드가 "요즘 많이 언급된"에 오르는 것도 애초에 말이 안 된다.
     *
     * <p><b>검색어와 무관하다</b> — 사전에 없는 말을 친 사용자에게 "이 서비스에 무엇이 있는지"를
     * 알려 주는 유일한 창구다. 그래서 철자가 비슷한 키워드를 제안하지 않는다(FR-009): 사전에
     * 없는 검색어에 문자열 유사 제안은 엉뚱한 철자만 낸다.
     *
     * <p>동점 정렬에 {@code doc_freq}·{@code id}를 붙인다 — 없으면 순서가 실행마다 흔들려
     * 테스트가 재현되지 않는다.
     *
     * <h4>최근 창에 활동이 있는 키워드로 먼저 좁힌다 ({@code S15P21E103-293})</h4>
     * 종전에는 90일치 {@code keyword_daily} 전부를 {@code keyword}와 조인한 뒤 집계하고
     * {@code having}으로 걸렀다. 009 백필이 그 표를 205만 행으로 채운 뒤로 90일 창이 384,397행이
     * 됐고, 73,397개 그룹을 만들어 8,619개만 남기느라 조인과 집계가 디스크로 넘쳐 971ms였다
     * (2026-09-23 pm 실측). {@code having}이 남기는 것은 정의상 <b>최근 창에 행이 있는 키워드</b>이므로
     * 그 집합을 먼저 뽑고({@code active}, 14,131행 → 8,619개) 그 키워드의 90일만 집계한다.
     * 971ms → 354ms이고 상위 5 id가 같다. {@code keyword}는 집계가 끝난 8,619개에만 붙는다.
     * 이 쿼리를 부르는 두 곳은 {@link SpikingKeywordBoard}를 거치므로 이 값은 캐시 미스 때의 비용이다.
     *
     * @param today 기준일. {@code current_date}를 쓰지 않는 이유는 {@link #findDailyCounts} 참고
     * @param windowDays 평균을 재는 창. 계약 §8의 90
     * @param recentDays 급증을 보는 창. 계약 §8의 7
     * @param cap 상위 몇 개. 계약 §8의 3
     */
    @Query(value = """
            with active as (
                select distinct keyword_id
                from keyword_daily
                where obs_date > cast(:today as date) - cast(:recentDays as integer)
                  and obs_date <= cast(:today as date)
            ),
            agg as (
                select d.keyword_id,
                       sum(case when d.obs_date > cast(:today as date) - cast(:recentDays as integer)
                                then d.doc_count else 0 end) as recent,
                       sum(d.doc_count) as total
                from keyword_daily d
                join active a on a.keyword_id = d.keyword_id
                where d.obs_date > cast(:today as date) - cast(:windowDays as integer)
                  and d.obs_date <= cast(:today as date)
                group by d.keyword_id
            )
            select k.id as id, k.term as term
            from agg
            join keyword k on k.id = agg.keyword_id
            where agg.recent > 0
            order by agg.recent::numeric / (agg.total::numeric / cast(:windowDays as integer)) desc,
                     k.doc_freq desc, k.id
            limit :cap
            """, nativeQuery = true)
    List<KeywordRef> findSpikingKeywords(@Param("today") LocalDate today,
                                         @Param("windowDays") int windowDays,
                                         @Param("recentDays") int recentDays,
                                         @Param("cap") int cap);

    /** 제안 칩 하나 — 001 계약 {@code KeywordChip}. */
    interface KeywordRef {

        Long getId();

        String getTerm();
    }
}
