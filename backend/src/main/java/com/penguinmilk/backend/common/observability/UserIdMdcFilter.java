package com.penguinmilk.backend.common.observability;

import com.penguinmilk.backend.auth.PenguinPrincipal;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.slf4j.MDC;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * 인증을 마친 요청의 <b>내부 userId</b>를 MDC에 싣는다(S15P21E103-289).
 *
 * <p>{@code logback-spring.xml}은 처음부터 {@code userId}를 싣겠다고 선언해 두었는데 그 값을
 * 넣는 자리가 없었다. Logback은 비어 있는 MDC 키를 조용히 건너뛰므로 오류 없이 빠진 채로 남았고,
 * 그래서 로그로 "누가 들어왔는가"를 물어볼 수 없었다. 이 필터가 그 자리를 채운다.
 *
 * <p><b>닉네임과 이메일은 넣지 않는다</b>(헌법 VII). {@link PenguinPrincipal}이 닉네임도 들고
 * 있지만 로그에 남는 것은 내부 id뿐이다.
 *
 * <p><b>비로그인 요청에는 키를 넣지 않는다.</b> 값이 없을 때 키도 없는 것이 JSON 로그의 관례이고,
 * 대부분의 요청이 비로그인이라 {@code "userId":""}를 매 줄에 실을 이유가 없다. LogQL에서
 * 골라내는 데에는 어느 쪽이든 지장이 없다 — {@code userId != ""}는 키가 없는 줄도 걸러 낸다.
 *
 * <h2>왜 여기서 지우지 않는가</h2>
 *
 * 요청 한 줄을 남기는 {@link RequestLogFilter}는 시큐리티 체인 <b>바깥</b>에 있고(-109),
 * 로그를 기록하는 시점은 안쪽 체인이 모두 끝난 {@code finally}다. 반면 시큐리티의
 * {@code SecurityContextHolderFilter}는 자기 {@code finally}에서 SecurityContext를 비우므로,
 * 이 필터가 같은 자리에서 MDC까지 지우면 <b>바깥에서 로그를 남길 때 값이 이미 사라지고 없다.</b>
 * 그래서 넣기만 하고, 정리는 요청 하나의 MDC를 통째로 책임지는 가장 바깥 필터
 * ({@code RequestIdFilter}, -110)가 맡는다. 톰캣이 스레드를 재사용하므로 이 정리가 없으면
 * 로그가 <b>틀린 사용자</b>를 가리키게 되어 없느니만 못하다.
 *
 * <h2>보장하는 범위</h2>
 *
 * {@code OncePerRequestFilter}는 기본적으로 {@code ASYNC}·{@code ERROR} 디스패치를 건너뛴다.
 * 그래서 이 필터가 싣는 것도, {@code RequestIdFilter}가 걷는 것도 <b>최초 {@code REQUEST}
 * 디스패치 안에서만</b> 일어난다. 둘이 같은 범위라 값이 다음 요청으로 새지는 않지만,
 * 비동기로 넘어간 뒤에 남는 로그 줄에는 userId가 붙지 않는다. 거기까지 실으려면 MDC의 수명을
 * 따로 관리해야 하고, 그것은 이 변경의 범위 밖이다.
 */
public class UserIdMdcFilter extends OncePerRequestFilter {

    public static final String MDC_KEY = "userId";

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String userId = currentUserId();
        if (userId != null) {
            MDC.put(MDC_KEY, userId);
        }
        chain.doFilter(request, response);
    }

    /** 닉네임 미확정(ROLE_PENDING)은 아직 users 행이 없어 userId가 null이다 — 그때는 싣지 않는다. */
    private String currentUserId() {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication == null || !(authentication.getPrincipal() instanceof PenguinPrincipal principal)) {
            return null;
        }
        Long userId = principal.userId();
        return userId == null ? null : String.valueOf(userId);
    }
}
