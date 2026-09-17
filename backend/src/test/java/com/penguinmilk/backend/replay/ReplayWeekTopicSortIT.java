package com.penguinmilk.backend.replay;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.penguinmilk.backend.company.CompanyRepository;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import com.penguinmilk.backend.user.UserRepository;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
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
 * 009 S91 — "그 주에 발생한 토픽"은 보도량이 아니라 실현된 가격 반응으로 정렬한다(FR-033-A).
 *
 * <p>{@code impact=direct}(종목 매핑 있음)는 그 종목의 {@code occurred_on} 이후 첫 종가 등락률의
 * 절댓값 × {@code confidence}, {@code impact=indirect}(매핑 없음)는 {@code confidence} 그대로를
 * 점수로 쓴다. 뱃지는 새로 만들지 않는다 — 기존 {@code impact} 필드와 {@code ImpactBadge}가 이미
 * 있다(tasks-serving.md S91 주석 참고). 여기서는 <b>순서</b>만 본다.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("seed")
@Transactional
class ReplayWeekTopicSortIT extends PostgresRedisContainers {

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper json;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private UserRepository users;
    @Autowired private CompanyRepository companies;

    private long penguin2;
    private long nvda;
    private long tsla;
    private LocalDate w;

    @BeforeEach
    void fixtures() throws Exception {
        penguin2 = ReplayFixtures.userId(users, "mock-sub-2");
        nvda = ReplayFixtures.companyId(companies, "US", "NVDA");
        tsla = ReplayFixtures.companyId(companies, "US", "TSLA");
        w = ReplayFixtures.mondayWeeksAgo(6);

        long presetId = ReplayFixtures.playablePreset(jdbc, w, 4); // scenario_preset_weeks_check: 4~26
        ReplayFixtures.fxOn(jdbc, w.minusDays(1), "1300.0000");

        // A — 종목 매핑, NVDA 8% (월→화)
        ReplayFixtures.dailyPrice(jdbc, nvda, w, "100.0000");
        ReplayFixtures.dailyPrice(jdbc, nvda, w.plusDays(1), "108.0000");
        long a = ReplayFixtures.topic(jdbc, w, "us", "semiconductor", "토픽 A");
        ReplayFixtures.topicCompany(jdbc, a, nvda, w);

        // B — 종목 매핑, TSLA 1% (수→목). 점수가 낮은 매핑 토픽이 확신 낮은 매핑 없는 토픽(D)보다도 밀린다.
        ReplayFixtures.dailyPrice(jdbc, tsla, w.plusDays(2), "50.0000");
        ReplayFixtures.dailyPrice(jdbc, tsla, w.plusDays(3), "50.5000");
        long b = ReplayFixtures.topic(jdbc, w.plusDays(2), "us", "auto", "토픽 B");
        ReplayFixtures.topicCompany(jdbc, b, tsla, w.plusDays(2));

        // C — 매핑 없음, 확신 0.95. 매핑 있는 토픽 전부보다 위로 — 정렬이 그룹 분리가 아니라
        // 점수 하나로 섞는다는 것을 보인다.
        long c = ReplayFixtures.topic(jdbc, w, "us", "finance", "토픽 C", "indirect", "0.95");

        // D — 매핑 없음, 확신 0.05. B(0.009)보다는 위, A(0.072)보다는 아래.
        long d = ReplayFixtures.topic(jdbc, w, "us", "finance", "토픽 D", "indirect", "0.05");

        // E — 종목 둘: NVDA 8%(위 A와 같은 시세), TSLA 30%(월→화, B와 다른 날짜라 시세가 안 겹친다).
        // 최댓값(TSLA 30%)이 대표가 되는지 본다.
        ReplayFixtures.dailyPrice(jdbc, tsla, w, "50.0000");
        ReplayFixtures.dailyPrice(jdbc, tsla, w.plusDays(1), "65.0000");
        long e = ReplayFixtures.topic(jdbc, w, "us", "auto", "토픽 E");
        ReplayFixtures.topicCompany(jdbc, e, nvda, w);
        ReplayFixtures.topicCompany(jdbc, e, tsla, w);

        // F — direct인데 topic_company가 없다(우리 거래 유니버스 밖 회사를 흉내 — 나라는 us로
        // 두어 아래 G의 독일 제외 검증과 겹치지 않게 한다). confidence는 개체명 매칭 확신이라
        // 거의 항상 1.0에 가깝다 — 여기서는 최댓값 1.0을 준다. 이 값을 그대로 정렬에 쓰면 시장
        // 충격과 무관하게 최상단을 차지한다(실제로 pm에서 이 부류 101건 중 73건이 confidence=
        // 1.000으로 동점이었다, 2026-09-17). 점수는 0이어야 하고, 따라서 D·B보다도 아래로 가야
        // 한다.
        long f = ReplayFixtures.topic(jdbc, w, "us", "finance", "토픽 F", "direct", "1.0");

        // G — 독일 토픽. confidence 0.99에 종목 연결까지 있어 점수만 보면 최상단감이지만,
        // 나라가 de이므로 목록에 아예 나오면 안 된다(2026-09-17, 번역 품질 문제로 화면에서
        // 제외하기로 함).
        long g = ReplayFixtures.topic(jdbc, w, "de", "finance", "토픽 G", "direct", "0.99");
        ReplayFixtures.topicCompany(jdbc, g, nvda, w);

        ids = new long[] {a, b, c, d, e, f, g};
        sessionId = create(presetId);
    }

