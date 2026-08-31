package com.penguinmilk.backend.common.web;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.servlet.HandlerExceptionResolver;

/**
 * 필터 계층 예외를 HandlerExceptionResolver로 위임해 GlobalExceptionHandler(유일한 출구)가
 * 같은 ErrorResponse를 만들게 한다(R-06). 필터에서 직접 JSON을 쓰지 않는다.
 */
public class FilterExceptionBridge extends OncePerRequestFilter {

    private final HandlerExceptionResolver resolver;

    public FilterExceptionBridge(HandlerExceptionResolver resolver) {
        this.resolver = resolver;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        try {
            chain.doFilter(request, response);
        } catch (Exception ex) {
            resolver.resolveException(request, response, null, ex);
        }
    }
}
