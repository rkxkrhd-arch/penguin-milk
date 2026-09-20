package com.penguinmilk.backend.topic;

import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.Repository;
import org.springframework.data.repository.query.Param;

import com.penguinmilk.backend.company.Company;

/**
 * 005 뉴스 페이지의 토픽 조회 — {@code specs/005-news-globe/data-model.md}.
 *
 * <p><b>{@code topic}·{@code topic_article}·{@code topic_company}·{@code topic_keyword}에
 * JPA 엔티티를 만들지 않는다</b>(헌법 I · 001 FR-027). 001이 스키마를 소유하고 005는 읽기만 한다.
 * 002 {@code company/CompanyTopicRepository}가 같은 이유로 같은 형태다 —
 * {@code Repository<Company, Long>} 위에 네이티브 SQL만 얹는다.
 *
 * <p>이 인터페이스는 <b>스토리마다 쿼리를 더해 간다.</b> 지금은 US1(국가별 건수)과
 * 모든 스토리가 쓰는 날짜 결정만 있다. 한 번에 다 적어 두면 어느 쿼리가 실제로 쓰이는지
 * 모른 채 추측한 것이 남는다.
 */
public interface TopicQueryRepository extends Repository<Company, Long> {

    /**
     * 화면에 내보낼 수 있는 가장 최근 날짜 (FR-011).
     *
     * <p><b>{@code industry IS NOT NULL}이 핵심이다.</b> 업종 라벨이 없는 군집도 저장되지만
     * 미노출이고(007 FR-014), 그 행이 {@code max}를 이기면 <b>전 국가 0건인 날짜</b>가 뽑힌다 —
     * 지구본 툴팁이 전부 `0`이 되고 패널이 비는데 에러는 나지 않는다.
     *
     * <p>날짜를 국가별로 나누지 않는 이유는 {@link NewsDateResolver} 문서에 있다.
     */
    @Query(value = "select max(occurred_on) from topic where industry is not null", nativeQuery = true)
    Optional<LocalDate> findLatestPublishableDate();

    /**
     * 그 날짜의 국가별 토픽 건수 (US1 T022 · FR-004).
     *
     * <p><b>{@code count(distinct industry)}가 핵심이다.</b> 패널은 업종당 1건만 그리므로
     * (FR-008) 행을 그대로 세면 툴팁이 `5건`인데 카드가 2장인 상황이 생긴다 —
     * SC-007이 요구하는 것은 <b>툴팁 건수 = 실제로 그려지는 카드 수</b>다.
     *
     * <p>{@code industry is not null}은 미노출 토픽을 뺀다(007 FR-014).
     * {@code distinct}가 이미 NULL을 세지 않지만, 조건을 명시해야 의도가 읽힌다.
     *
     * <p>토픽이 0건인 국가는 <b>행 자체가 없다.</b> 계약은 항상 5행을 요구하므로
     * 빠진 국가를 0으로 채우는 것은 {@code NewsGlobeService}가 한다 — SQL에 5개국을
     * 하드코딩하면 국가 목록이 두 곳에 생긴다.
     */
    @Query(value = """
            select country_code as countryCode, count(distinct industry) as topicCount
              from topic
             where occurred_on = :date
               and industry is not null
             group by country_code
            """, nativeQuery = true)
    List<CountryTopicCount> countByCountry(@Param("date") LocalDate date);

    /** 국가별 토픽 건수 한 행. {@code topicCount}는 <b>업종당 1건으로 접은 뒤</b>의 수다. */
    interface CountryTopicCount {
        String getCountryCode();

        int getTopicCount();
    }

    /** 업종별 토픽 건수 + 그 업종 토픽이 있는 국가 (US5 T068 · FR-022·023). */
    interface IndustryTopicCount {
        String getIndustry();

        int getTopicCount();

        /** 쉼표로 이은 국가 코드 — 배열 projection이 드라이버마다 달라 문자열로 받는다. */
        String getCountryCodes();
    }

    /**
     * 업종 × 국가 집계 (US5 T068 · FR-022의 `K업종` · FR-023의 호버 강조).
     *
     * <p><b>업종 합계만으로는 FR-023을 만들 수 없다.</b> "그 업종 토픽이 있는 국가 마커만 밝게"
     * 하려면 업종당 어느 국가에 있는지가 필요하다 — 그래서 {@code string_agg}으로 국가를 함께 담는다.
     *
     * <p><b>0건 업종은 행이 없다.</b> 화면이 그리지 않으므로 담을 이유가 없고,
     * 계약도 {@code count: minimum 1}이다.
     *
     * <p>건수는 국가별 집계와 같은 규칙이다 — {@code industry is not null}로 미노출분을 빼되,
     * 여기서는 업종이 이미 그룹 키라 {@code distinct}가 필요 없다.
     */
    @Query(value = """
            select industry,
                   count(*)                                as topicCount,
                   string_agg(distinct country_code, ',')  as countryCodes
              from topic
             where occurred_on = :date
               and industry is not null
             group by industry
             order by count(*) desc, industry
            """, nativeQuery = true)
    List<IndustryTopicCount> countByIndustry(@Param("date") LocalDate date);

