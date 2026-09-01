package com.penguinmilk.backend.auth;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * 로그인을 시작한 자리를 기억한다(T065, FR-007).
 *
 * <p>화면은 {@code /oauth2/authorization/google?returnTo=/stocks/3}으로 보낸다. 그런데 구글을 다녀오면
 * 브라우저가 도착하는 곳은 {@code /login/oauth2/code/google}이고 그 URL에는 returnTo가 없다 —
 * 중간에 외부 사이트를 거치기 때문이다. 그래서 <b>떠나기 전에</b> 세션에 적어 두고,
 * 돌아왔을 때 {@link OAuth2SuccessHandler}가 그걸 읽어 원래 자리로 돌려보낸다.
 *
 * <p>적어 둘 때 이미 검증한다({@link OAuth2SuccessHandler#safeReturnTo}) — 같은 오리진 상대 경로가
 * 아니면 기본 착지점으로 바꿔 저장한다. 세션에 남는 값이 항상 안전하도록 입구에서 거른다.
 *
 * <p>닉네임 미확정자는 확정 화면을 한 번 거치는데, 그 경로는 성공 핸들러가 쿼리로 실어 보내므로
 * 화면이 확정 후 그 자리로 돌아갈 수 있다(FR-003).
 *
 * <p><b>한계 — 세션당 한 자리만 기억한다.</b> 같은 브라우저의 두 탭에서 서로 다른 목적지로 로그인을
 * 시작하면 나중 것이 앞의 것을 덮는다. 먼저 끝난 인증도 나중 탭의 자리로 간다.
 * 정확히 하려면 목적지를 OAuth {@code state}에 묶어야 하는데, 이 서비스에서 두 탭 동시 로그인은
 * 실제로 일어나기 어렵고 최악의 결과가 "다른 내 화면으로 간다"라 그 복잡도를 지지 않는다.
 */
@Component
public class ReturnToCaptureFilter extends OncePerRequestFilter {

    static final String AUTHORIZATION_PATH_PREFIX = "/oauth2/authorization/";
    static final String RETURN_TO_PARAM = "returnTo";

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,
            FilterChain chain) throws ServletException, IOException {
        // 파라미터가 없어도 반드시 덮어쓴다. 앞선 로그인 시도를 중간에 그만두면 그 값이 세션에 남는데,
        // 나중에 파라미터 없이 로그인하면 그 옛 목적지로 끌려간다 — 사용자가 누른 적 없는 화면이다.
        request.getSession(true).setAttribute(OAuth2SuccessHandler.RETURN_TO_SESSION_KEY,
                OAuth2SuccessHandler.safeReturnTo(request.getParameter(RETURN_TO_PARAM)));
        chain.doFilter(request, response);
    }

    /**
     * 로그인 시작 경로에서만 본다 — 다른 요청의 returnTo 파라미터는 이 흐름과 무관하다.
     * {@code getServletPath()}가 아니라 URI를 쓰는 이유: 서블릿 매핑에 따라 비어 있을 수 있다.
     */
    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = request.getRequestURI().substring(request.getContextPath().length());
        return !path.startsWith(AUTHORIZATION_PATH_PREFIX);
    }
}
