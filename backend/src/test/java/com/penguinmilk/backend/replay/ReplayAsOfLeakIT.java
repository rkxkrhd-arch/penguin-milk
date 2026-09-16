package com.penguinmilk.backend.replay;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.penguinmilk.backend.company.CompanyRepository;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import com.penguinmilk.backend.user.UserRepository;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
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
 * ★ 009 S66~S69 — SC-001·SC-002·SC-012: <b>모든 주차의 모든 응답에 커서 이후 날짜가 0개</b>고, 배지 날짜가
 * 응답에 실린 가장 늦은 날짜다. 되돌리는 주소는 없다.
 *
 * <p>필드 이름을 나열하지 않는다(S66). 응답 JSON을 <b>재귀로 전부</b> 훑어 {@code YYYY-MM-DD} 모양의 문자열을
 * 다 모은다 — 새 필드가 생겨도 검사에 자동으로 든다. 커서 뒤에 픽스처(토픽·일봉·환율·재무)를 일부러
 * 넣어 두므로(S67) 조회 조건이 하나라도 빠지면 여기서 잡힌다.
 *
 * <p>하나만 뺀다 — {@code session} 객체. 그 안의 {@code startedAt}·{@code endedAt}은 <b>플레이한 벽시계</b>
 * 시각이라 언제나 오늘이다. 시장 자료가 아니고, 계약이 주차 화면에 세션을 싣도록 정했다. 그 밖의 값은
 * 전부 검사 대상이다(환율 고시 시각 포함).
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("seed")
@Transactional
class ReplayAsOfLeakIT extends PostgresRedisContainers {

    private static final Pattern DATE = Pattern.compile("\\d{4}-\\d{2}-\\d{2}");

    /**
     * 심는 환율은 <b>날짜의 함수</b>다. 두 프리셋의 구간이 겹치고 {@code fx_rate}의 키가 고시 시각이라, 주차
     * 번호로 값을 정하면 뒤에 심는 프리셋의 행이 {@code on conflict do nothing}에 걸려 앞 값이 남는다 —
     * 그러면 누출이 아닌데 단언이 깨진다. 날짜로 정하면 같은 날은 같은 값이다.
     */
    static String rateOn(LocalDate date) {
        return (1000 + date.getDayOfYear()) + ".0000";
    }

    /** 커서 다음 날 고시 — 이번 주차에서 보이면 누출. 안쪽 고시와 절대 겹치지 않는 대역이다. */
    static String leakRateOn(LocalDate date) {
        return (2000 + date.getDayOfYear()) + ".0000";
    }

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper json;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private UserRepository users;
    @Autowired private CompanyRepository companies;

    private long penguin3;
    private long nvda;
    private long tsla;

    /** 프리셋 둘 — 6주·8주, 둘 다 seed 일봉 범위 안. */
    private final List<Long> presets = new ArrayList<>();
    private final Map<Long, LocalDate> startOf = new java.util.HashMap<>();

    @BeforeEach
    void fixtures() {
        penguin3 = ReplayFixtures.userId(users, "mock-sub-3");
        nvda = ReplayFixtures.companyId(companies, "US", "NVDA");
        tsla = ReplayFixtures.companyId(companies, "US", "TSLA");
        // 미국 종목 보유 없이도 fx가 실리는 경로(패널)를 위해 구간 전 고시 하나는 있어야 한다
        LocalDate earliest = ReplayFixtures.mondayWeeksAgo(12);
        ReplayFixtures.fxOn(jdbc, earliest.minusDays(1), "1300.0000");

        for (int weeks : new int[] {6, 8}) {
            LocalDate startOn = ReplayFixtures.mondayWeeksAgo(weeks + 2);
            long presetId = ReplayFixtures.playablePreset(jdbc, startOn, weeks);
            presets.add(presetId);
            startOf.put(presetId, startOn);
            plantFixturesAroundEveryCursor(presetId, startOn, weeks);
        }
    }