    private long[] ids;
    private long sessionId;

    private long create(long presetId) throws Exception {
        return json.readTree(mvc.perform(post("/api/replay/sessions").with(me()).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"presetId\":" + presetId + "}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8))
                .get("id").asLong();
    }

    private RequestPostProcessor me() {
        return ReplayFixtures.login(penguin2, "mock-sub-2", "penguin2");
    }

    private List<JsonNode> topics() throws Exception {
        JsonNode week = json.readTree(mvc.perform(get("/api/replay/sessions/" + sessionId + "/week").with(me()))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8));
        List<JsonNode> out = new ArrayList<>();
        week.get("topics").forEach(out::add);
        return out;
    }

    @Test
    @DisplayName("★ 정렬은 confidence·occurred_on이 아니라 실현된 가격 반응이다 — C > E > A > D > B > F")
    void sortsByRealizedImpactNotRecencyOrConfidence() throws Exception {
        List<JsonNode> topics = topics();
        assertThat(topics).as("픽스처 6건이 모두 보여야 비교가 된다").hasSize(6);

        List<Long> order = topics.stream().map(t -> t.get("id").asLong()).toList();
        assertThat(order)
                .as("C(0.95) > E(30%×0.9=0.27) > A(8%×0.9=0.072) > D(0.05) > B(1%×0.9=0.009) > F(0)")
                .containsExactly(ids[2], ids[4], ids[0], ids[3], ids[1], ids[5]);
    }

    @Test
    @DisplayName("★ direct인데 연결된 종목이 없으면 confidence가 아니라 0이다 — 거래 유니버스 밖 회사 오매핑 방지")
    void directWithoutCompanyLinkScoresZeroNotConfidence() throws Exception {
        List<JsonNode> topics = topics();
        JsonNode f = topics.get(topics.size() - 1);

        assertThat(f.get("id").asLong()).as("F(direct·매핑 없음·confidence 1.0)가 맨 아래여야 한다").isEqualTo(ids[5]);
        assertThat(f.get("impact").asText()).isEqualTo("direct");
    }

    @Test
    @DisplayName("종목 매핑 있는 토픽과 없는 토픽이 한 배열에 섞여 있다 — 목록이 두 구획으로 나뉘지 않는다")
    void mappedAndUnmappedShareOneList() throws Exception {
        List<JsonNode> topics = topics();
        List<String> impacts = topics.stream().map(t -> t.get("impact").asText()).toList();

        // C(indirect) · E(direct) · A(direct) · D(indirect) · B(direct) · F(direct) — indirect가
        // direct 사이사이에 끼어 있다. 앞뒤로 뭉쳐 있었다면 그룹을 나눈 것과 같은 모양이 나왔을 것이다.
        assertThat(impacts).containsExactly("indirect", "direct", "direct", "indirect", "direct", "direct");
    }

    @Test
    @DisplayName("★ 독일(de) 토픽은 점수가 높아도 목록에서 아예 빠진다 — 번역 품질 문제(2026-09-17)")
    void germanTopicsAreExcludedRegardlessOfScore() throws Exception {
        List<JsonNode> topics = topics();

        assertThat(topics.stream().map(t -> t.get("id").asLong())).as("G(독일, 종목 연결·confidence 0.99)가 없어야 한다")
                .doesNotContain(ids[6]);
        assertThat(topics).as("de 토픽이 하나도 없어야 한다")
                .allSatisfy(t -> assertThat(t.get("country").get("code").asText()).isNotEqualTo("de"));
        assertThat(topics).hasSize(6);
    }

    @Test
    @DisplayName("뱃지는 새 필드가 아니라 기존 impact 그대로다")
    void badgeReusesExistingImpactField() throws Exception {
        List<JsonNode> topics = topics();
        assertThat(topics).allSatisfy(t -> assertThat(t.get("impact").asText()).isIn("direct", "indirect"));
        assertThat(topics).noneSatisfy(t -> assertThat(t.has("impactType")).isTrue());
    }
}
