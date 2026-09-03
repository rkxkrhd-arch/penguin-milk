package com.penguinmilk.backend.common.error;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.penguinmilk.backend.common.web.RequestIdFilter;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * R-06 — 전역 핸들러가 유일한 출구인지. MockMvc standalone(컨테이너 불필요).
 * 헌법 IX: 이 테스트가 T012 구현보다 먼저다.
 */
class GlobalExceptionHandlerTest {

    private MockMvc mvc;

    @RestController
    @RequestMapping("/boom")
    static class BoomController {

        record Req(@NotBlank String name) {
        }

        @PostMapping("/custom")
        void custom() {
            throw new CustomError(ErrorCode.NICKNAME_TAKEN);
        }

        @PostMapping(value = "/valid", consumes = MediaType.APPLICATION_JSON_VALUE)
        void valid(@Valid @RequestBody Req req) {
        }

        @PostMapping("/integrity")
        void integrity() {
            throw new DataIntegrityViolationException(
                    "duplicate key value violates unique constraint ux_users_nickname_ci");
        }

        @PostMapping("/integrity-other")
        void integrityOther() {
            throw new DataIntegrityViolationException(
                    "insert or update on table orders violates foreign key constraint orders_company_id_fkey");
        }

        @PostMapping("/unknown")
        void unknown() {
            throw new IllegalStateException("secret internal detail - must not leak");
        }
    }

    @BeforeEach
    void setUp() {
        mvc = MockMvcBuilders.standaloneSetup(new BoomController())
                .setControllerAdvice(new GlobalExceptionHandler())
                .addFilters(new RequestIdFilter())
                .build();
    }

    @Test
    void customError_mapsToCodeStatusAndBody() throws Exception {
        mvc.perform(post("/boom/custom"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("NICKNAME_TAKEN"))
                .andExpect(jsonPath("$.retryable").value(false))
                .andExpect(jsonPath("$.message").isNotEmpty())
                .andExpect(jsonPath("$.requestId").isNotEmpty());
    }

    @Test
    void beanValidation_mapsTo400ValidationWithDetails() throws Exception {
        mvc.perform(post("/boom/valid")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION"))
                .andExpect(jsonPath("$.details.name").isNotEmpty());
    }

    @Test
    void nicknameUniqueViolation_mapsTo409NicknameTaken() throws Exception {
        mvc.perform(post("/boom/integrity"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("NICKNAME_TAKEN"));
    }

    @Test
    void otherIntegrityViolation_mapsTo500InternalNot409() throws Exception {
        mvc.perform(post("/boom/integrity-other"))
                .andExpect(status().isInternalServerError())
                .andExpect(jsonPath("$.code").value("INTERNAL"));
    }

    @Test
    void unknownException_mapsTo500InternalWithoutLeak() throws Exception {
        MvcResult result = mvc.perform(post("/boom/unknown"))
                .andExpect(status().isInternalServerError())
                .andExpect(jsonPath("$.code").value("INTERNAL"))
                .andExpect(jsonPath("$.requestId").isNotEmpty())
                .andReturn();
        String body = result.getResponse().getContentAsString();
        assertThat(body).doesNotContain("IllegalStateException").doesNotContain("secret internal detail");
    }

    @Test
    void requestId_matchesResponseHeader() throws Exception {
        MvcResult result = mvc.perform(post("/boom/custom").header("X-Request-Id", "req-123"))
                .andExpect(header().string("X-Request-Id", "req-123"))
                .andExpect(jsonPath("$.requestId").value("req-123"))
                .andReturn();
        assertThat(result.getResponse().getStatus()).isEqualTo(409);
    }
}
