package com.penguinmilk.backend.replay;

import com.penguinmilk.backend.company.Company;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.Repository;
import org.springframework.data.repository.query.Param;

/**
 * {@code news_day_status} 읽기 — 날짜 선택기·시나리오 목록·{@code dayStatus}의 원천(009 FR-008·FR-013 · S19).
 *
 * <p>JPA 엔티티를 만들지 않는다. 이 표는 파이프라인(US1)이 쓰고 서빙은 읽기만 하므로
 * {@code topic/TopicQueryRepository}와 같은 모양 — {@code Repository<Company, Long>} 위에 네이티브 SQL —
 * 으로 둔다.
 *
 * <p><b>커서를 받지 않는다.</b> 이 패키지의 "모든 조회는 {@link AsOfCursor}를 첫 인자로"(package-info)는
 * <b>세션 안에서 보는 시장 자료</b>의 규칙이다. 백필 상태는 세션 자료가 아니라 "어느 날짜를 열 수
 * 있는가"라는 메타 정보이고, 미래 날짜가 새는 문제도 없다 — 없는 날은 행이 없을 뿐이다. 세션 자료는
 * 전부 {@link ReplayQueryRepository}에 있고 그쪽만 {@code ReplayQueryRepositoryTest}가 커서를 강제한다.
 */
public interface NewsDayStatusRepository extends Repository<Company, Long> {

    /** 한 나라의 그 날 상태 — {@code /api/news/topics}의 {@code dayStatus}. 행이 없으면 비어 있다. */
    @Query(value = """
            select topic_count
              from news_day_status
             where country_code = :country
               and occurred_on = :date
            """, nativeQuery = true)
    Optional<Integer> findTopicCount(@Param("country") String country, @Param("date") LocalDate date);

    /**
     * 그 날 다섯 나라 합 — 지구본·헤드라인·겹침의 {@code dayStatus}. 한 나라라도 행이 있으면 준비된
     * 날이다. 아무 행도 없으면 {@code sum}이 {@code null}이라 비어 있다.
     */
    @Query(value = """
            select sum(topic_count)::int
              from news_day_status
             where occurred_on = :date
            """, nativeQuery = true)
    Optional<Integer> sumTopicCount(@Param("date") LocalDate date);

    /** 백필이 끝난 날짜 전부, 오름차순 — 국가를 합쳐 날짜별 한 행. */
    interface DayRow {
        LocalDate getDate();

        int getTopicCount();
    }

    @Query(value = """
            select occurred_on as date, sum(topic_count)::int as topicCount
              from news_day_status
             group by occurred_on
             order by occurred_on
            """, nativeQuery = true)
    List<DayRow> findDays();

    /**
     * 그 구간에서 <b>어느 시장이든 열린 날</b>, 오름차순.
     *
     * <p>구간을 접을 때 쓴다(FR-014). 주말과 양국 동시 휴장일에는 토픽이 귀속되지 않아
     * {@code news_day_status} 행이 애초에 생기지 않으므로(007 FR-004), 그 날을 구멍으로 세면
     * 열람 가능 구간이 주말마다 끊겨 닷새짜리 조각 수십 개가 된다.
     *
     * <p>두 시장 행이 같은 날짜에 둘 있으므로 {@code distinct}로 접는다.
     *
     * <p>⚠️ <b>{@code List<LocalDate>}로 받지 않는다.</b> 네이티브 쿼리의 {@code date} 열은
     * {@code java.sql.Date}로 오고, Spring Data가 그것을 {@code List<LocalDate>}로 바꾸지 못해
     * {@code ConversionFailedException}으로 죽는다(2026-09-16 pm에서 {@code /api/news/coverage}가
     * 500으로 나갔다). {@link DayRow}와 같은 모양의 인터페이스 프로젝션으로 받는다.
     */
    interface TradingDayRow {
        LocalDate getDate();
    }

    @Query(value = """
            select distinct cal_date as date
              from market_calendar
             where is_trading_day
               and cal_date between :from and :to
             order by cal_date
            """, nativeQuery = true)
    List<TradingDayRow> findTradingDays(@Param("from") LocalDate from, @Param("to") LocalDate to);
}