    /**
     * S67 — 주차마다 커서 <b>안</b>과 커서 <b>직후</b>에 자료를 심는다. 뒤의 것이 응답에 나오면 누출이다.
     * 환율은 주차마다 다르게 두어 "그 주차 값"인지도 함께 드러나게 한다.
     */
    private void plantFixturesAroundEveryCursor(long presetId, LocalDate startOn, int weeks) {
        for (int k = 1; k <= weeks; k++) {
            LocalDate weekStart = startOn.plusDays(7L * (k - 1));
            LocalDate weekEnd = startOn.plusDays(7L * k - 1);
            LocalDate after = weekEnd.plusDays(1);

            long inside = ReplayFixtures.topic(jdbc, weekStart.plusDays(1), "us", "semiconductor", "주차 안 토픽 " + k);
            ReplayFixtures.topicCompany(jdbc, inside, nvda, weekStart.plusDays(1));
            long leak = ReplayFixtures.topic(jdbc, after, "us", "auto", "누출 토픽 " + k);
            ReplayFixtures.topicCompany(jdbc, leak, tsla, after);

            ReplayFixtures.fxOn(jdbc, weekEnd.minusDays(1), rateOn(weekEnd.minusDays(1)));
            ReplayFixtures.fxOn(jdbc, after, leakRateOn(after));       // 다음 주차 첫날 — 이번 주차엔 미래

            ReplayFixtures.weekMetric(jdbc, presetId, k, nvda, weekEnd, "40." + k, "10." + k, 1);
            ReplayFixtures.weekMetric(jdbc, presetId, k, tsla, weekEnd, "80." + k, "15." + k, -1);
        }
        // 구간 끝 이후 일봉 — 마지막 주차 커서에서 보이면 누출. seed에 이미 있는 날이면 덮어쓰기만 한다.
        LocalDate endOn = startOn.plusDays(7L * weeks - 1);
        ReplayFixtures.dailyPrice(jdbc, nvda, endOn.plusDays(1), "999999.0000");
        ReplayFixtures.dailyPrice(jdbc, tsla, endOn.plusDays(2), "999999.0000");
    }

    private RequestPostProcessor me() {
        return ReplayFixtures.login(penguin3, "mock-sub-3", "penguin3");
    }

