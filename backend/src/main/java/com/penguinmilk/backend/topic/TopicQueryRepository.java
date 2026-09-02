package com.penguinmilk.backend.topic;

import java.time.LocalDate;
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
}
