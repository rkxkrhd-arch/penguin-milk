package com.penguinmilk.backend.auth;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import java.io.IOException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import org.springframework.security.core.Authentication;
import org.springframework.security.web.authentication.SimpleUrlAuthenticationSuccessHandler;
import org.springframework.stereotype.Component;

/**
 * 로그인 성공 후 착지점(T047, FR-003).
 * 닉네임이 아직 없으면 닉네임 화면으로 보내고 원래 가려던 곳을 들려 보낸다 —
 * 확정을 마치면 화면이 그 자리로 되돌린다. 이미 계정이 있으면 곧장 원래 자리로.
 *
 * <p>{@code returnTo}는 같은 오리진의 상대 경로만 허용한다. 열린 리다이렉트로 로그인 직후의
 * 사용자를 외부 사이트로 넘기지 않는다 — 방금 인증을 마친 상태라 가장 속기 쉬운 순간이다.
 *
 * <p>값의 출처는 세션 하나다. {@link ReturnToCaptureFilter}가 로그인을 시작할 때 적어 둔다 —
 * 구글을 다녀오면 이 콜백 URL에는 returnTo가 없기 때문이다. 콜백 쿼리를 읽지 않는 이유이기도 하다:
 * 읽으면 조작된 콜백 링크가 착지점을 정하게 된다(T065).
 */
@Component
public class OAuth2SuccessHandler extends SimpleUrlAuthenticationSuccessHandler {

    /** {@link ReturnToCaptureFilter}가 로그인 시작 시 담아 두는 자리. */
    public static final String RETURN_TO_SESSION_KEY = "PENGUIN_RETURN_TO";

    static final String DEFAULT_TARGET = "/";
    static final String NICKNAME_PATH = "/onboarding/nickname";

    /** 정상적인 앱 내부 경로는 이보다 훨씬 짧다. 넘는 값은 사고이거나 장난이다. */
    static final int MAX_RETURN_TO_LENGTH = 512;

    @Override
    public void onAuthenticationSuccess(HttpServletRequest request, HttpServletResponse response,
            Authentication authentication) throws IOException {
        String returnTo = safeReturnTo(resolveReturnTo(request));
        boolean nicknameConfirmed = authentication.getPrincipal() instanceof PenguinPrincipal principal
                && principal.nicknameConfirmed();

        String target = nicknameConfirmed
                ? returnTo
                : NICKNAME_PATH + "?returnTo=" + URLEncoder.encode(returnTo, StandardCharsets.UTF_8);
        getRedirectStrategy().sendRedirect(request, response, target);
    }

    private static String resolveReturnTo(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session != null) {
            Object saved = session.getAttribute(RETURN_TO_SESSION_KEY);
            session.removeAttribute(RETURN_TO_SESSION_KEY);
            if (saved instanceof String value && !value.isBlank()) {
                return value;
            }
        }
        return null;
    }

    /**
     * 같은 오리진 상대 경로만 통과 — {@code //evil.com}·{@code https://evil.com}·역슬래시 우회를 막는다.
     * 그 외에는 조용히 기본 착지점으로 보낸다(공격자가 판정 결과를 읽지 못하게).
     *
     * <p><b>닉네임 화면 자신은 목적지가 될 수 없다.</b> 이 핸들러가 만드는 URL이
     * {@code /onboarding/nickname?returnTo=…}인데 그 URL을 다시 returnTo로 받아들이면 자기를 감싼다 —
     * 한 번 감쌀 때마다 퍼센트 인코딩이 겹쳐 길이가 두 배가 되고, 닉네임을 다 정하고 나면
     * 닉네임 화면으로 되돌아간다. 목적지로서 아무 의미가 없으므로 입구에서 잘라낸다.
     *
     * <p>길이 상한도 둔다. 위 같은 중첩이 이미 일어난 URL이 세션에 저장되면 그 세션이 계속
     * 무거워지고, 되돌려 보낼 때 nginx 헤더 한도에 걸려 414가 난다.
     */
    static String safeReturnTo(String candidate) {
        if (candidate == null || candidate.isBlank() || candidate.length() > MAX_RETURN_TO_LENGTH) {
            return DEFAULT_TARGET;
        }
        String value = candidate.trim();
        boolean relativeToRoot = value.startsWith("/")
                && !value.startsWith("//")
                && !value.contains("\\")
                && !value.contains("://");
        return relativeToRoot && !isNicknameScreen(value) ? value : DEFAULT_TARGET;
    }

    /** 쿼리·프래그먼트를 떼고 경로만 본다 — {@code /onboarding/nickname?returnTo=…}도 닉네임 화면이다. */
    private static boolean isNicknameScreen(String value) {
        int queryStart = value.indexOf('?');
        int fragmentStart = value.indexOf('#');
        int end = value.length();
        if (queryStart >= 0) {
            end = queryStart;
        }
        if (fragmentStart >= 0 && fragmentStart < end) {
            end = fragmentStart;
        }
        return NICKNAME_PATH.equals(value.substring(0, end));
    }
}