    private JsonNode getJson(String path, String... params) throws Exception {
        var req = get(path).with(me());
        for (int i = 0; i < params.length; i += 2) {
            req = req.param(params[i], params[i + 1]);
        }
        return json.readTree(mvc.perform(req).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8));
    }

    private void postJson(String path, String body, int expected) throws Exception {
        mvc.perform(post(path).with(me()).with(csrf()).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().is(expected));
    }

    /** 재귀 — 모든 문자열 값에서 날짜 모양을 전부 모은다. 키 이름은 보지 않는다(S66). */
    static void collectDates(JsonNode node, List<LocalDate> out) {
        if (node == null || node.isNull()) {
            return;
        }
        if (node.isTextual()) {
            Matcher m = DATE.matcher(node.asText());
            while (m.find()) {
                try {
                    out.add(LocalDate.parse(m.group()));
                } catch (java.time.format.DateTimeParseException ignored) {
                    // 날짜 모양이지만 날짜가 아닌 문자열(id 등)은 건너뛴다
                }
            }
            return;
        }
        if (node.isArray()) {
            node.forEach(child -> collectDates(child, out));
            return;
        }
        if (node.isObject()) {
            Iterator<Map.Entry<String, JsonNode>> fields = node.fields();
            while (fields.hasNext()) {
                collectDates(fields.next().getValue(), out);
            }
        }
    }

    /** {@code session}(플레이한 벽시계)만 뺀 사본 — 사유는 클래스 주석. */
    private static JsonNode withoutSession(JsonNode week) {
        return ((com.fasterxml.jackson.databind.node.ObjectNode) week.deepCopy()).without("session");
    }

    @Test
    @DisplayName("★ SC-001·SC-002 — 프리셋 × 모든 주차: 응답의 모든 날짜 ≤ 커서, 배지 날짜 = 최대 날짜")
    void noDateAfterTheCursorInAnyWeek() throws Exception {
        int checkedWeeks = 0;
        for (long presetId : presets) {
            JsonNode session = json.readTree(mvc.perform(post("/api/replay/sessions").with(me()).with(csrf())
                            .contentType(MediaType.APPLICATION_JSON).content("{\"presetId\":" + presetId + "}"))
                    .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8));
            long sessionId = session.get("id").asLong();
            int totalWeeks = session.get("totalWeeks").asInt();
            LocalDate startOn = startOf.get(presetId);

            for (int k = 1; k <= totalWeeks; k++) {
                LocalDate weekEnd = startOn.plusDays(7L * k - 1);

                // 주차 화면 — 토픽을 하나 열고(열람 기록), 미국 종목을 하나 사서 포트폴리오·환율도 응답에 실리게 한다
                JsonNode week = getJson("/api/replay/sessions/" + sessionId + "/week");
                assertThat(week.get("asOf").get("weekEndOn").asText()).isEqualTo(weekEnd.toString());
                if (week.get("topics").size() > 0) {
                    postJson("/api/replay/sessions/" + sessionId + "/views",
                            "{\"topicId\":" + week.get("topics").get(0).get("id").asLong() + "}", 204);
                }
                if (k == 1) {
                    postJson("/api/replay/sessions/" + sessionId + "/orders",
                            "{\"companyId\":" + nvda + ",\"side\":\"buy\",\"qty\":1,\"clientOrderId\":\""
                                    + java.util.UUID.randomUUID() + "\",\"saw\":{\"news\":true,\"chart\":true,"
                                    + "\"volume\":true,\"fin\":true},\"sawNewsTopicIds\":[]}", 201);
                    week = getJson("/api/replay/sessions/" + sessionId + "/week");
                }
                JsonNode panel = getJson("/api/replay/sessions/" + sessionId + "/order-panel",
                        "companyId", String.valueOf(tsla));

                List<LocalDate> dates = new ArrayList<>();
                collectDates(withoutSession(week), dates);
                collectDates(panel, dates);
                assertThat(dates).as("응답에 날짜가 하나도 없으면 검사가 공허하다").isNotEmpty();
                assertThat(dates)
                        .as("프리셋 %d · %d주차 — 커서 %s 이후 날짜가 응답에 있다(FR-035)", presetId, k, weekEnd)
                        .allSatisfy(d -> assertThat(d).isBeforeOrEqualTo(weekEnd));
                assertThat(dates.stream().max(LocalDate::compareTo).orElseThrow())
                        .as("배지 날짜가 응답의 최대 날짜다(SC-002)")
                        .isEqualTo(weekEnd);

                // 심어 둔 누출 픽스처가 정말 걸러지는지 — 이번 주차 '안' 토픽은 보이고, 커서 다음 날의
                // '누출 토픽 k'는 없다. (앞 주차의 누출 토픽은 이번 주차 첫날이라 보이는 것이 맞다.)
                List<String> titles = new ArrayList<>();
                week.get("topics").forEach(t -> titles.add(t.get("title").asText()));
                assertThat(titles).contains("주차 안 토픽 " + k);
                assertThat(titles).doesNotContain("누출 토픽 " + k);
                // 환율은 그 주차 고시다 — 다음 주 첫날 고시(2000대)가 아니다
                String weekRate = rateOn(weekEnd.minusDays(1));
                assertThat(panel.get("fx").get("rate").decimalValue()).isEqualByComparingTo(weekRate);
                assertThat(week.get("portfolio").get("fx").get("rate").decimalValue()).isEqualByComparingTo(weekRate);
                // 재무는 그 주차 행이고 업종 평균이 같이 온다(헌법 II)
                assertThat(week.get("metrics")).isNotEmpty();
                week.get("metrics").forEach(m -> assertThat(m.get("industry").get("per").get("count").asInt()).isGreaterThan(0));

                checkedWeeks++;
                postJson("/api/replay/sessions/" + sessionId + "/advance", "{\"currentWeek\":" + k + "}", 200);
            }
            // 마지막 전진으로 세션이 끝났다 — 다음 프리셋을 시작할 수 있다
            mvc.perform(get("/api/replay/sessions/current").with(me())).andExpect(status().isNoContent());
        }
        assertThat(checkedWeeks).isEqualTo(6 + 8);
    }

    @Test
    @DisplayName("★ SC-012 — 되돌리는 주소가 없다: PUT/PATCH/DELETE advance · /week/{n} · rewind 전부 실패하고 커서는 그대로")
    void thereIsNoRewindRoute() throws Exception {
        long presetId = presets.get(0);
        JsonNode session = json.readTree(mvc.perform(post("/api/replay/sessions").with(me()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"presetId\":" + presetId + "}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8));
        long sessionId = session.get("id").asLong();
        postJson("/api/replay/sessions/" + sessionId + "/advance", "{\"currentWeek\":1}", 200);
        postJson("/api/replay/sessions/" + sessionId + "/advance", "{\"currentWeek\":2}", 200);

        String base = "/api/replay/sessions/" + sessionId;
        String body = "{\"currentWeek\":1}";
        for (var req : List.of(
                put(base + "/advance").content(body), patch(base + "/advance").content(body), delete(base + "/advance"),
                get(base + "/week/1"), get(base + "/week/2"), get(base + "/weeks/1"),
                post(base + "/rewind").content(body), post(base + "/back").content(body))) {
            int status = mvc.perform(req.with(me()).with(csrf()).contentType(MediaType.APPLICATION_JSON))
                    .andReturn().getResponse().getStatus();
            assertThat(status).as("%s는 성공하면 안 된다", req).isGreaterThanOrEqualTo(400);
        }
        // 뒤로 가는 몸통은 409
        postJson(base + "/advance", "{\"currentWeek\":2}", 409);

        JsonNode current = getJson("/api/replay/sessions/current");
        assertThat(current.get("currentWeek").asInt()).as("어느 요청도 커서를 움직이지 못했다").isEqualTo(3);
    }
}
