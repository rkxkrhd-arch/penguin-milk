package com.penguinmilk.backend.support;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

import jakarta.servlet.http.Cookie;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

/**
 * 프론트와 <b>같은 방식</b>으로 CSRF를 통과한다 — 아무 GET이나 한 번 보내 XSRF-TOKEN 쿠키를 받고,
 * 그 값을 X-XSRF-TOKEN 헤더로 되돌려준다(R-13, {@code frontend/src/api/client.ts}).
 *
 * <p>spring-security-test의 {@code csrf()} 헬퍼를 쓰지 않는 이유가 있다. 그 헬퍼는 서버에 설정된
 * CsrfTokenRequestHandler에 맞춰 토큰을 가공해 보내므로 <b>항상 통과한다</b> — 브라우저가 보내는
 * 값과 형태가 달라도 알아채지 못한다. 실제로 그 차이가 "모든 상태 변경 요청이 400"이라는 버그를
 * 가리고 있었다. 테스트는 브라우저가 하는 그대로를 해야 한다.
 */
public final class CsrfCookie {

    private CsrfCookie() {
    }

    /** CookieCsrfTokenRepository는 세션과 무관하게 쿠키로 토큰을 나르므로 어떤 GET으로 받아도 된다. */
    public static Cookie obtain(MockMvc mvc) throws Exception {
        Cookie cookie = mvc.perform(get("/api/auth/me"))
                .andReturn().getResponse().getCookie("XSRF-TOKEN");
        assertThat(cookie).as("CSRF 쿠키가 내려와야 프론트가 상태 변경 요청을 보낼 수 있다").isNotNull();
        return cookie;
    }

    /** 받은 쿠키를 쿠키와 헤더 양쪽에 실어 보낸다 — 서버는 둘이 같은지 본다. */
    public static RequestPostProcessor of(Cookie xsrf) {
        return request -> {
            request.setCookies(xsrf);
            request.addHeader("X-XSRF-TOKEN", xsrf.getValue());
            return request;
        };
    }
}
