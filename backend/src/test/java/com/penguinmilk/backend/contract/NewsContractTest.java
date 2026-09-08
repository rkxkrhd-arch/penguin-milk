package com.penguinmilk.backend.contract;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.penguinmilk.backend.support.PostgresRedisContainers;
import io.swagger.v3.oas.models.OpenAPI;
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
 * 005 계약 검사(T010) — {@code specs/005-news-globe/contracts/README.md §1}.
 *
 * <p>005도 계약 파일을 만들지 않는다. 3개 경로 모두 001 {@code openapi.yaml}이 진실이고
 * 005는 <b>구현만</b> 한다(헌법 I). 비교 규칙은 {@link ContractDocs}에 있고
 * 여기는 <b>005 소유 경로 목록</b>만 갖는다 — 002 {@code CompanyContractTest}·
 * 003 {@code OrderContractTest}와 같은 방식이다.
 *
 * <p>001 {@code OpenApiDiffTest}를 건드리지 않는다. 그건 계약 전체의 형식을 보고,
 * 이 파일은 005가 실제로 무엇을 내보내는지를 본다.
 */
@SpringBootTest
@AutoConfigureMockMvc
class NewsContractTest extends PostgresRedisContainers {

    private static final Logger log = LoggerFactory.getLogger(NewsContractTest.class);

    /**
     * 005가 구현하는 경로. contracts/README.md §1 표 + §3 추가분(US5).
     *
     * <p>{@code /api/keywords/trending}은 <b>006 소유</b>({@code tags: [search]})지만 005가
     * 최소 구현을 넣었으므로 계약 일치를 여기서 본다 — 006이 확장할 때 이 테스트가 경계가 된다.
     */
    private static final Set<String> OWNED = Set.of(
            "GET /api/news/globe",         // FR-003·004·022·023  지구본 + 업종 통계
            "GET /api/news/headlines",     // FR-037  오늘의 헤드라인 (기사 수 상위, 국가 무관)
            "GET /api/news/topics",        // FR-008·009  국가별 오늘의 토픽
            "GET /api/topics/{topicId}",   // FR-012~016  토픽 레포트
            "GET /api/news/overlaps",      // FR-024  오늘의 겹침
            "GET /api/keywords/trending"); // FR-025  급증 키워드 (006 소유 경로)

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
    @DisplayName("005 소유 경로가 계약에 정의되어 있다 — 없으면 001에 정정 요청부터")
    void ownedPathsAreDeclaredInContract() {
        Set<String> contractOps = ContractDocs.operations(contract);

        Set<String> missing = new TreeSet<>(OWNED);
        missing.removeAll(contractOps);
        assertThat(missing)
                .as("계약에 없는 005 경로 — openapi.yaml을 먼저 고친다(헌법 I)")
                .isEmpty();
    }

    @Test
    @DisplayName("★ 구현된 005 경로는 계약과 일치한다 — 미구현은 경고만")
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
        pending.forEach(op -> log.warn("005 소유 경로 미구현(US2~US3에서 구현 예정): {}", op));
    }
}
