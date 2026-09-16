package com.penguinmilk.backend.replay;

import static org.assertj.core.api.Assertions.assertThat;

import com.penguinmilk.backend.replay.dto.NewsDayStatus;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import java.time.LocalDate;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

/**
 * 009 S19 — {@code news_day_status} 읽기 셋: 한 나라의 날 · 다섯 나라 합 · 날짜 전부.
 *
 * <p>"행이 없다"와 "행이 있는데 0건"이 다르게 나와야 한다(FR-013). {@code sum}이 빈 결과에서 {@code null}을
 * 주는 것에 기대므로 그 사실을 여기서 굳힌다.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("seed")
@Transactional
class NewsDayStatusRepositoryTest extends PostgresRedisContainers {

    private static final LocalDate D1 = LocalDate.of(2020, 3, 9);
    private static final LocalDate D2 = LocalDate.of(2020, 3, 10);
    private static final LocalDate D3 = LocalDate.of(2020, 3, 11);

    @Autowired private NewsDayStatusRepository repository;
    @Autowired private NewsDayStatusReader reader;
    @Autowired private NewsCoverageService coverage;
    @Autowired private JdbcTemplate jdbc;

    @BeforeEach
    void rows() {
        jdbc.update("delete from news_day_status");
        insert("kr", D1, 3);
        insert("us", D1, 2);
        insert("kr", D3, 0);
    }

    private void insert(String country, LocalDate on, int count) {
        jdbc.update("""
                insert into news_day_status (country_code, occurred_on, topic_count, completed_at, source)
                values (?, ?, ?, now(), 'backfill')
                """, country, on, count);
    }

    @Test
    @DisplayName("한 나라의 그 날 — 행이 있으면 건수, 없으면 비어 있다")
    void statusForCountryAndDate() {
        assertThat(repository.findTopicCount("kr", D1)).contains(3);
        assertThat(repository.findTopicCount("us", D1)).contains(2);
        assertThat(repository.findTopicCount("cn", D1)).isEmpty();
        assertThat(repository.findTopicCount("kr", D2)).isEmpty();
    }

    @Test
    @DisplayName("다섯 나라 합 — 한 나라라도 있으면 합, 아무 나라도 없으면 비어 있다(0이 아니다)")
    void aggregateForDate() {
        assertThat(repository.sumTopicCount(D1)).contains(5);
        assertThat(repository.sumTopicCount(D3)).as("행은 있고 0건 — 준비됐지만 뉴스가 없던 날").contains(0);
        assertThat(repository.sumTopicCount(D2)).as("행이 없다 — 아직 채우지 않은 날").isEmpty();
    }

    @Test
    @DisplayName("날짜 전부 오름차순, 국가를 합쳐 날짜별 한 행")
    void allDaysAggregated() {
        var days = repository.findDays();

        assertThat(days).hasSize(2);
        assertThat(days.get(0).getDate()).isEqualTo(D1);
        assertThat(days.get(0).getTopicCount()).isEqualTo(5);
        assertThat(days.get(1).getDate()).isEqualTo(D3);
        assertThat(days.get(1).getTopicCount()).isEqualTo(0);
    }

    /**
     * ★ <b>2026-09-16 pm에서 {@code /api/news/coverage}가 500으로 나간 자리의 회귀 테스트다.</b>
     *
     * <p>{@code findTradingDays}를 {@code List<LocalDate>}로 선언했더니, 네이티브 쿼리가 돌려주는
     * {@code java.sql.Date}를 Spring Data가 바꾸지 못해 {@code ConversionFailedException}으로 죽었다.
     * 단위 테스트({@link NewsCoverageServiceTest})는 접기 규칙만 보고 목록 둘을 손으로 넘겨서
     * <b>DB를 한 번도 거치지 않았고</b>, 그래서 이 자리가 비어 있었다.
     */
    @Test
    @DisplayName("★ 거래일 조회가 LocalDate로 온다 — 네이티브 쿼리의 변환이 깨지면 여기서 잡는다")
    void tradingDaysComeBackAsLocalDates() {
        ReplayFixtures.calendarDays(jdbc, D1.minusWeeks(1), D3.plusWeeks(1));

        var rows = repository.findTradingDays(D1, D3);

        assertThat(rows).isNotEmpty();
        assertThat(rows.stream().map(NewsDayStatusRepository.TradingDayRow::getDate))
                .as("3/9(월)·3/10(화)·3/11(수)은 평일이라 셋 다 거래일이다")
                .containsExactly(D1, D2, D3);
    }

    /** ★ 같은 자리를 서비스 쪽에서 한 번 더 막는다 — 500은 엔드포인트가 부를 때 났다. */
    @Test
    @DisplayName("★ coverage()가 실제 DB로 끝까지 돈다 — 주말을 건너뛴 구간 하나가 나온다")
    void coverageRunsAgainstTheRealDatabase() {
        ReplayFixtures.calendarDays(jdbc, D1.minusWeeks(2), D3.plusWeeks(2));
        jdbc.update("delete from news_day_status");
        // 3/6(금)·3/9(월)·3/10(화) — 사이에 주말이 있지만 거래일은 빠짐없이 채워져 있다.
        insert("us", D1.minusDays(3), 4);
        insert("us", D1, 3);
        insert("us", D2, 2);

        var result = coverage.coverage();

        assertThat(result.days()).hasSize(3);
        assertThat(result.ranges()).hasSize(1);
        assertThat(result.ranges().get(0).from()).isEqualTo(D1.minusDays(3));
        assertThat(result.ranges().get(0).to()).isEqualTo(D2);
        assertThat(result.ranges().get(0).days()).as("주말은 열람 가능한 날이 아니다").isEqualTo(3);
    }

    @Test
    @DisplayName("Reader — 미준비는 prepared=false·topicCount=null, 준비된 0건은 prepared=true·0")
    void readerDistinguishesUnpreparedFromEmpty() {
        assertThat(reader.forDate(D2)).isEqualTo(NewsDayStatus.NOT_PREPARED);
        assertThat(reader.forDate(D3)).isEqualTo(new NewsDayStatus(true, 0));
        assertThat(reader.forDate(D1)).isEqualTo(new NewsDayStatus(true, 5));
        assertThat(reader.forCountry("us", D1)).isEqualTo(new NewsDayStatus(true, 2));
        assertThat(reader.forCountry("us", D3)).as("kr만 끝난 날 — us 경로는 미준비").isEqualTo(NewsDayStatus.NOT_PREPARED);
    }
}
