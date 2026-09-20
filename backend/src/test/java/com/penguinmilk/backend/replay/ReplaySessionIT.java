package com.penguinmilk.backend.replay;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.penguinmilk.backend.company.CompanyRepository;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import com.penguinmilk.backend.user.UserRepository;
import com.penguinmilk.backend.wallet.Wallet;
import com.penguinmilk.backend.wallet.WalletRepository;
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
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.transaction.annotation.Transactional;

/**
 * 009 S36 — 회차의 생애: 목록 → 시작(201) → 현재(200) → 중복 시작(409 + sessionId) → 종료(200) → 현재(204)
 * → 지난 회차 → 채점표(200 / 진행 중 409 / 남의 것 404).
 *
 * <p>{@code @Transactional}이라 프리셋·세션·지갑이 전부 롤백된다.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("seed")
@Transactional
class ReplaySessionIT extends PostgresRedisContainers {

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper json;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private UserRepository users;
    @Autowired private CompanyRepository companies;
    @Autowired private WalletRepository wallets;

    private long penguin1;
    private long penguin2;
    private long presetId;
    private LocalDate startOn;

    @BeforeEach
    void fixtures() {
        penguin1 = ReplayFixtures.userId(users, "mock-sub-1");
        penguin2 = ReplayFixtures.userId(users, "mock-sub-2");
        startOn = ReplayFixtures.mondayWeeksAgo(8);
        presetId = ReplayFixtures.playablePreset(jdbc, startOn, 6);
        ReplayFixtures.fxOn(jdbc, startOn.minusDays(1), "1300.0000");
    }

    private RequestPostProcessor penguin1() {
        return ReplayFixtures.login(penguin1, "mock-sub-1", "penguin1");
    }

    private RequestPostProcessor penguin2() {
        return ReplayFixtures.login(penguin2, "mock-sub-2", "penguin2");
    }

    private JsonNode start(RequestPostProcessor who) throws Exception {
        return json.readTree(mvc.perform(post("/api/replay/sessions").with(who).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"presetId\":" + presetId + "}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8));
    }

    @Test
    @DisplayName("프리셋 목록에 방금 세운 프리셋이 있고 해설 필드는 없다(FR-049-A)")
    void presetsAreListedWithoutCommentary() throws Exception {
        JsonNode body = json.readTree(mvc.perform(get("/api/replay/presets").with(penguin1()))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8));

        JsonNode mine = null;
        for (JsonNode item : body.get("items")) {
            if (item.get("id").asLong() == presetId) mine = item;
        }
        assertThat(mine).isNotNull();
        assertThat(mine.get("weeks").asInt()).isEqualTo(6);
        assertThat(mine.get("startOn").asText()).isEqualTo(startOn.toString());
        assertThat(mine.has("commentary")).isFalse();
    }

    @Test
    @DisplayName("★ 시작 201 — 1주차 · 커서 = 1주차 종료일 · 플레이 지갑은 시드 ₩10,000,000 · run_id 일치")
    void startCreatesSessionAndReplayWallet() throws Exception {
        long liveCashBefore = wallets.findByUserIdAndKind(penguin1, Wallet.KIND_LIVE).orElseThrow().getCashKrw();
        JsonNode s = start(penguin1());

        assertThat(s.get("currentWeek").asInt()).isEqualTo(1);
        assertThat(s.get("totalWeeks").asInt()).isEqualTo(6);
        assertThat(s.get("weekEndOn").asText()).isEqualTo(startOn.plusDays(6).toString());
        assertThat(s.get("status").asText()).isEqualTo("active");
        assertThat(s.get("startedAt").isNull()).as("started_at은 DB가 찍고 되읽는다").isFalse();
        assertThat(s.get("endedAt").isNull()).isTrue();

        Wallet replay = wallets.findByKind(Wallet.KIND_REPLAY).stream()
                .filter(w -> s.get("runId").asText().equals(w.getRunId())).findFirst().orElseThrow();
        assertThat(replay.getUserId()).isEqualTo(penguin1);
        assertThat(replay.getCashKrw()).isEqualTo(10_000_000L);
        // live 지갑은 그대로다(FR-024) — seed 값(penguin1은 4,500,000)이 무엇이든 시작 전과 같아야 한다
        assertThat(wallets.findByUserIdAndKind(penguin1, Wallet.KIND_LIVE).orElseThrow().getCashKrw())
                .isEqualTo(liveCashBefore);

        mvc.perform(get("/api/replay/sessions/current").with(penguin1()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(s.get("id").asLong()));
    }

    @Test
    @DisplayName("★ 진행 중이면 두 번째 시작은 409 — details.sessionId에 기존 세션(FR-027)")
    void secondStartIsConflictWithExistingSessionId() throws Exception {
        long first = start(penguin1()).get("id").asLong();

        mvc.perform(post("/api/replay/sessions").with(penguin1()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"presetId\":" + presetId + "}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.details.sessionId").value(first));
    }

    @Test
    @DisplayName("목록에 없는 프리셋은 시작도 404 — 미검수 문제를 id로 푸는 길이 없다")
    void unplayablePresetCannotBeStarted() throws Exception {
        long unreviewed = ReplayFixtures.preset(jdbc, startOn, 6, false);

        mvc.perform(post("/api/replay/sessions").with(penguin1()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"presetId\":" + unreviewed + "}"))
                .andExpect(status().isNotFound());
    }

    @Test
    @DisplayName("★ 종료(quit) → ended · 현재는 204 · 지난 회차에 남고 · 채점표는 200 (weeksPlayed = 1)")
    void finishEndsAndScorecardOpens() throws Exception {
        JsonNode s = start(penguin1());
        long id = s.get("id").asLong();
        String runId = s.get("runId").asText();

        // 진행 중엔 채점표가 없다
        mvc.perform(get("/api/replay/runs/" + runId + "/scorecard").with(penguin1()))
                .andExpect(status().isConflict());

        mvc.perform(post("/api/replay/sessions/" + id + "/finish").with(penguin1()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"reason\":\"quit\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("ended"))
                .andExpect(jsonPath("$.endedAt").isNotEmpty());

        // 두 번째 종료는 409
        mvc.perform(post("/api/replay/sessions/" + id + "/finish").with(penguin1()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"reason\":\"skip\"}"))
                .andExpect(status().isConflict());

        mvc.perform(get("/api/replay/sessions/current").with(penguin1())).andExpect(status().isNoContent());
        // 끝난 세션의 주차 화면은 409 — 채점 화면으로
        mvc.perform(get("/api/replay/sessions/" + id + "/week").with(penguin1())).andExpect(status().isConflict());

        JsonNode runs = json.readTree(mvc.perform(get("/api/replay/runs").with(penguin1()))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8));
        assertThat(runs.get("items")).anySatisfy(r -> {
            assertThat(r.get("runId").asText()).isEqualTo(runId);
            assertThat(r.get("status").asText()).isEqualTo("ended");
            assertThat(r.get("weeksPlayed").asInt()).isEqualTo(1);
            assertThat(r.get("preset").get("id").asLong()).isEqualTo(presetId);
        });

        JsonNode card = json.readTree(mvc.perform(get("/api/replay/runs/" + runId + "/scorecard").with(penguin1()))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8));
        assertThat(card.get("weeksPlayed").asInt()).isEqualTo(1);
        assertThat(card.get("totalWeeks").asInt()).isEqualTo(6);
        assertThat(card.get("seedKrw").asLong()).isEqualTo(10_000_000L);
        assertThat(card.get("finalAssetKrw").asLong()).as("매매 없음 — 시드 그대로").isEqualTo(10_000_000L);
        assertThat(card.get("returnPct").decimalValue()).isEqualByComparingTo("0.00");
        assertThat(card.get("benchmark").get("spxReturnPct").isNull()).as("지수 자료가 없다 — 보간하지 않는다").isTrue();
        assertThat(card.get("benchmark").get("unavailableReason").asText()).isNotBlank();
        assertThat(card.get("excessReturnPct").isNull()).isTrue();
        assertThat(card.get("checkRatePct").isNull()).as("주문 0건은 값이 없다").isTrue();
        assertThat(card.get("commentary").asText()).isEqualTo("사람이 쓴 해설");
        assertThat(card.get("timeline")).hasSize(1);
        assertThat(card.get("timeline").get(0).get("sawButDidNotTrade").asBoolean()).isFalse();
        assertThat(card.fieldNames()).toIterable().noneMatch(f -> f.toLowerCase().contains("rank"));

        // 남의 회차는 404 — 존재를 알려 주지 않는다(헌법 VII)
        mvc.perform(get("/api/replay/runs/" + runId + "/scorecard").with(penguin2()))
                .andExpect(status().isNotFound());
        mvc.perform(get("/api/replay/sessions/" + id + "/week").with(penguin2()))
                .andExpect(status().isNotFound());
    }

    @Test
    @DisplayName("주차 화면 200 — 배지가 커서와 같고 포트폴리오는 시드, 해설 필드가 없다")
    void weekScreenReflectsCursor() throws Exception {
        long id = start(penguin1()).get("id").asLong();

        JsonNode week = json.readTree(mvc.perform(get("/api/replay/sessions/" + id + "/week").with(penguin1()))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8));

        assertThat(week.get("asOf").get("weekNo").asInt()).isEqualTo(1);
        assertThat(week.get("asOf").get("weekEndOn").asText()).isEqualTo(startOn.plusDays(6).toString());
        assertThat(week.get("tradable").asBoolean()).as("seed 달력의 평일 주간에는 거래일이 있다").isTrue();
        assertThat(week.get("portfolio").get("totalAssetKrw").asLong()).isEqualTo(10_000_000L);
        assertThat(week.get("portfolio").get("prevTotalAssetKrw").asLong()).as("첫 주차면 시드").isEqualTo(10_000_000L);
        assertThat(week.get("portfolio").get("fx").isNull()).as("미국 보유가 없으면 환율도 없다").isTrue();
        assertThat(week.has("commentary")).isFalse();
    }
}
