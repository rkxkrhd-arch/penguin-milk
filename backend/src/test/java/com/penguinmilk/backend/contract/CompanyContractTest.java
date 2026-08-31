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
 * 002 계약 검사(T008) — {@code specs/002-stock-page/contracts/README.md §1}.
 *
 * <p>002는 계약 파일을 만들지 않는다. 5개 경로 모두 001 {@code openapi.yaml}이 진실이고
 * 002는 <b>구현만</b> 한다(헌법 I). 이 테스트가 구현과 계약이 벌어지는 것을 막는다.
 *
 * <p>비교 규칙은 {@link ContractDocs}에 있다. 여기는 <b>002 소유 경로 목록</b>만 갖는다.
 *
 * <p><b>002가 구현하지 않는 경로</b>는 여기서 검사하지 않는다 — {@code order-panel}은 003,
 * {@code /api/quotes}·{@code /api/fx/usdkrw}는 001 공유 계약이다(헌법 III에 따라 002는 직접
 * 호출도 하지 않는다). "구현하지 않았음"을 계약 문서만 보고 증명할 수는 없고, 소유 경계는
 * {@code contracts/README.md §1}이 문서로 정한다.
 */
@SpringBootTest
@AutoConfigureMockMvc
class CompanyContractTest extends PostgresRedisContainers {

    private static final Logger log = LoggerFactory.getLogger(CompanyContractTest.class);

    /** 002가 구현하는 경로 5개. contracts/README.md §1 표와 1:1. */
    private static final Set<String> OWNED = Set.of(
            "GET /api/companies",                            // FR-001~007  스크리너
            "GET /api/companies/{companyId}",                // FR-008·012·013  상세 헤더
            "GET /api/companies/{companyId}/chart",          // FR-009~011  일봉·MA·거래량
            "GET /api/companies/{companyId}/topics",         // FR-014~017  핀·뉴스·캡션
            "GET /api/companies/{companyId}/metrics");       // FR-019~023  참고 지표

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
    @DisplayName("002 소유 경로 5개가 계약에 정의되어 있다 — 없으면 001에 정정 요청부터")
    void ownedPathsAreDeclaredInContract() {
        Set<String> contractOps = ContractDocs.operations(contract);

        Set<String> missing = new TreeSet<>(OWNED);
        missing.removeAll(contractOps);
        assertThat(missing)
                .as("계약에 없는 002 경로 — openapi.yaml을 먼저 고친다(헌법 I)")
                .isEmpty();
    }

    @Test
    @DisplayName("★ 구현된 002 경로는 계약과 일치한다 — 미구현은 경고만")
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
        pending.forEach(op -> log.warn("002 소유 경로 미구현(US1~US4에서 구현 예정): {}", op));
    }
}