    /** 브리핑 패널 카드 한 장의 원본 행 (US2 T039). */
    interface TopicCardRow {
        Long getId();

        String getIndustry();

        String getDirection();

        String getImpact();

        /** {@code null}이면 폴백 — 서비스가 대표 키워드로 제목을 만든다(FR-015). */
        String getTitle();

        String getSummary();
    }

    /**
     * 한 국가의 그 날 토픽 카드 (US2 · FR-008·009 · data-model.md §1-2).
     *
     * <p><b>{@code distinct on (industry)}으로 업종당 1건을 한 번에 뽑는다.</b> 애플리케이션에서
     * 전부 읽어 접으면 업종 6개짜리 화면을 위해 그 날 토픽 전부를 끌어오게 된다.
     *
     * <p>정렬이 <b>결정적</b>이어야 한다({@code confidence} 내림차순, 동점이면 {@code id}
     * 내림차순) — 안 그러면 새로고침마다 카드 순서가 바뀐다(research.md R-07).
     * {@code distinct on}의 내부 정렬과 바깥 정렬이 달라야 해서 서브쿼리로 감쌌다.
     *
     * <p><b>저확신 토픽 가드를 따로 두지 않는다.</b> 007이 확신 임계(0.4) 미만이면 업종 라벨을
     * 붙이지 않으므로({@code ai/batch/mapping.py} · {@code persist.py}) {@code industry is not null}이
     * 이미 그 가드다. 여기에 임계값을 또 쓰면 상수가 Python과 Java 두 곳에 생기고,
     * 007이 튜닝할 때 한쪽만 바뀐다.
     */
    @Query(value = """
            select id, industry, direction, impact, title, summary
              from (
                select distinct on (industry)
                       id, industry, direction, impact, title, summary, confidence
                  from topic
                 where occurred_on = :date
                   and country_code = :country
                   and industry is not null
                 order by industry, confidence desc, id desc
              ) picked
             order by confidence desc, id desc
             limit :maxCards
            """, nativeQuery = true)
    List<TopicCardRow> findCards(@Param("date") LocalDate date,
                                 @Param("country") String country,
                                 @Param("maxCards") int maxCards);

    /** 헤드라인 한 줄의 원본 행 (`/api/news/headlines`). 카드 행 + 국가 + 기사 수. */
    interface HeadlineRow extends TopicCardRow {
        String getCountryCode();

        int getArticleCount();
    }

    /**
     * 오늘 <b>기사가 가장 많이 붙은</b> 토픽 (`/api/news/headlines` · 005 FR-037).
     *
     * <p><b>{@link #findCards}와 무엇이 다른가.</b> 저쪽은 한 국가 안에서 업종당 1건을 골라
     * 브리핑 패널의 6칸을 고르게 채우는 쿼리다. 이쪽은 <b>국가도 업종도 좁히지 않고</b>
     * 그 날 전체에서 가장 크게 다뤄진 것을 뽑는다 — 답하는 질문이 다르므로 쿼리도 다르다.
     * {@code distinct on}으로 합치려다 보면 어느 한쪽의 규칙이 반드시 망가진다.
     *
     * <p><b>정렬 기준이 기사 수인 것이 이 경로의 전부다.</b> 여러 매체가 같은 사건을 얼마나
     * 물었는지가 곧 "오늘 제일 큰 뉴스"이고, 그 수는 007이 군집을 만들며 이미 적어 둔 값이라
     * (`topic_article`) 서빙 경로에서 새로 계산할 것이 없다.
     *
     * <p><b>동점은 {@code confidence} → {@code id} 내림차순으로 가른다.</b> 시드 데이터처럼
     * 기사 수가 평평한 날에도 순서가 <b>결정적</b>이어야 한다 — 안 그러면 새로고침마다 헤드라인이
     * 바뀌고, 그 흔들림은 재현이 안 돼 버그로 접수되지도 않는다({@link #findCards}와 같은 판단).
     *
     * <p>{@code join}이 아니라 {@code left join} + {@code count(a.id)}인 이유: 기사가 0건인
     * 토픽도 세어야 <b>기사 수 0이 최하위로 밀리는</b> 것이지, 조인으로 빼 버리면 그 토픽은
     * 존재 자체가 사라진다. 계약이 {@code articleCount} 최소를 1로 둔 것은 그런 토픽이 상위
     * {@code limit} 안에 들 일이 없기 때문이고, 들었다면 그 날은 기사가 하나도 없는 날이다.
     */
    @Query(value = """
            select t.id            as id,
                   t.country_code  as countryCode,
                   t.industry      as industry,
                   t.direction     as direction,
                   t.impact        as impact,
                   t.title         as title,
                   t.summary       as summary,
                   count(a.id)     as articleCount
              from topic t
              left join topic_article a on a.topic_id = t.id
             where t.occurred_on = :date
               and t.industry is not null
             group by t.id
             order by count(a.id) desc, t.confidence desc, t.id desc
             limit :limit
            """, nativeQuery = true)
    List<HeadlineRow> findHeadlines(@Param("date") LocalDate date, @Param("limit") int limit);

