package com.penguinmilk.backend.replay;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.penguinmilk.backend.support.PostgresRedisContainers;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

/**
 * 009 S33 — 목록 게이트는 쿼리에 있다(FR-020): 검수 + 구간 전체 백필. 주 수 4~26은 DB CHECK(FR-021).
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("seed")
@Transactional
class ScenarioPresetRepositoryTest extends PostgresRedisContainers {

    @Autowired private ScenarioPresetRepository presets;
    @Autowired private JdbcTemplate jdbc;

    private static final LocalDate START = LocalDate.of(2020, 2, 24);

    @Test
    @DisplayName("★ 검수 + 전 구간 백필만 나온다 — 미검수·하루 빠진 구간은 목록에 없다")
    void onlyReviewedAndFullyCoveredPresetsAreListed() {
        long listed = ReplayFixtures.playablePreset(jdbc, START, 4);
        long unreviewed = ReplayFixtures.preset(jdbc, START, 4, false);
        long gap = ReplayFixtures.preset(jdbc, START.plusWeeks(10), 4, true);
        // 구간의 마지막 하루만 비운다 — 하루라도 없으면 "품질이 낮을 수 있다"고 내보내지 않는다.
        ReplayFixtures.coverDays(jdbc, START.plusWeeks(10), START.plusWeeks(10).plusDays(26));

        List<Long> ids = presets.findPlayable().stream().map(ScenarioPreset::getId).toList();

        assertThat(ids).contains(listed);
        assertThat(ids).doesNotContain(unreviewed, gap);
        assertThat(presets.findPlayableById(listed)).isPresent();
        assertThat(presets.findPlayableById(unreviewed)).isEmpty();
        assertThat(presets.findPlayableById(gap)).isEmpty();
    }

    @Test
    @DisplayName("주차 규칙 — week_end_on(k) = min(start_on + 7k − 1, end_on). Python 쪽과 같은 식이다")
    void weekRuleMatchesTheBackfill() {
        long id = ReplayFixtures.playablePreset(jdbc, START, 4);
        ScenarioPreset p = presets.findById(id).orElseThrow();

        assertThat(p.weekStartOn(1)).isEqualTo(START);
        assertThat(p.weekEndOn(1)).isEqualTo(START.plusDays(6));
        assertThat(p.weekStartOn(3)).isEqualTo(START.plusDays(14));
        assertThat(p.weekEndOn(4)).isEqualTo(p.getEndOn());
        assertThatThrownBy(() -> p.weekEndOn(5)).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @DisplayName("주 수 3은 CHECK(4~26)에 걸린다(FR-021)")
    void weeksBelowFourAreRejectedByCheck() {
        assertThatThrownBy(() -> ReplayFixtures.preset(jdbc, START, 3, true))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    @DisplayName("주 수 27도 CHECK에 걸린다")
    void weeksAboveTwentySixAreRejectedByCheck() {
        assertThatThrownBy(() -> ReplayFixtures.preset(jdbc, START, 27, true))
                .isInstanceOf(DataIntegrityViolationException.class);
    }
}
