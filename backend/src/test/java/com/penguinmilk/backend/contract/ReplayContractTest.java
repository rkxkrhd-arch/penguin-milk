package com.penguinmilk.backend.contract;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.penguinmilk.backend.support.PostgresRedisContainers;
import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.Operation;
import io.swagger.v3.oas.models.PathItem;
import java.util.Set;
import java.util.TreeSet;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.web.servlet.MockMvc;

/**
 * 009 계약 검사(S13) — {@code plan-serving.md §계약}.
 *
 * <p>009도 계약 파일을 만들지 않는다. 열넷 전부 001 {@code openapi.yaml}이 진실이고 009는 <b>구현만</b>
 * 한다(헌법 I). 비교 규칙은 {@link ContractDocs}에 있고 여기는 <b>009 소유 경로 목록</b>만 갖는다 —
 * 005 {@code NewsContractTest}와 같은 방식이다.
 *
 * <p>여기서 함께 굳히는 것 둘. ① <b>되돌리는 경로가 계약에 없다</b>(SC-012 — 화면·주소·API 통틀어
 * 0개. 만들지 않는 것이 계약이다). ② <b>주차 화면 응답에 해설이 없다</b>(FR-049-A — 플레이 도중에
 * 보이면 답을 알려 주는 셈이다).
 */
@SpringBootTest
@AutoConfigureMockMvc
class ReplayContractTest extends PostgresRedisContainers {

    private static final Logger log = LoggerFactory.getLogger(ReplayContractTest.class);

    /** 009가 구현하는 경로 — plan-serving §계약의 열셋 + 뉴스 커버리지. */
    static final Set<String> OWNED = Set.of(
            "GET /api/news/coverage",                                // FR-008·010·014
            "GET /api/replay/presets",                               // FR-019·020·021
            "GET /api/replay/sessions/current",                      // FR-027·029
            "POST /api/replay/sessions",                             // FR-023·027
            "POST /api/replay/sessions/{sessionId}/advance",         // FR-028·042
            "POST /api/replay/sessions/{sessionId}/finish",          // FR-025·032
            "GET /api/replay/sessions/{sessionId}/week",             // FR-031·033·040
            "GET /api/replay/sessions/{sessionId}/order-panel",      // FR-030·039
            "POST /api/replay/sessions/{sessionId}/orders/preview",  // FR-030·034
            "POST /api/replay/sessions/{sessionId}/orders",          // FR-030
            "POST /api/replay/sessions/{sessionId}/views",           // FR-047
            "GET /api/replay/runs/{runId}/scorecard",                // FR-043~049-A
            "GET /api/replay/runs");                                 // FR-023·025

    /** 되돌리기·건너뛰기를 뜻하는 경로 조각. 조각 전체가 이 말과 같을 때만 잡는다. */
    private static final Set<String> REWIND_SEGMENTS = Set.of(
            "rewind", "back", "prev", "previous", "undo", "rollback", "reset", "goto", "jump", "weeks");

    @Autowired
    private MockMvc mvc;

    private static OpenAPI contract;
    private static OpenAPI generated;

    @BeforeAll
    static void loadContract() throws Exception {
        contract = ContractDocs.loadContract();
    }

    private OpenAPI generated() throws Exception {
        if (generated == null) {
            generated = ContractDocs.parse(mvc.perform(get("/v3/api-docs"))
                    .andExpect(status().isOk())
                    .andReturn().getResponse().getContentAsString());
        }
        return generated;
    }

    @Test
    @DisplayName("009 소유 경로가 계약에 정의되어 있다 — 없으면 001에 정정 요청부터")
    void ownedPathsAreDeclaredInContract() {
        Set<String> contractOps = ContractDocs.operations(contract);

        Set<String> missing = new TreeSet<>(OWNED);
        missing.removeAll(contractOps);
        assertThat(missing)
                .as("계약에 없는 009 경로 — openapi.yaml을 먼저 고친다(헌법 I)")
                .isEmpty();
    }

