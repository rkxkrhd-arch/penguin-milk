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

    /** 1단계 결과 — 매칭된 키워드 하나(006 R-04). */
    interface MatchedKeyword {

        Long getId();

        String getTerm();

        Integer getDocFreq();

        Double getSimilarity();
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
     * @param words 정규화된 단어들을 {@link #WORD_DELIMITER}로 이은 것
     * @param keys 같은 순서의 유사 매칭 키(한글이면 자모, 아니면 원문)
     * @param candidateCap 후보 상한 — 최종 10개보다 넉넉해야 한다
     */
    @Query(value = """
            with w as (
                select unnest(string_to_array(:words, ' ')) as text,
                       unnest(string_to_array(:keys,  ' ')) as key
            ),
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
                           end) as similarity
                from keyword k
                join w on k.term ilike '%' || w.text || '%'
                       or (k.term_jamo % w.key and similarity(k.term_jamo, w.key) >= :threshold)
                       or (k.term      % w.key and similarity(k.term,      w.key) >= :threshold)
                group by k.id, k.term, k.doc_freq
            ),
            viaAlias as (
                -- 별칭은 완전 일치로만 잡히므로 등급 0이다
                select k.id, k.term, k.doc_freq, 0 as tier, cast(1.0 as real) as similarity
                from keyword_alias a
                join w on a.alias = w.text
                join keyword k on k.id = a.keyword_id
                where a.keyword_id is not null
            )
            select id as id, term as term, doc_freq as docFreq, max(similarity) as similarity
            from (select * from direct union all select * from viaAlias) m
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
     * 조건은 {@code EXISTS}로 붙이므로 한 토픽은 구조적으로 한 행이다(SC-007). 조인으로 붙였다면
     * 키워드 수만큼 행이 불어나 {@code DISTINCT}로 지워야 했을 텐데, 그건 증상을 지우는 방식이라
     * 조건이 하나 늘었을 때 중복이 새로 생겨도 아무도 모른다.
     *
     * <p>{@code t.industry is not null} — 라벨 없는 군집은 저장되되 노출되지 않는다(007 FR-014).
     * 계약 {@code TopicRow}가 {@code industry}를 필수로 요구하기도 한다. 002
     * {@code CompanyTopicRepository.findRelated}와 같은 규칙이다.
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
     * <p>단어 수 계산은 <b>근사</b>다: 해소된 키워드 id가 아니라 단어 문자열로 다시 본다. 정렬에만
     * 쓰이고, 오타·별칭으로 들어온 단어는 어차피 모든 토픽에서 0이라 순서가 날짜순으로 자연스럽게
     * 무너진다. 정확히 하려면 단어→키워드 매핑을 1단계에서 들고 나와야 하는데 그 값을 쓰는 곳이
     * 여기뿐이라 값이 맞지 않는다.
     *
     * @param keywordIds 1단계 매칭 키워드 id를 쉼표로 이은 것. 없으면 빈 문자열
     * @param industries 업종 코드를 쉼표로 이은 것(FR-002 ③). 없으면 빈 문자열
     * @param companyId 검색어가 종목 별칭일 때 그 종목(FR-016). 아니면 null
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
            where t.industry is not null
              and (
                  exists (select 1 from topic_keyword tk
                          where tk.topic_id = t.id
                            and tk.keyword_id = any (case when :keywordIds = '' then '{}'::bigint[]
                                                          else string_to_array(:keywordIds, ',')::bigint[] end))
               or t.industry = any (case when :industries = '' then '{}'::text[]
                                         else string_to_array(:industries, ',') end)
               or (cast(:companyId as bigint) is not null
                   and (exists (select 1 from topic_company tc
                                where tc.topic_id = t.id and tc.company_id = cast(:companyId as bigint))
                     or t.industry = (select c.industry from company c
                                      where c.id = cast(:companyId as bigint))))
               or exists (select 1 from unnest(string_to_array(:words, ' ')) as w(text)
                          where t.title ilike '%' || w.text || '%')
              )
            order by
                case when exists (select 1 from topic_keyword tk
                                  where tk.topic_id = t.id
                                    and tk.keyword_id = any (case when :keywordIds = '' then '{}'::bigint[]
                                                                  else string_to_array(:keywordIds, ',')::bigint[] end))
                       or t.industry = any (case when :industries = '' then '{}'::text[]
                                                 else string_to_array(:industries, ',') end)
                       or (cast(:companyId as bigint) is not null
                           and (exists (select 1 from topic_company tc
                                        where tc.topic_id = t.id and tc.company_id = cast(:companyId as bigint))
                             or t.industry = (select c.industry from company c
                                              where c.id = cast(:companyId as bigint))))
                     then 0 else 1 end asc,
                (select count(*) from unnest(string_to_array(:words, ' ')) as w(text)
                 where t.title ilike '%' || w.text || '%'
                    or exists (select 1 from topic_keyword tk
                               join keyword k on k.id = tk.keyword_id
                               where tk.topic_id = t.id and k.term ilike '%' || w.text || '%')) desc,
                t.occurred_on desc,
                t.id desc
            limit :limit offset :offset
            """, nativeQuery = true)
    List<TopicHit> findTopics(@Param("words") String words,
                              @Param("keywordIds") String keywordIds,
                              @Param("industries") String industries,
                              @Param("companyId") Long companyId,
                              @Param("limit") int limit,
                              @Param("offset") int offset);

    /** {@link #findTopics}와 <b>같은 조건</b>의 건수. 화면의 `N건`이 여기서 온다(FR-003). */
    @Query(value = """
            select count(*)
            from topic t
            where t.industry is not null
              and (
                  exists (select 1 from topic_keyword tk
                          where tk.topic_id = t.id
                            and tk.keyword_id = any (case when :keywordIds = '' then '{}'::bigint[]
                                                          else string_to_array(:keywordIds, ',')::bigint[] end))
               or t.industry = any (case when :industries = '' then '{}'::text[]
                                         else string_to_array(:industries, ',') end)
               or (cast(:companyId as bigint) is not null
                   and (exists (select 1 from topic_company tc
                                where tc.topic_id = t.id and tc.company_id = cast(:companyId as bigint))
                     or t.industry = (select c.industry from company c
                                      where c.id = cast(:companyId as bigint))))
               or exists (select 1 from unnest(string_to_array(:words, ' ')) as w(text)
                          where t.title ilike '%' || w.text || '%')
              )
            """, nativeQuery = true)
    long countTopics(@Param("words") String words,
                     @Param("keywordIds") String keywordIds,
                     @Param("industries") String industries,
                     @Param("companyId") Long companyId);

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
}
