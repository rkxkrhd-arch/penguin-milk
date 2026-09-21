package com.penguinmilk.backend.common.observability;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import net.logstash.logback.argument.StructuredArguments;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * 요청 완료 시 JSON 한 줄(R-12): method, path, status, ms. MDC의 requestId·userId는 인코더가 싣는다.
 * userId는 내부 id만 — 닉네임·이메일을 로그에 남기지 않는다(헌법 VII).
 *
 * <p>두 값을 넣는 자리는 각각 {@code RequestIdFilter}와 {@link UserIdMdcFilter}다. 이 필터는
 * 시큐리티 바깥(-109)이라 여기서 SecurityContext를 읽으면 이미 비워진 뒤다 — 그래서 userId는
 * 안쪽 필터가 미리 MDC에 실어 둔 것을 인코더가 집어 간다.
 */
public class RequestLogFilter extends OncePerRequestFilter {

    private static final Logger log = LoggerFactory.getLogger("request");

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        long startNanos = System.nanoTime();
        try {
            chain.doFilter(request, response);
        } finally {
            long ms = (System.nanoTime() - startNanos) / 1_000_000;
            log.info("request",
                    StructuredArguments.kv("method", request.getMethod()),
                    StructuredArguments.kv("path", request.getRequestURI()),
                    StructuredArguments.kv("status", response.getStatus()),
                    StructuredArguments.kv("ms", ms));
        }
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = request.getRequestURI();
        return path.equals("/health") || path.equals("/prometheus");
    }
}
