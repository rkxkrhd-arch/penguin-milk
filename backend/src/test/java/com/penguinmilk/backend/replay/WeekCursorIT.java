package com.penguinmilk.backend.replay;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import com.penguinmilk.backend.user.UserRepository;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.transaction.annotation.Transactional;

/**
 * 009 S45 · S46 · S47 — 커서는 서버가 소유하고 <b>한 번에 한 주, 앞으로만</b> 움직인다(FR-028·FR-029·FR-042).
 *
 * <p>뒤로 · 건너뛰기 · 같은 요청의 두 번째 도착은 전부 409이고, 커서는 그 사이 움직이지 않는다. 마지막
 * 주차에서 전진하면 세션이 끝난다(FR-043).
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("seed")
@Transactional
class WeekCursorIT extends PostgresRedisContainers {

    private static final int WEEKS = 4;

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper json;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private UserRepository users;
    @Autowired private ReplaySessionRepository sessions;
    @Autowired private ScenarioPresetRepository presets;

    private long penguin1;
    private LocalDate startOn;
    private long sessionId;

    @BeforeEach
    void startSession() throws Exception {
        penguin1 = ReplayFixtures.userId(users, "mock-sub-1");
        startOn = ReplayFixtures.mondayWeeksAgo(8);
        long presetId = ReplayFixtures.playablePreset(jdbc, startOn, WEEKS);
        ReplayFixtures.fxOn(jdbc, startOn.minusDays(1), "1300.0000");

        sessionId = json.readTree(mvc.perform(post("/api/replay/sessions").with(me()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"presetId\":" + presetId + "}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8)).get("id").asLong();
    }

    private RequestPostProcessor me() {
        return ReplayFixtures.login(penguin1, "mock-sub-1", "penguin1");
    }

    private ResultActions advance(int currentWeek) throws Exception {
        return mvc.perform(post("/api/replay/sessions/" + sessionId + "/advance").with(me()).with(csrf())
                .contentType(MediaType.APPLICATION_JSON).content("{\"currentWeek\":" + currentWeek + "}"));
    }

    private JsonNode current() throws Exception {
        return json.readTree(mvc.perform(get("/api/replay/sessions/current").with(me()))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8));
    }

    /**
     * ★ <b>낙관적 갱신 그 자체를 본다</b>(S46 · plan-serving S2 — <i>"영향 행이 0이면 거절한다"</i>).
     *
     * <p><b>위의 HTTP 테스트들로는 이 자리가 검증되지 않는다.</b> {@code ReplaySessionService.advance}가
     * 주차 일치를 <b>자바에서 먼저</b> 보고 409를 던지므로, 순차로 부르는 MockMvc 테스트는 UPDATE의
     * {@code and current_week = :expected}에 닿지 못한다. 실제로 그 조건을 {@code >=}로 늦춰도 위 넷이
     * 전부 초록이었다(2026-09-16 가드 부수기 확인, S88).
     *
     * <p>그런데 그 조건이 막는 것은 <b>동시 요청</b>이다 — 버튼 연타·재시도·탭 두 개에서 온 두 요청이
     * 자바 검사를 나란히 통과한 뒤 둘 다 UPDATE에 도달하는 경우다. 조건이 없으면 커서가 두 주 나가고,
     * 그러면 건너뛴 주차는 영영 매매할 수 없다(FR-042). 그래서 리포지토리를 직접 두 번 불러
     * <b>두 번째가 0행</b>임을 단언한다. 서비스가 0행을 409로 바꾸는 것은 위 {@code advance} 코드가 한다.
     */
    @Test
    @DisplayName("★ 같은 기대 주차로 두 번 갱신하면 두 번째는 0행 — 동시 요청에도 커서는 한 번만 움직인다(S46)")
    void theOptimisticUpdateItselfRejectsTheSecondWriter() {
        ReplaySession session = sessions.findById(sessionId).orElseThrow();
        ScenarioPreset preset = presets.findById(session.getPresetId()).orElseThrow();
        LocalDate week2End = preset.weekEndOn(2);

        assertThat(sessions.advance(sessionId, 1, week2End))
                .as("먼저 도착한 요청이 커서를 옮긴다")
                .isEqualTo(1);
        assertThat(sessions.advance(sessionId, 1, week2End))
                .as("같은 기대 주차를 든 두 번째 요청은 0행이다 — 이것이 없으면 커서가 두 주 나간다")
                .isZero();

        assertThat(sessions.findById(sessionId).orElseThrow().getCurrentWeek())
                .as("커서는 한 칸만 움직였다")
                .isEqualTo(2);
    }

    @Test
    @DisplayName("★ 한 주 전진 — 커서가 2주차 종료일로 움직인다")
    void advancesExactlyOneWeek() throws Exception {
        advance(1)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.currentWeek").value(2))
                .andExpect(jsonPath("$.weekEndOn").value(startOn.plusDays(13).toString()));

        assertThat(current().get("currentWeek").asInt()).isEqualTo(2);
    }

    @Test
    @DisplayName("★ 같은 요청이 두 번 오면 두 번째는 409 — 커서는 한 번만 움직인다(S46)")
    void duplicateAdvanceIsConflict() throws Exception {
        advance(1).andExpect(status().isOk());
        advance(1).andExpect(status().isConflict())
                .andExpect(jsonPath("$.details.currentWeek").value(2));

        assertThat(current().get("currentWeek").asInt()).as("두 주 전진하지 않았다").isEqualTo(2);
    }

    @Test
    @DisplayName("뒤로 가는 요청은 409 — 되돌리는 경로가 없다(FR-029)")
    void backwardsIsConflict() throws Exception {
        advance(1).andExpect(status().isOk());
        advance(2).andExpect(status().isOk());

        advance(1).andExpect(status().isConflict());
        assertThat(current().get("currentWeek").asInt()).isEqualTo(3);
    }

    @Test
    @DisplayName("건너뛰는 요청은 409 — 목적지는 언제나 서버 커서 + 1(FR-042)")
    void skipAheadIsConflict() throws Exception {
        advance(3).andExpect(status().isConflict())
                .andExpect(jsonPath("$.details.requestedWeek").value(3));

        assertThat(current().get("currentWeek").asInt()).isEqualTo(1);
    }

    @Test
    @DisplayName("★ 마지막 주차에서 전진하면 세션이 끝난다 — 그 뒤 전진·주차 화면은 409(FR-043)")
    void advancingPastLastWeekEndsTheSession() throws Exception {
        for (int k = 1; k < WEEKS; k++) {
            advance(k).andExpect(status().isOk()).andExpect(jsonPath("$.currentWeek").value(k + 1));
        }
        advance(WEEKS)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("ended"))
                .andExpect(jsonPath("$.currentWeek").value(WEEKS))
                .andExpect(jsonPath("$.endedAt").isNotEmpty());

        advance(WEEKS).andExpect(status().isConflict());
        mvc.perform(get("/api/replay/sessions/" + sessionId + "/week").with(me())).andExpect(status().isConflict());
        mvc.perform(get("/api/replay/sessions/current").with(me())).andExpect(status().isNoContent());
    }

    @Test
    @DisplayName("몸통 없는 주차·0 이하 주차는 400 — 서버가 대신 정하지 않는다")
    void invalidBodyIsValidationError() throws Exception {
        mvc.perform(post("/api/replay/sessions/" + sessionId + "/advance").with(me()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isBadRequest());
        mvc.perform(post("/api/replay/sessions/" + sessionId + "/advance").with(me()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"currentWeek\":0}"))
                .andExpect(status().isBadRequest());
    }
}
