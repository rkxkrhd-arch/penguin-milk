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
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.web.servlet.MockMvc;

/**
 * 004 계약 검사 — {@code specs/004-ranking/contracts/README.md §1·§3}.
 *
 * <p>004도 계약 파일을 만들지 않는다. 일곱 경로 모두 001 {@code openapi.yaml}이 진실이고
 * 004는 <b>구현만</b> 한다(헌법 I). 비교 규칙은 {@link ContractDocs}에 있고 여기는 소유 경로 목록만 갖는다 —
 * 001 {@code OpenApiDiffTest}가 이 목록을 "004 소유"로 제외해 둔 그 목록이다.
 *
 * <p>{@code ContractDocs}가 패키지 전용이라 이 테스트도 {@code contract} 패키지에 산다
 * (002 {@code CompanyContractTest}와 같은 자리).
 *
 * <p><b>일곱 경로 모두 구현 필수다</b>(T069). 스토리를 채우는 동안에는 미구현을 경고로만 남겼지만
 * (001 {@code OpenApiDiffTest}가 쓴 방식) US5로 마지막 경로까지 들어왔다. 이제 하나가 사라지거나
 * 계약과 어긋나면 빌드가 빨갛게 된다 — 그것이 이 테스트가 존재하는 이유다.
 *
 * <p>경고로 두는 동안 이 테스트는 "있으면 검사, 없으면 넘어감"이었다. 그 상태로 남겨 두면
 * 누가 컨트롤러를 지웠을 때 <b>계약 검사가 조용히 통과한다</b>.
 */
@SpringBootTest
@AutoConfigureMockMvc
class RankingContractTest extends PostgresRedisContainers {

    /** 004가 구현하는 경로 7개. contracts/README.md §1 표와 1:1. */
    private static final Set<String> OWNED = Set.of(
            "GET /api/ranking",                          // FR-001~004·012  랭킹·라이벌 탭
            "GET /api/ranking/search",                   // FR-010·011      닉네임으로 사람 찾기
            "GET /api/ranking/suggest",                  // FR-010·011      입력 중 자동완성
            "POST /api/rivals",                          // FR-010·011      등록(멱등 201)
            "DELETE /api/rivals/{userId}",               // FR-011          해제
            "GET /api/users/{userId}/portfolio",         // FR-014~016·022  열람·성적표·컷인
            "GET /api/users/me/orders");                 // FR-019·020      성적표 주문 목록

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
    @DisplayName("004 소유 경로 7개가 계약에 정의되어 있다 — 없으면 001에 정정 요청부터")
    void ownedPathsAreDeclaredInContract() {
        Set<String> missing = new TreeSet<>(OWNED);
        missing.removeAll(ContractDocs.operations(contract));

        assertThat(missing)
                .as("계약에 없는 경로는 구현하지 않는다. 새 엔드포인트는 근거 FR과 계약 MR이 먼저다(헌법 I)")
                .isEmpty();
    }

    @Test
    @DisplayName("004 소유 경로 7개가 전부 구현돼 있다 — 하나가 사라지면 여기서 걸린다")
    void allOwnedPathsAreImplemented() throws Exception {
        Set<String> missing = new TreeSet<>(OWNED);
        missing.removeAll(ContractDocs.operations(generated()));

        assertThat(missing)
                .as("계약에 선언된 경로가 서비스에 없다 — 계약과 구현이 갈라졌다(헌법 I)")
                .isEmpty();
    }

    @Test
    @DisplayName("구현한 경로는 계약과 응답 상태·200 스키마 속성이 일치한다")
    void implementedOperationsMatchContract() throws Exception {
        for (String op : OWNED) {
            ContractDocs.assertMatchesContract(generated(), contract, op);
        }
    }
}
