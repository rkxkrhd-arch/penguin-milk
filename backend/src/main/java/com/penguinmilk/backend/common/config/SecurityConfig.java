package com.penguinmilk.backend.common.config;

import com.penguinmilk.backend.auth.GoogleOAuth2UserService;
import com.penguinmilk.backend.auth.PenguinPrincipal;
import com.penguinmilk.backend.auth.OAuth2SuccessHandler;
import com.penguinmilk.backend.auth.ReturnToCaptureFilter;
import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.observability.UserIdMdcFilter;
import com.penguinmilk.backend.common.error.ErrorCode;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.access.AccessDeniedHandler;
import org.springframework.security.web.context.SecurityContextHolderFilter;
import org.springframework.security.web.AuthenticationEntryPoint;
import org.springframework.security.oauth2.client.web.OAuth2AuthorizationRequestRedirectFilter;
import org.springframework.security.web.authentication.logout.SecurityContextLogoutHandler;
import org.springframework.security.web.authentication.www.BasicAuthenticationFilter;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfException;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.security.web.csrf.CsrfTokenRequestHandler;
import org.springframework.security.web.csrf.CsrfTokenRequestAttributeHandler;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.servlet.HandlerExceptionResolver;

/**
 * 보안 골격(T018, R-01·R-02·R-13) + 닉네임 확정 전 경계(T043, FR-003).
 * - OAuth2 Login은 라이브러리 표준 경로(/oauth2/authorization/google) — 직접 구현 금지(헌법 VII).
 * - 세션은 spring-session-data-redis(쿠키 SESSION), CSRF는 쿠키 토큰 + X-XSRF-TOKEN 헤더.
 * - permitAll = openapi.yaml에서 security: []인 경로. 나머지는 ROLE_USER(닉네임 확정).
 *   랭킹 조회는 그중 하나다 — 남의 순위를 보는 것에 로그인을 요구하지 않는다(AU-06).
 * - 닉네임 미확정(ROLE_PENDING)이 열 수 있는 문은 확정 경로와 /api/auth/** 뿐 —
 *   그 밖은 AccessDeniedHandler가 403 NICKNAME_REQUIRED로 막는다("확정 전 진입 불가").
 * - 401/403은 CustomError로 만들어 HandlerExceptionResolver로 위임 — 에러 출구는 하나(R-06).
 */
@Configuration
@EnableWebSecurity
public class SecurityConfig {

    private final HandlerExceptionResolver resolver;

    public SecurityConfig(@Qualifier("handlerExceptionResolver") HandlerExceptionResolver resolver) {
        this.resolver = resolver;
    }

    private static final String[] PERMIT_ALL_GET = {
            "/api/auth/me",
            "/api/fx/usdkrw",
            "/api/quotes/**",
            "/api/users/nickname-available",
            "/api/companies/**",
            "/api/news/**",
            "/api/topics/**",
            "/api/search",
            "/api/keywords/**",
            // 순위표는 누구나 본다(AU-06). ⚠️ `/api/ranking/**`로 넓히지 않는다 — 그 아래
            // 검색·자동완성은 라이벌로 등록할 상대를 찾는 경로라 로그인이 필요하다(FR-024).
            "/api/ranking",
            // 시나리오 카드는 누구나 본다(2026-09-21 오너 요청). 고르기 전의 사람에게 무엇을 고르는
            // 화면인지 보여 주지 않으면 로그인할 이유도 알 수 없다 — 순위표와 같은 판단이다.
            // ⚠️ **`/api/replay/**`로 넓히지 않는다.** 그 아래는 전부 남의 세션과 채점표이고,
            // 세션을 만드는 것부터가 로그인 영역이다(FR-027). 이 한 경로만 연다.
            "/api/replay/presets",
            "/health",
            "/prometheus",
            "/v3/api-docs/**",
    };

    /** 닉네임 미확정도 통과하는 경로 — 확정 자체와 인증 상태·로그아웃(US5). */
    private static final String[] PENDING_ALLOWED = {
            PenguinPrincipal.ROLE_PENDING,
            PenguinPrincipal.ROLE_USER,
    };