    /** 토픽별 대표 키워드 — 001 계약 {@code KeywordChip}. */
    interface TopicKeyword {
        Long getTopicId();

        Long getKeywordId();

        String getTerm();
    }

    /**
     * 여러 토픽의 대표 키워드를 <b>한 번에</b> (N+1 금지). 토픽당 상위 8개까지 저장돼 있다(007 FR-008).
     * 002 {@code CompanyTopicRepository.findKeywords}와 같은 형태다 — 같은 테이블을 같은 방식으로 읽는다.
     */
    @Query(value = """
            select tk.topic_id as topicId, k.id as keywordId, k.term as term
            from topic_keyword tk
            join keyword k on k.id = tk.keyword_id
            where tk.topic_id in (:topicIds)
            order by tk.topic_id, tk.weight desc
            """, nativeQuery = true)
    List<TopicKeyword> findKeywords(@Param("topicIds") Collection<Long> topicIds);

    /** 겹침 후보 종목의 하루치 가격·거래량 (US5 T069). */
    interface OverlapBar {
        Long getCompanyId();

        String getMarket();

        String getCode();

        String getName();

        String getIndustry();

        String getCurrency();

        java.time.LocalDate getTradeDate();

        java.math.BigDecimal getCloseLocal();

        long getVolume();
    }

    /**
     * 그 날 토픽이 붙은 종목들의 최근 거래 이력 (US5 T069 · FR-024).
     *
     * <p><b>후보를 토픽 연결로 먼저 좁힌다.</b> 전 종목의 거래량 배수를 구한 뒤 토픽과
     * 교집합을 내면 48종목 × 21일을 다 읽게 된다 — 겹침 카드는 최대 3장이다.
     *
     * <p>{@code VolumeRatio.WINDOW}(20)에 당일을 더해 21거래일이 필요하고, 휴장이 끼므로
     * 달력일로 넉넉히 훑는다. 거래일 판정은 <b>행이 있는 날</b>이다.
     */
    @Query(value = """
            select c.id        as companyId,
                   c.market, c.code, c.name, c.industry, c.currency,
                   p.trade_date  as tradeDate,
                   p.close_local as closeLocal,
                   p.volume      as volume
              from topic_company tc
              join topic t   on t.id = tc.topic_id
              join company c on c.id = tc.company_id
              join daily_price p on p.company_id = c.id
             where t.occurred_on = :date
               and t.industry is not null
               and p.trade_date between :from and :date
             group by c.id, c.market, c.code, c.name, c.industry, c.currency,
                      p.trade_date, p.close_local, p.volume
             order by c.id, p.trade_date
            """, nativeQuery = true)
    List<OverlapBar> findOverlapBars(@Param("date") LocalDate date, @Param("from") LocalDate from);

    /** 그 날 종목별 토픽 건수 — 겹침 카드의 `토픽 N건`. */
    interface CompanyTopicCount {
        Long getCompanyId();

        int getTopicCount();
    }

    @Query(value = """
            select tc.company_id as companyId, count(distinct t.id) as topicCount
              from topic_company tc
              join topic t on t.id = tc.topic_id
             where t.occurred_on = :date
               and t.industry is not null
             group by tc.company_id
            """, nativeQuery = true)
    List<CompanyTopicCount> countTopicsByCompany(@Param("date") LocalDate date);

    /** {@link com.penguinmilk.backend.topic.calc.IndustryChange}에 넘길 종가 한 행. */
    interface IndustryClose {
        String getTicker();

        LocalDate getTradeDate();

        java.math.BigDecimal getCloseLocal();
    }

