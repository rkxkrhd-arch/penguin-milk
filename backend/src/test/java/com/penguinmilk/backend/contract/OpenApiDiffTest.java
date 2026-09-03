package com.penguinmilk.backend.contract;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.penguinmilk.backend.support.PostgresRedisContainers;
import io.swagger.parser.OpenAPIParser;
import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.Operation;
import io.swagger.v3.oas.models.PathItem;
import io.swagger.v3.oas.models.media.MediaType;
import io.swagger.v3.oas.models.media.Schema;
import io.swagger.v3.oas.models.responses.ApiResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.web.servlet.MockMvc;

/**
 * 계약 검사(T030) — /v3/api-docs(구현) ↔ contracts/openapi.yaml(진실).
 * (a) 구현된 경로·메서드가 계약에 없으면 실패(FR-027 — 계약을 먼저 고친다).
 * (b) 이 단계(-9)에서 구현 의무인 경로가 없으면 실패. 스토리(-17~-21) 몫은 경고.
 * (c) 001 소유·구현된 경로: 응답 상태가 계약의 부분집합인지, 200 응답 스키마의 최상위 속성 이름이
 *     계약과 일치하는지 비교(필드 추가·삭제·개명 검출). 중첩·타입 수준 딥 비교는 후속 —
 *     openapi-diff 2.0.1이 계약의 oneOf null 참조에서 NPE라 도구를 못 쓴다.
 * /health는 Actuator라 api-docs에 없음 — quickstart §2가 검증.
 */
@SpringBootTest
@AutoConfigureMockMvc
class OpenApiDiffTest extends PostgresRedisContainers {

    private static final Logger log = LoggerFactory.getLogger(OpenApiDiffTest.class);

    /** 001 소유 전체. /api/users/me/orders·/api/users/{userId}/portfolio는 004 소유라 제외. */
    private static final Set<String> OWNED = Set.of(
            "GET /api/auth/me",
            "POST /api/auth/logout",
            "GET /api/users/nickname-available",
            "POST /api/users/me/nickname",
            "DELETE /api/users/me",
            "GET /api/fx/usdkrw",
            "GET /api/quotes/{companyId}",
            "GET /api/wallet");

    /** -9 골격에서 구현 의무(계약 ①③) — 없으면 실패. 나머지 OWNED는 -17~-21 몫. */
    private static final Set<String> REQUIRED_IN_SKELETON = Set.of(
            "GET /api/auth/me",
            "GET /api/quotes/{companyId}");

    @Autowired
    private MockMvc mvc;

    private static OpenAPI generated;
    private static OpenAPI contract;

    @BeforeAll
    static void loadContract() throws Exception {
        contract = parse(Files.readString(Path.of("../specs/001-foundation/contracts/openapi.yaml")));
    }

    private OpenAPI generated() throws Exception {
        if (generated == null) {
            generated = parse(mvc.perform(get("/v3/api-docs"))
                    .andExpect(status().isOk())
                    .andReturn().getResponse().getContentAsString());
        }
        return generated;
    }

    @Test
    void implementedPathsMustExistInContract() throws Exception {
        Set<String> generatedOps = operations(generated());
        Set<String> contractOps = operations(contract);

        Set<String> undeclared = new TreeSet<>(generatedOps);
        undeclared.removeAll(contractOps);
        assertThat(undeclared)
                .as("계약(openapi.yaml)에 없는 경로가 구현됨 — 계약을 먼저 고치거나 경로를 제거하라(FR-027)")
                .isEmpty();

        Set<String> missingRequired = new TreeSet<>(REQUIRED_IN_SKELETON);
        missingRequired.removeAll(generatedOps);
        assertThat(missingRequired)
                .as("-9 골격에서 구현 의무인 001 소유 경로가 없음")
                .isEmpty();

        Set<String> missingOwned = new TreeSet<>(OWNED);
        missingOwned.removeAll(generatedOps);
        missingOwned.removeAll(REQUIRED_IN_SKELETON);
        missingOwned.forEach(op -> log.warn("001 소유 경로 미구현(-17~-21에서 구현 예정): {}", op));
    }

