package com.penguinmilk.backend.contract;

import static org.assertj.core.api.Assertions.assertThat;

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

/**
 * 계약 검사 공용 도우미 — {@code /v3/api-docs}(구현) ↔ {@code contracts/openapi.yaml}(진실).
 *
 * <p>002~008도 각자 소유 경로를 같은 방식으로 검사해야 하는데, 스펙마다 001 파일에 상수를 더하면
 * 소유가 뒤섞인다. 그래서 비교 규칙을 여기 두고 <b>소유 경로 목록만 스펙별 테스트가 갖는다</b>.
 *
 * <p>⚠️ <b>001 {@code OpenApiDiffTest}는 아직 자기 사본을 갖고 있다.</b> 같은 로직이 두 벌이므로
 * 여기를 고치면 저기도 봐야 한다. 001 파일을 건드리지 않기로 한 결과이며(남의 스펙 소유),
 * 001 오너가 옮기기로 하면 그때 한 벌이 된다.
 *
 * <p>중첩·타입 수준 딥 비교는 후속 — openapi-diff 2.0.1이 계약의 {@code oneOf} null 참조에서
 * NPE라 도구를 못 쓴다(001 T030 주석).
 *
 * <p><b>{@code allOf}는 구성원의 속성을 합쳐 본다</b>(009 S13). 계약의 {@code OrderPreview}·{@code OrderResult}가
 * {@code allOf: [Costs, {…}]}라 최상위 {@code properties}가 비어 있는데, 그것을 "스키마 없음"으로 읽으면 세션
 * 주문 경로({@code POST /api/replay/sessions/{id}/orders…})를 대조할 수 없다. 합친 속성 이름 집합이 곧 응답의
 * 최상위 속성이다 — 구현 문서(springdoc)는 record 하나로 펼쳐 내보내므로 그쪽과 그대로 비교된다.
 */
final class ContractDocs {

    private ContractDocs() {
    }

    static OpenAPI loadContract() throws Exception {
        return parse(Files.readString(Path.of("../specs/001-foundation/contracts/openapi.yaml")));
    }

    static OpenAPI parse(String content) {
        OpenAPI api = new OpenAPIParser().readContents(content, null, null).getOpenAPI();
        assertThat(api).as("OpenAPI 문서 파싱 실패").isNotNull();
        return api;
    }

    /** {@code "GET /api/companies"} 형태의 모든 오퍼레이션. */
    static Set<String> operations(OpenAPI api) {
        Set<String> ops = new TreeSet<>();
        api.getPaths().forEach((path, item) ->
                item.readOperationsMap().forEach((method, op) -> ops.add(method + " " + path)));
        return ops;
    }

    static Operation operation(OpenAPI api, String key) {
        String[] parts = key.split(" ", 2);
        PathItem item = api.getPaths().get(parts[1]);
        assertThat(item).as("경로 없음: %s", key).isNotNull();
        Operation op = item.readOperationsMap().get(PathItem.HttpMethod.valueOf(parts[0]));
        assertThat(op).as("메서드 없음: %s", key).isNotNull();
        return op;
    }

    /**
     * 구현된 오퍼레이션 하나가 계약과 맞는지 — 응답 상태는 계약의 부분집합이어야 하고,
     * 200 응답 스키마의 최상위 속성 이름은 계약과 같아야 한다(필드 추가·삭제·개명 검출).
     */
    static void assertMatchesContract(OpenAPI generated, OpenAPI contract, String op) {
        Operation generatedOp = operation(generated, op);
        Operation contractOp = operation(contract, op);

        Set<String> generatedStatuses = new TreeSet<>(generatedOp.getResponses().keySet());
        Set<String> contractStatuses = new TreeSet<>(contractOp.getResponses().keySet());
        generatedStatuses.removeAll(contractStatuses);
        generatedStatuses.remove("default");
        assertThat(generatedStatuses)
                .as("%s — 계약에 없는 응답 상태", op)
                .isEmpty();

        // 한쪽에만 스키마가 없는 것도 위반 — 스키마 전체 삭제는 가장 큰 형태의 필드 삭제다.
        // 양쪽 다 없을 때만(204류) 건너뛴다.
        Set<String> contractProps = topLevelProperties(contract, contractOp.getResponses().get("200"));
        Set<String> generatedProps = topLevelProperties(generated, generatedOp.getResponses().get("200"));
        if (contractProps == null && generatedProps == null) {
            return;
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

    /** 200 응답 첫 미디어 타입 스키마를 $ref 1단 해석해 최상위 속성 이름 집합으로. 스키마 없으면 null. */
    static Set<String> topLevelProperties(OpenAPI api, ApiResponse response) {
        if (response == null || response.getContent() == null || response.getContent().isEmpty()) {
            return null;
        }
        MediaType mediaType = response.getContent().values().iterator().next();
        Schema<?> schema = resolve(api, mediaType.getSchema());
        if (schema == null) {
            return null;
        }
        Set<String> names = new TreeSet<>();
        if (schema.getProperties() != null) {
            names.addAll(schema.getProperties().keySet());
        }
        if (schema.getAllOf() != null) {
            for (Schema<?> member : schema.getAllOf()) {
                Schema<?> resolved = resolve(api, member);
                if (resolved != null && resolved.getProperties() != null) {
                    names.addAll(resolved.getProperties().keySet());
                }
            }
        }
        return names.isEmpty() ? null : names;
    }

    static Schema<?> resolve(OpenAPI api, Schema<?> schema) {
        if (schema == null) {
            return null;
        }
        if (schema.get$ref() != null) {
            // components 자체가 없을 수 있다 — 재사용 스키마가 하나도 없는 문서(액추에이터만 노출된
            // 초기 컨텍스트 등). 여기서 NPE가 나면 "속성이 계약과 다름" 대신 원인 없는 실패가 된다.
            if (api.getComponents() == null) {
                return null;
            }
            String name = schema.get$ref().substring(schema.get$ref().lastIndexOf('/') + 1);
            Map<String, Schema> schemas = api.getComponents().getSchemas();
            return schemas == null ? null : schemas.get(name);
        }
        return schema;
    }
}