    /**
     * 업종 평균 등락률·스파크라인의 원본 (data-model.md §2).
     *
     * <p><b>시장 범위는 호출자가 정한다</b> — 미국 토픽은 {@code US}, 국내는 {@code KR},
     * 열람 전용국(cn·jp·de)은 <b>둘 다</b>. 등락률은 비율이라 통화가 섞여도 평균이 성립한다.
     *
     * <p>스파크라인이 5거래일이라 전일 종가까지 6일이 필요하고, 휴장이 끼면 더 거슬러 올라가야
     * 한다. 넉넉히 {@code from}부터 훑고 거래일 판정은 <b>행이 있는 날</b>로 대신한다 —
     * {@code market_calendar}를 보지 않는 이유다(data-model.md §0).
     */
    /** 레포트 머리 — 토픽 1건. 업종 라벨이 없으면 <b>행이 오지 않는다</b>(404). */
    interface TopicHead {
        Long getId();

        java.time.LocalDate getOccurredOn();

        String getCountryCode();

        String getIndustry();

        String getDirection();

        String getImpact();

        String getTitle();

        String getSummary();
    }

    /**
     * 레포트 한 건 (US3 T052 · FR-012).
     *
     * <p><b>{@code industry is not null}이 404의 근거다.</b> 업종 라벨 없는 토픽은 저장돼 있지만
     * 열 수 없다(007 FR-014) — 화면이 업종 배지를 첫 칸에 그리므로 라벨 없이는 레포트가 성립하지 않는다.
     * 확신 임계 미달분도 같은 경로로 걸러진다({@code ai/common/config.py INDIRECT_MIN_CONF}).
     */
    @Query(value = """
            select id, occurred_on as occurredOn, country_code as countryCode,
                   industry, direction, impact, title, summary
              from topic
             where id = :topicId
               and industry is not null
            """, nativeQuery = true)
    Optional<TopicHead> findReportHead(@Param("topicId") Long topicId);

    /** 근거 기사 한 행. <b>본문 컬럼이 없다</b> — 스키마에 아예 없다(FR-013 · SC-004). */
    interface ArticleRow {
        String getTitle();

        String getSource();

        String getSourceCountry();

        /**
         * ⚠️ {@code Instant}다. {@code TIMESTAMPTZ}를 JDBC가 {@code Instant}로 주는데
         * projection을 {@code OffsetDateTime}으로 선언하면 Spring Data가 변환기를 못 찾아
         * <b>런타임 500</b>이 난다(컴파일은 통과한다).
         */
        java.time.Instant getPublishedAt();

        java.math.BigDecimal getTone();

        String getUrl();
    }

    /**
     * 토픽의 근거 기사. 발행국 그룹핑은 서비스가 한다 — SQL에서 묶으면 톤 평균을 두 번 계산하게 된다.
     * 최신순이라 그룹 안에서도 최신 기사가 먼저 보인다.
     */
    @Query(value = """
            select title, source, source_country as sourceCountry,
                   published_at as publishedAt, tone, url
              from topic_article
             where topic_id = :topicId
             order by published_at desc
            """, nativeQuery = true)
    List<ArticleRow> findArticles(@Param("topicId") Long topicId);

    /** 영향 종목 후보 한 행. {@code direct}는 {@code topic_company}로 직접 연결됐는가. */
    interface CompanyCandidate {
        Long getId();

        String getMarket();

        String getCode();

        String getName();

        String getIndustry();

        String getCurrency();

        boolean getDirect();
    }

    /**
     * 영향 종목 후보 (FR-016 · data-model.md §3).
     *
     * <p><b>직접 연결과 같은 업종 후보를 한 번에 가져와 애플리케이션이 고른다.</b>
     * SQL에서 "직접이 있으면 직접, 없으면 업종"을 쓰면 {@code case}와 {@code exists}가 겹쳐
     * 읽기 어려워지고, 그 선택 규칙은 {@link com.penguinmilk.backend.topic.calc.ImpactedCompanies}가
     * 테스트와 함께 소유하는 편이 낫다.
     */
    @Query(value = """
            select c.id, c.market, c.code, c.name, c.industry, c.currency,
                   (tc.topic_id is not null) as direct
              from company c
              left join topic_company tc on tc.company_id = c.id and tc.topic_id = :topicId
             where tc.topic_id is not null
                or c.industry = :industry
            """, nativeQuery = true)
    List<CompanyCandidate> findCompanyCandidates(@Param("topicId") Long topicId,
                                                 @Param("industry") String industry);

    @Query(value = """
            select c.market || ':' || c.code as ticker,
                   p.trade_date              as tradeDate,
                   p.close_local             as closeLocal
              from daily_price p
              join company c on c.id = p.company_id
             where c.industry = :industry
               and c.market in (:markets)
               and p.trade_date between :from and :date
             order by c.id, p.trade_date
            """, nativeQuery = true)
    List<IndustryClose> findIndustryCloses(@Param("industry") String industry,
                                           @Param("markets") Collection<String> markets,
                                           @Param("from") LocalDate from,
                                           @Param("date") LocalDate date);
}