    @Test
    void ownedOperationsMatchContractSchemas() throws Exception {
        Set<String> generatedOps = operations(generated());
        for (String op : OWNED) {
            if (!generatedOps.contains(op)) {
                continue;   // 미구현 — 위 테스트가 경고/실패를 담당
            }
            Operation generatedOp = operation(generated(), op);
            Operation contractOp = operation(contract, op);

            // 구현이 문서화한 응답 상태 ⊆ 계약의 응답 상태
            Set<String> generatedStatuses = new TreeSet<>(generatedOp.getResponses().keySet());
            Set<String> contractStatuses = new TreeSet<>(contractOp.getResponses().keySet());
            generatedStatuses.removeAll(contractStatuses);
            generatedStatuses.remove("default");
            assertThat(generatedStatuses)
                    .as("%s — 계약에 없는 응답 상태", op)
                    .isEmpty();

            // 200 응답 스키마의 최상위 속성 이름 일치. 한쪽에만 스키마가 없는 것도 위반이다 —
            // 스키마 전체 삭제는 가장 큰 형태의 필드 삭제. 양쪽 다 없을 때만(204류) 건너뛴다.
            Set<String> contractProps = topLevelProperties(contract, contractOp.getResponses().get("200"));
            Set<String> generatedProps = topLevelProperties(generated(), generatedOp.getResponses().get("200"));
            if (contractProps == null && generatedProps == null) {
                continue;
            }
            assertThat(generatedProps)
                    .as("%s — 계약에는 200 응답 스키마가 있는데 구현 문서에는 없음(또는 속성 없는 스키마)", op)
                    .isNotNull();
            assertThat(contractProps)
                    .as("%s — 구현 문서에는 200 응답 스키마가 있는데 계약에는 없음", op)
                    .isNotNull();
            assertThat(generatedProps)
                    .as("%s — 200 응답의 최상위 속성이 계약과 다름", op)
                    .isEqualTo(contractProps);
        }
    }

    @Test
    void generatedDocParses() throws Exception {
        assertThat(generated().getPaths())
                .containsKeys("/api/auth/me", "/api/quotes/{companyId}", "/api/companies");
    }

    // ── helpers ──

    private static OpenAPI parse(String content) {
        OpenAPI api = new OpenAPIParser().readContents(content, null, null).getOpenAPI();
        assertThat(api).as("OpenAPI 문서 파싱 실패").isNotNull();
        return api;
    }

    private static Set<String> operations(OpenAPI api) {
        Set<String> ops = new TreeSet<>();
        api.getPaths().forEach((path, item) ->
                item.readOperationsMap().forEach((method, op) -> ops.add(method + " " + path)));
        return ops;
    }

    private static Operation operation(OpenAPI api, String key) {
        String[] parts = key.split(" ", 2);
        PathItem item = api.getPaths().get(parts[1]);
        assertThat(item).as("경로 없음: %s", key).isNotNull();
        Operation op = item.readOperationsMap().get(PathItem.HttpMethod.valueOf(parts[0]));
        assertThat(op).as("메서드 없음: %s", key).isNotNull();
        return op;
    }

    /** 200 응답 첫 미디어 타입 스키마를 $ref 1단 해석해 최상위 속성 이름 집합으로. 스키마 없으면 null. */
    private static Set<String> topLevelProperties(OpenAPI api, ApiResponse response) {
        if (response == null || response.getContent() == null || response.getContent().isEmpty()) {
            return null;
        }
        MediaType mediaType = response.getContent().values().iterator().next();
        Schema<?> schema = resolve(api, mediaType.getSchema());
        if (schema == null || schema.getProperties() == null) {
            return null;
        }
        return new TreeSet<>(schema.getProperties().keySet());
    }

    private static Schema<?> resolve(OpenAPI api, Schema<?> schema) {
        if (schema == null) {
            return null;
        }
        if (schema.get$ref() != null) {
            String name = schema.get$ref().substring(schema.get$ref().lastIndexOf('/') + 1);
            Map<String, Schema> schemas = api.getComponents().getSchemas();
            return schemas == null ? null : schemas.get(name);
        }
        return schema;
    }
}
