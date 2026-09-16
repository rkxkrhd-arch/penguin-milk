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