    @Bean
    public SecurityFilterChain filterChain(HttpSecurity http, GoogleOAuth2UserService oidcUserService,
            OAuth2SuccessHandler oauth2SuccessHandler, ReturnToCaptureFilter returnToCaptureFilter)
            throws Exception {
        // R-13 — 쿠키로 나간 토큰을 헤더로 되돌려받아 있는 그대로 비교한다.
        // Spring Security 6의 기본값(Xor 핸들러)은 들어온 값을 XOR 복호하는데,
        // CookieCsrfTokenRepository가 쿠키에 싣는 건 가려지지 않은 원본이다. SPA가 그 쿠키를 읽어
        // 헤더로 돌려주면 서버가 다시 복호해 절대 일치하지 않는다 — 상태 변경 요청이 전부 400이 된다
        // (frontend/src/api/client.ts). 마스킹을 포기하는 대신, 이 토큰은 응답 본문에 실리지 않고
        // Set-Cookie로만 나가므로 압축된 본문에서 비밀을 캐내는 BREACH의 사정권 밖이다.
        CsrfTokenRequestHandler csrfTokenHandler = new CsrfTokenRequestAttributeHandler();

        http
                .csrf(csrf -> csrf
                        .csrfTokenRepository(CookieCsrfTokenRepository.withHttpOnlyFalse())
                        .csrfTokenRequestHandler(csrfTokenHandler)
                        .ignoringRequestMatchers("/health", "/v3/api-docs/**", "/login/oauth2/**",
                                "/oauth2/**"))
                .addFilterAfter(new CsrfCookieFilter(), BasicAuthenticationFilter.class)
                // 구글로 떠나기 전에 returnTo를 세션에 적어 둔다(T065) — 인가 요청 리다이렉트보다 앞서야 한다
                .addFilterBefore(returnToCaptureFilter, OAuth2AuthorizationRequestRedirectFilter.class)
                // 요청 로그에 내부 userId를 싣는다(S15P21E103-289). 자리가 세션에서 컨텍스트를
                // 복원하는 필터 <b>바로 뒤</b>인 것이 요점이다. 체인을 중간에 끊는 필터가 뒤쪽에
                // 여럿 있는데(CsrfFilter는 토큰이 틀리면 거기서 끝내고, AuthorizationFilter는
                // 권한이 모자라면 막는다), 그 자리들이야말로 누가 그랬는지 알고 싶은 자리다.
                // 필터를 뒤에 두면 그 요청들의 로그에서 userId가 통째로 빠진다.
                //
                // ⚠️ **구글 로그인 콜백(/login/oauth2/code/google)의 로그는 이번 로그인을 가리키지
                // 않는다.** 이 자리는 OAuth2LoginAuthenticationFilter보다 앞이라 콜백 요청에서도
                // 실행되기는 하는데, 그때 읽는 것은 이번 인증이 끝나기 전의 컨텍스트다. 비로그인
                // 상태에서 로그인하면 그 요청의 로그에는 userId가 없고, 이미 로그인한 세션이 다시
                // 로그인하면 이전 userId가 남는다. 새로 로그인한 사람이 누구인지는 다음 요청부터
                // 남는다 — 그 한 줄이 필요해지면 OAuth2SuccessHandler에서 따로 남겨야 한다.
                .addFilterAfter(new UserIdMdcFilter(), SecurityContextHolderFilter.class)
                .authorizeHttpRequests(auth -> auth
                        .requestMatchers(HttpMethod.GET, PERMIT_ALL_GET).permitAll()
                        .requestMatchers("/oauth2/**", "/login/oauth2/**", "/error").permitAll()
                        // 닉네임 확정은 미확정 세션이 부르는 유일한 상태 변경 경로다(T042·FR-003)
                        .requestMatchers(HttpMethod.POST, "/api/users/me/nickname").hasAnyAuthority(PENDING_ALLOWED)
                        .requestMatchers("/api/auth/**").hasAnyAuthority(PENDING_ALLOWED)
                        .anyRequest().hasAuthority(PenguinPrincipal.ROLE_USER))
                .oauth2Login(oauth2 -> oauth2
                        .userInfoEndpoint(userInfo -> userInfo.oidcUserService(oidcUserService))
                        .successHandler(oauth2SuccessHandler))
                .logout(AbstractHttpConfigurer::disable)   // 로그아웃은 US5에서 계약 경로(/api/auth/logout)로 만든다
                .exceptionHandling(handling -> handling
                        .authenticationEntryPoint(unauthenticatedEntryPoint())
                        .accessDeniedHandler(accessDeniedHandler()));
        return http.build();
    }

    /**
     * 세션을 끝내는 방법은 하나다 — 로그아웃(FR-008)도 탈퇴(FR-009)도 이 핸들러를 거친다.
     * 세션 무효화와 SecurityContext 정리를 손으로 짜지 않고 라이브러리에 맡긴다(헌법 VII).
     * 기본 로그아웃 <i>필터</i>만 끈 것은 계약에 없는 경로(/logout)를 열지 않기 위해서고,
     * 그 필터가 쓰던 핸들러는 그대로 쓴다.
     */
    @Bean
    public SecurityContextLogoutHandler securityContextLogoutHandler() {
        return new SecurityContextLogoutHandler();
    }

    private AuthenticationEntryPoint unauthenticatedEntryPoint() {
        return (request, response, ex) ->
                resolver.resolveException(request, response, null, new CustomError(ErrorCode.UNAUTHENTICATED));
    }

    /**
     * 여기 오는 건 인증은 됐으나 권한이 모자란 요청 — 1차에서 그건 곧 닉네임 미확정이다.
     * CSRF 실패만 갈라낸다(토큰 문제지 닉네임 문제가 아니다).
     */
    private AccessDeniedHandler accessDeniedHandler() {
        return (request, response, ex) -> {
            CustomError error = ex instanceof CsrfException
                    ? new CustomError(ErrorCode.VALIDATION, "보안 토큰이 유효하지 않습니다 · 새로고침 후 다시 시도")
                    : new CustomError(ErrorCode.NICKNAME_REQUIRED);
            resolver.resolveException(request, response, null, error);
        };
    }

    /** SPA용 — 지연 로딩된 CSRF 토큰을 매 요청 강제로 읽어 XSRF-TOKEN 쿠키가 내려가게 한다(R-13). */
    static class CsrfCookieFilter extends OncePerRequestFilter {

        @Override
        protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
                throws ServletException, IOException {
            CsrfToken token = (CsrfToken) request.getAttribute(CsrfToken.class.getName());
            if (token != null) {
                token.getToken();
            }
            chain.doFilter(request, response);
        }
    }
}