    @Test
    @DisplayName("★ 구현된 009 경로는 계약과 일치한다 — 미구현은 경고만")
    void implementedOwnedPathsMatchContract() throws Exception {
        Set<String> generatedOps = ContractDocs.operations(generated());

        Set<String> pending = new TreeSet<>();
        for (String op : new TreeSet<>(OWNED)) {
            if (!generatedOps.contains(op)) {
                pending.add(op);
                continue;
            }
            ContractDocs.assertMatchesContract(generated(), contract, op);
        }
        pending.forEach(op -> log.warn("009 소유 경로 미구현(US2~US5에서 구현 예정): {}", op));
    }

    /**
     * SC-012 — 주차를 되돌리는 경로가 <b>계약에도 구현에도</b> 없다. 경로 이름에 되감기·이전·뒤로를
     * 뜻하는 말이 들어간 오퍼레이션이 하나도 없어야 한다. 이름으로 잡는 것은 완전하지 않지만,
     * 되돌리는 경로를 만들면서 그 뜻을 이름에서 뺄 이유가 없다 — 그것은 실수가 아니라 작정이고,
     * 작정한 우회는 리뷰의 몫이다.
     */
    @Test
    @DisplayName("★ SC-012 — 되돌리는 경로가 계약에도 구현에도 없다")
    void noRewindPathExists() throws Exception {
        Set<String> all = new TreeSet<>(ContractDocs.operations(contract));
        all.addAll(ContractDocs.operations(generated()));

        assertThat(all.stream()
                .filter(op -> op.startsWith("GET /api/replay") || op.startsWith("POST /api/replay")
                        || op.startsWith("PUT /api/replay") || op.startsWith("PATCH /api/replay")
                        || op.startsWith("DELETE /api/replay"))
                .filter(op -> {
                    // 경로 조각 단위로 본다 — `presets`가 `reset`을, `preview`가 `prev`를 품고 있어 부분 문자열로는 오탐한다.
                    String path = op.substring(op.indexOf(' ') + 1).toLowerCase();
                    Set<String> segments = Set.of(path.split("/"));
                    boolean rewindWord = segments.stream().anyMatch(REWIND_SEGMENTS::contains);
                    // 주차 번호가 주소에 실리는 형태 — `/week/{n}`·`/weeks/{n}`이면 주소로 목적지를 정할 수 있다
                    boolean weekInPath = path.matches(".*/weeks?/\\{[^}]+}.*");
                    return rewindWord || weekInPath;
                }))
                .as("주차를 되돌리거나 임의 주차로 가는 경로는 0개여야 한다(FR-029·FR-042)")
                .isEmpty();

        // 전진은 몸통에 현재 주차를 싣는 POST 하나뿐이고, 경로에 주차 번호가 없다 — 주소로 목적지를 정할 수 없다.
        PathItem advance = contract.getPaths().get("/api/replay/sessions/{sessionId}/advance");
        assertThat(advance).isNotNull();
        Operation post = advance.getPost();
        assertThat(post).isNotNull();
        assertThat(advance.getPut()).isNull();
        assertThat(advance.getPatch()).isNull();
        assertThat(advance.getDelete()).isNull();
    }

    /** FR-049-A — 주차 화면 응답 스키마에 해설 필드가 없다. 채점표에만 있다. */
    @Test
    @DisplayName("★ FR-049-A — 주차 화면(ReplayWeek)에는 commentary가 없고 채점표(ReplayScorecard)에는 있다")
    void commentaryLivesOnlyInTheScorecard() {
        var schemas = contract.getComponents().getSchemas();
        assertThat(schemas.get("ReplayWeek").getProperties()).doesNotContainKey("commentary");
        assertThat(schemas.get("ScenarioPreset").getProperties()).doesNotContainKey("commentary");
        assertThat(schemas.get("ReplayScorecard").getProperties()).containsKey("commentary");
        // 랭킹 필드도 없다(FR-048)
        @SuppressWarnings("unchecked")
        Set<String> scorecardKeys = new TreeSet<>((Set<String>) schemas.get("ReplayScorecard").getProperties().keySet());
        assertThat(scorecardKeys).noneMatch(key -> key.toLowerCase().contains("rank"));
    }
}
