package com.penguinmilk.backend.common.web;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import com.penguinmilk.backend.common.error.GlobalExceptionHandler;
import jakarta.servlet.Filter;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServlet;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.http.converter.json.MappingJackson2HttpMessageConverter;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.context.support.StaticWebApplicationContext;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.servlet.HandlerExceptionResolver;
import org.springframework.web.servlet.mvc.method.annotation.ExceptionHandlerExceptionResolver;

/**
 * R-06 — 필터 계층에서 난 예외가 HandlerExceptionResolver를 거쳐
 * 전역 핸들러와 같은 ErrorResponse로 나오는지. 먼저 실패(헌법 IX).
 */
class FilterExceptionBridgeTest {

    private final ObjectMapper objectMapper = new ObjectMapper();

    private HandlerExceptionResolver resolverBackedByGlobalHandler() {
        var context = new StaticWebApplicationContext();
        context.registerSingleton("globalExceptionHandler", GlobalExceptionHandler.class);
        var resolver = new ExceptionHandlerExceptionResolver();
        resolver.setMessageConverters(List.of(new MappingJackson2HttpMessageConverter()));
        resolver.setApplicationContext(context);
        resolver.afterPropertiesSet();
        return resolver;
    }

    private static Filter throwing(RuntimeException toThrow) {
        return new OncePerRequestFilter() {
            @Override
            protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
                    throws ServletException, IOException {
                throw toThrow;
            }
        };
    }

    private MockHttpServletResponse runThroughBridge(RuntimeException ex) throws Exception {
        var bridge = new FilterExceptionBridge(resolverBackedByGlobalHandler());
        var request = new MockHttpServletRequest("GET", "/api/anything");
        var response = new MockHttpServletResponse();
        var chain = new MockFilterChain(new HttpServlet() {
        }, new RequestIdFilter(), bridge, throwing(ex));
        chain.doFilter(request, response);
        return response;
    }

    @Test
    void customErrorInFilter_producesSameErrorResponse() throws Exception {
        var response = runThroughBridge(new CustomError(ErrorCode.UNAUTHENTICATED));
        assertThat(response.getStatus()).isEqualTo(401);
        JsonNode body = objectMapper.readTree(response.getContentAsString());
        assertThat(body.get("code").asText()).isEqualTo("UNAUTHENTICATED");
        assertThat(body.get("requestId").asText()).isNotBlank();
    }

    @Test
    void runtimeExceptionInFilter_producesInternalErrorResponse() throws Exception {
        var response = runThroughBridge(new IllegalStateException("boom"));
        assertThat(response.getStatus()).isEqualTo(500);
        JsonNode body = objectMapper.readTree(response.getContentAsString());
        assertThat(body.get("code").asText()).isEqualTo("INTERNAL");
        assertThat(response.getContentAsString()).doesNotContain("boom");
    }
}
