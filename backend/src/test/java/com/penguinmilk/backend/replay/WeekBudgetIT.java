package com.penguinmilk.backend.replay;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import com.penguinmilk.backend.user.UserRepository;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.transaction.annotation.Transactional;

/**
 * 009 SC-016 (S70) — <b>주차 화면 응답이 1초 예산 안에 드는가</b>를 서버에서 잰다.
 *
 * <p><b>이것은 SC-016 전체가 아니라 서버 몫이다.</b> 스펙이 재라고 한 것은 <i>전진 버튼을 누르고
 * 네 가지가 화면에 보이기까지</i>이고, 거기에는 브라우저 왕복과 렌더가 함께 든다. 그 전체는
 * {@code frontend/src/lib/perf.ts}의 {@code replay-week:ready}가 {@code ?perf=1}에서 재고, 확정 프리셋과
 * 백필된 창이 있어야 실측할 수 있다. 여기서 재는 것은 <b>그 예산을 서버가 얼마나 먹는가</b>다.
 *
 * <p><b>왜 그래도 자동 검사로 두는가.</b> plan-serving S3이 주차 롤업 표를 만들지 않기로 하면서
 * <i>"셋은 인덱스가 이미 있는 단순 범위 조회라 1초 예산에 여유가 있다"</i>를 근거로 삼았다. 그 전제가
 * 깨지는 방식은 대개 조용하다 — 종목 48개마다 조회가 한 번씩 도는 N+1이 들어오면 화면은 그대로
 * 보이고 시간만 늘어난다. 서버 혼자 예산을 다 먹기 시작하면 그 전제가 이미 틀린 것이다.
 *
 * <p><b>상한을 예산 전체(1초)로 잡은 것은 의식적인 선택이다.</b> 더 조이면 빌드 기계의 부하에 흔들리고,
 * 흔들리는 성능 게이트는 곧 꺼진다(runbook/troubleshooting.md — <i>"성능 게이트가 실행 순서에
 * 흔들렸다"</i>). <b>서버 혼자 1초를 넘으면 그것은 흔들림이 아니라 설계가 틀린 것</b>이므로 이 상한은
 * 거짓 실패를 내지 않으면서도 의미가 있다. 실제 수치는 로그로 남겨 여유를 사람이 보게 한다.
 *
 * <p>측정 전에 몇 번 버리는 것은 JIT와 첫 실행 계획 때문이다 — 첫 호출 하나가 p95를 통째로 정한다.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("seed")
@Transactional
class WeekBudgetIT extends PostgresRedisContainers {

    private static final Logger log = LoggerFactory.getLogger(WeekBudgetIT.class);

    /** 착수 시점 프리셋의 길이(FR-021 — 창 셋이 12주 이하)와 같게 둔다. */
    private static final int WEEKS = 12;

    /** 주차마다 이만큼 잰다. 12주 × 3 = 36 표본. */
    private static final int SAMPLES_PER_WEEK = 3;

    private static final int WARMUP = 5;

    /** SC-016의 예산. 서버 혼자 이걸 넘으면 화면이 무엇을 해도 지킬 수 없다. */
    private static final long BUDGET_MS = 1000;

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper json;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private UserRepository users;

    private long penguin1;
    private long sessionId;

    @BeforeEach
    void startSession() throws Exception {
        penguin1 = ReplayFixtures.userId(users, "mock-sub-1");
        LocalDate startOn = ReplayFixtures.mondayWeeksAgo(16);
        long presetId = ReplayFixtures.playablePreset(jdbc, startOn, WEEKS);
        ReplayFixtures.fxOn(jdbc, startOn.minusDays(1), "1300.0000");

        sessionId = json.readTree(mvc.perform(post("/api/replay/sessions").with(me()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"presetId\":" + presetId + "}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8)).get("id").asLong();
    }

    private RequestPostProcessor me() {
        return ReplayFixtures.login(penguin1, "mock-sub-1", "penguin1");
    }

    /** 주차 화면 한 번. 응답이 200이어야 잰 값이 뜻을 갖는다 — 404를 빨리 받는 것은 빠른 게 아니다. */
    private long timeWeekScreen() throws Exception {
        long started = System.nanoTime();
        mvc.perform(get("/api/replay/sessions/" + sessionId + "/week").with(me()))
                .andExpect(status().isOk());
        return (System.nanoTime() - started) / 1_000_000;
    }

    private void advance(int currentWeek) throws Exception {
        mvc.perform(post("/api/replay/sessions/" + sessionId + "/advance").with(me()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"currentWeek\":" + currentWeek + "}"))
                .andExpect(status().isOk());
    }

    @Test
    @DisplayName("★ SC-016 — 주차 화면 응답의 95백분위가 1초 예산 안이다 (서버 몫)")
    void weekScreenStaysWithinTheBudget() throws Exception {
        for (int i = 0; i < WARMUP; i++) {
            timeWeekScreen();
        }

        List<Long> samples = new ArrayList<>();
        for (int week = 1; week <= WEEKS; week++) {
            for (int i = 0; i < SAMPLES_PER_WEEK; i++) {
                samples.add(timeWeekScreen());
            }
            if (week < WEEKS) {
                advance(week);
            }
        }

        List<Long> sorted = samples.stream().sorted().toList();
        long p95 = sorted.get((int) Math.ceil(0.95 * sorted.size()) - 1);
        long median = sorted.get(sorted.size() / 2);
        log.info("SC-016 주차 화면(서버 몫) — 표본 {}개 · 중앙값 {}ms · p95 {}ms · 최대 {}ms (예산 {}ms)",
                sorted.size(), median, p95, sorted.get(sorted.size() - 1), BUDGET_MS);

        assertThat(p95)
                .as("주차 화면 응답이 서버에서만 예산을 다 먹는다 — 롤업을 미리 만들 때다(plan-serving S3). "
                        + "표본 %d개 · 중앙값 %dms · p95 %dms", sorted.size(), median, p95)
                .isLessThan(BUDGET_MS);
    }
}
