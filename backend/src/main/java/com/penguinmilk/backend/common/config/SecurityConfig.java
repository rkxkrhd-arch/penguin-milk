package com.penguinmilk.backend.common.config;

import com.penguinmilk.backend.auth.GoogleOAuth2UserService;
import com.penguinmilk.backend.auth.PenguinPrincipal;
import com.penguinmilk.backend.common.error.CustomError;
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
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.access.AccessDeniedHandler;
import org.springframework.security.web.AuthenticationEntryPoint;
import org.springframework.security.web.authentication.www.BasicAuthenticationFilter;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfException;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.security.web.csrf.XorCsrfTokenRequestAttributeHandler;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.servlet.HandlerExceptionResolver;

/**
 * 보안 골격(T018, R-01·R-02·R-13).
 * - OAuth2 Login은 라이브러리 표준 경로(/oauth2/authorization/google) — 직접 구현 금지(헌법 VII).
 * - 세션은 spring-session-data-redis(쿠키 SESSION), CSRF는 쿠키 토큰 + X-XSRF-TOKEN 헤더.
 * - permitAll = openapi.yaml에서 security: []인 경로. 나머지는 ROLE_USER(닉네임 확정).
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
            "/health",
            "/prometheus",
            "/v3/api-docs/**",
    };

    @Bean
    public SecurityFilterChain filterChain(HttpSecurity http, GoogleOAuth2UserService oidcUserService)
            throws Exception {
        var csrfTokenHandler = new XorCsrfTokenRequestAttributeHandler();

        http
                .csrf(csrf -> csrf
                        .csrfTokenRepository(CookieCsrfTokenRepository.withHttpOnlyFalse())
                        .csrfTokenRequestHandler(csrfTokenHandler)
                        .ignoringRequestMatchers("/health", "/v3/api-docs/**", "/login/oauth2/**",
                                "/oauth2/**"))
                .addFilterAfter(new CsrfCookieFilter(), BasicAuthenticationFilter.class)
                .authorizeHttpRequests(auth -> auth
                        .requestMatchers(HttpMethod.GET, PERMIT_ALL_GET).permitAll()
                        .requestMatchers("/oauth2/**", "/login/oauth2/**", "/error").permitAll()
                        .anyRequest().hasAuthority(GoogleOAuth2UserService.ROLE_USER))
                .oauth2Login(oauth2 -> oauth2
                        .userInfoEndpoint(userInfo -> userInfo.oidcUserService(oidcUserService)))
                .logout(AbstractHttpConfigurer::disable)   // 로그아웃은 US5에서 계약 경로(/api/auth/logout)로 만든다
                .exceptionHandling(handling -> handling
                        .authenticationEntryPoint(unauthenticatedEntryPoint())
                        .accessDeniedHandler(accessDeniedHandler()));
        return http.build();
    }

    private AuthenticationEntryPoint unauthenticatedEntryPoint() {
        return (request, response, ex) ->
                resolver.resolveException(request, response, null, new CustomError(ErrorCode.UNAUTHENTICATED));
    }

    private AccessDeniedHandler accessDeniedHandler() {
        return (request, response, ex) -> {
            CustomError error = ex instanceof CsrfException
                    ? new CustomError(ErrorCode.VALIDATION, "보안 토큰이 유효하지 않습니다 · 새로고침 후 다시 시도")
                    : new CustomError(ErrorCode.NICKNAME_REQUIRED);
            resolver.resolveException(request, response, null, error);
        };
    }

    private boolean isPendingPrincipal() {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        return authentication != null
                && authentication.getPrincipal() instanceof PenguinPrincipal principal
                && !principal.nicknameConfirmed();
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
