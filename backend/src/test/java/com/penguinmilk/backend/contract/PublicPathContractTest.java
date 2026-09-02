package com.penguinmilk.backend.contract;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

import com.penguinmilk.backend.support.PostgresRedisContainers;
import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.Operation;
import io.swagger.v3.oas.models.PathItem;
import java.util.TreeMap;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.web.servlet.MockMvc;

/**
 * 계약의 {@code security: []}와 실제 {@code SecurityConfig}가 어긋나지 않는다.
 *
 * <p><b>이 테스트가 없어서 실제로 놓쳤다</b>(2026-09-02): 005가 {@code /api/keywords/trending}을
 * {@code security: []}로 선언했는데 {@code PERMIT_ALL_GET}에 넣지 않아 401이었다.
 * 계약 스키마 비교({@code ContractDocs})는 응답 모양만 보므로 이걸 잡지 못한다.
 *
 * <p>새 공개 GET 경로를 만들 때마다 두 곳을 고쳐야 하는데, 한 곳을 빠뜨리면
 * <b>화면에서만 401로 나타난다</b> — 배포 전에 여기서 잡는다.
 */
@SpringBootTest
@AutoConfigureMockMvc
class PublicPathContractTest extends PostgresRedisContainers {

    @Autowired
    private MockMvc mvc;

    private static OpenAPI contract;

    @BeforeAll
    static void loadContract() throws Exception {
        contract = ContractDocs.loadContract();
    }

    /**
     * {@code /api/topics/{topicId}} → {@code /api/topics/1}.
     * 정규식을 쓰지 않는다 — Java 21에서 {@code \{}가 문자열 템플릿 문법과 겹쳐 컴파일이 깨진다.
     */
    private static String fillPathVariables(String path) {
        StringBuilder out = new StringBuilder(path.length());
        int i = 0;
        while (i < path.length()) {
            char c = path.charAt(i);
            if (c == '{') {
                int end = path.indexOf('}', i);
                if (end < 0) {
                    out.append(path, i, path.length());
                    break;
                }
                out.append('1');
                i = end + 1;
            } else {
                out.append(c);
                i++;
            }
        }
        return out.toString();
    }

    @Test
    @DisplayName("★ 계약이 security: []로 선언한 GET 경로는 비로그인으로 401·403이 아니다")
    void publicGetPathsAreReachableAnonymously() throws Exception {
        TreeMap<String, Integer> blocked = new TreeMap<>();

        for (var entry : contract.getPaths().entrySet()) {
            PathItem item = entry.getValue();
            Operation get = item.getGet();
            // security: [] = 빈 목록. null이면 전역 기본(인증 필요)이라 대상이 아니다.
            if (get == null || get.getSecurity() == null || !get.getSecurity().isEmpty()) {
                continue;
            }
            String path = entry.getKey();
            // 경로 변수는 아무 값이나 넣는다 — 404는 통과다. 401·403만 문제다.
            String probe = fillPathVariables(path);
            if (probe.startsWith("/oauth2")) {
                continue; // 라이브러리가 처리하는 리다이렉트 경로
            }

            int status = mvc.perform(get(probe)).andReturn().getResponse().getStatus();
            if (status == 401 || status == 403) {
                blocked.put(path, status);
            }
        }

        assertThat(blocked)
                .as("계약은 공개인데 SecurityConfig가 막은 경로 — PERMIT_ALL_GET에 추가한다")
                .isEmpty();
    }
}
