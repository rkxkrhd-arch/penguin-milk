package com.penguinmilk.backend.common.web;

import com.penguinmilk.backend.common.observability.UserIdMdcFilter;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.UUID;
import org.slf4j.MDC;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * X-Request-Id를 받거나 UUID를 생성해 MDC·응답 헤더에 넣는다(R-12).
 * ErrorResponse.requestId는 이 값과 같다 — 로그와 대조하는 열쇠.
 *
 * <p>가장 바깥 필터(-110)라서 <b>요청 하나의 MDC를 통째로 책임진다.</b> 여기서 지우면 안쪽
 * 어디에서 예외가 나든 {@code finally}가 반드시 돌아 정리된다. 시큐리티 체인 안에서 값을 넣는
 * {@link UserIdMdcFilter}가 스스로 지우지 못하는 이유와, 두 필터가 함께 {@code REQUEST}
 * 디스패치만 다룬다는 한계는 그쪽 docblock에 있다.
 */
public class RequestIdFilter extends OncePerRequestFilter {

    public static final String HEADER = "X-Request-Id";
    public static final String MDC_KEY = "requestId";

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String requestId = request.getHeader(HEADER);
        if (requestId == null || requestId.isBlank()) {
            requestId = UUID.randomUUID().toString();
        }
        MDC.put(MDC_KEY, requestId);
        response.setHeader(HEADER, requestId);
        try {
            chain.doFilter(request, response);
        } finally {
            MDC.remove(MDC_KEY);
            // 시큐리티 안쪽에서 실린 값도 여기서 걷는다(S15P21E103-289). 톰캣이 스레드를
            // 재사용하므로 남겨 두면 다음 요청의 로그가 앞사람의 id를 달고 나간다.
            MDC.remove(UserIdMdcFilter.MDC_KEY);
        }
    }

    public static String currentRequestId() {
        String id = MDC.get(MDC_KEY);
        return id != null ? id : "-";
    }
}
