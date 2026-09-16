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

    /**
     * ★ <b>2026-09-16 pm 실측으로 찾은 버그의 회귀 테스트다.</b>
     *
     * <p>게이트가 구간의 <b>달력일 전부</b>를 요구하던 동안에는 어떤 프리셋도 목록에 오를 수 없었다.
     * 기사는 거래일에 귀속되므로(007 FR-004) 주말에는 {@code news_day_status} 행이 <b>생길 수 없고</b>,
     * 4주짜리 프리셋에는 주말이 반드시 여덟 날 들어간다. 백필이 완벽해도 영원히 거짓인 조건이었다.
     *
     * <p>그것이 테스트에서 드러나지 않은 이유는 픽스처({@link ReplayFixtures#coverDays})가 달력일을
     * 전부 채워, 운영에서 도달할 수 없는 상태를 만들었기 때문이다. 그래서 이 테스트는
     * {@link ReplayFixtures#coverTradingDays}를 쓴다.
     */
    @Test
    @DisplayName("★ 거래일만 채운 구간이 목록에 오른다 — 주말은 요구하지 않는다")
    void weekendsAreNotRequired() {
        ReplayFixtures.calendarDays(jdbc, START.minusDays(1), START.plusWeeks(4));
        long id = ReplayFixtures.preset(jdbc, START, 4, true);
        ReplayFixtures.coverTradingDays(jdbc, START, START.plusDays(27));

        assertThat(presets.findPlayable().stream().map(ScenarioPreset::getId).toList()).contains(id);
        assertThat(presets.findPlayableById(id)).isPresent();
    }

    /** 거래일 하루가 비면 여전히 막는다 — 주말을 봐준다고 구멍까지 봐주는 것은 아니다. */
    @Test
    @DisplayName("★ 거래일 하루가 비면 목록에 없다")
    void aMissingTradingDayStillBlocks() {
        ReplayFixtures.calendarDays(jdbc, START.minusDays(1), START.plusWeeks(4));
        long id = ReplayFixtures.preset(jdbc, START, 4, true);
        ReplayFixtures.coverTradingDays(jdbc, START, START.plusDays(27));
        // START는 월요일이 아닐 수 있으므로 확실한 거래일 하나를 골라 지운다.
        LocalDate aTradingDay = jdbc.queryForObject(
                "select occurred_on from news_day_status where occurred_on between ? and ? order by occurred_on limit 1",
                LocalDate.class, START, START.plusDays(27));
        jdbc.update("delete from news_day_status where occurred_on = ?", aTradingDay);

        assertThat(presets.findPlayable().stream().map(ScenarioPreset::getId).toList()).doesNotContain(id);
        assertThat(presets.findPlayableById(id)).isEmpty();
    }

    /**
     * 달력이 모르는 날짜가 끼면 내보내지 않는다(fail-closed). 그 날이 거래일인지 모르는 채로
     * "요구하지 않음"으로 넘기면 달력이 안 채워진 구간의 프리셋이 통째로 통과한다.
     */
    @Test
    @DisplayName("★ 달력이 모르는 구간은 목록에 없다 — 모르면 막는다")
    void anUnknownCalendarRangeBlocks() {
        // 달력을 만들지 않는다. seed는 2026년만 담으므로 2020년 구간은 통째로 미지다.
        long id = ReplayFixtures.preset(jdbc, START, 4, true);
        ReplayFixtures.coverDays(jdbc, START, START.plusDays(27));

        assertThat(presets.findPlayable().stream().map(ScenarioPreset::getId).toList()).doesNotContain(id);
        assertThat(presets.findPlayableById(id)).isEmpty();
    }

    @Test
    @DisplayName("★ 검수 + 전 구간 백필만 나온다 — 미검수·하루 빠진 구간은 목록에 없다")
    void onlyReviewedAndFullyCoveredPresetsAreListed() {
        ReplayFixtures.calendarDays(jdbc, START.minusDays(1), START.plusWeeks(16));
        long listed = ReplayFixtures.playablePreset(jdbc, START, 4);
        long unreviewed = ReplayFixtures.preset(jdbc, START, 4, false);
        LocalDate gapStart = START.plusWeeks(10);
        long gap = ReplayFixtures.preset(jdbc, gapStart, 4, true);
        /*
         * 마지막 주의 거래일을 통째로 비운다 — 하나라도 없으면 "품질이 낮을 수 있다"고 내보내지 않는다.
         * ⚠️ **끝에서 하루만 비우는 것으로는 이 단언이 서지 않는다.** 4주 구간의 마지막 날은 일요일이라
         * 게이트가 애초에 요구하지 않는다(2026-09-16에 이 테스트가 그렇게 통과해 버렸다).
         */
        ReplayFixtures.coverTradingDays(jdbc, gapStart, gapStart.plusDays(20));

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
        ReplayFixtures.calendarDays(jdbc, START.minusDays(1), START.plusWeeks(4));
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
