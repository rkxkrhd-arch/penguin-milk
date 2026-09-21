package com.penguinmilk.backend.common.observability;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.AppenderBase;
import com.penguinmilk.backend.auth.PenguinPrincipal;
import com.penguinmilk.backend.common.web.RequestIdFilter;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import com.penguinmilk.backend.support.RedisSessions;
import com.penguinmilk.backend.user.User;
import com.penguinmilk.backend.user.UserRepository;
import jakarta.servlet.Filter;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.ApplicationContext;
import org.springframework.core.Ordered;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.web.FilterChainProxy;
import org.springframework.security.web.access.intercept.AuthorizationFilter;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.web.context.SecurityContextHolderFilter;
import org.springframework.security.web.csrf.CsrfFilter;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

/**
 * S15P21E103-289 — 요청 로그 한 줄에 <b>누가</b> 들어왔는지가 남는다.
 *
 * <p>이 확인이 단위 테스트로는 성립하지 않는다. 값을 싣는 {@link UserIdMdcFilter}는 시큐리티 체인
 * 안에 있고 로그를 남기는 {@link RequestLogFilter}는 바깥에 있어서, <b>맞물리는 순서 자체가
 * 검증 대상</b>이기 때문이다. 필터 하나를 따로 부르면 둘 사이의 시간차가 사라져 늘 통과한다.
 *
 * <p>MockMvc를 손으로 조립하는 이유는 <b>운영과 같은 순서로 필터를 끼우기 위해서다.</b>
 * {@code @AutoConfigureMockMvc}로는 바깥 두 필터가 등록 순서 그대로 들어온다는 보장을
 * 이 테스트 안에서 드러낼 수 없다. 다만 손으로 끼우면 <b>운영의 등록 순서가 바뀌어도 이 테스트는
 * 모른다</b> — 그 구멍은 {@link #productionFilterOrderLetsTheLogLineSeeUserId()}가 따로 막는다.
 *
 * <p>로그인은 세션에 SecurityContext를 직접 심어 대신한다. 구글 로그인 자체는 외부 공급자 몫이라
 * 자동 테스트 밖이다(헌법 VII).
 */
@SpringBootTest
@TestPropertySource(properties = "penguin.test.harness=raw-mockmvc")
class RequestLogUserIdIT extends PostgresRedisContainers {

    /** 로그에 절대 나오면 안 되는 값. principal이 들고는 있지만 실리지 않아야 한다(헌법 VII). */
    private static final String LEAK_NICKNAME = "로그유출확인닉네임";

    @Autowired
    private WebApplicationContext context;

    @Autowired
    private ApplicationContext beans;

    @Autowired
    private FilterChainProxy springSecurityFilterChain;

    @Autowired
    private UserRepository userRepository;

    private MockMvc mvc;
    private Logger requestLogger;
    private MdcCapturingAppender captured;

    @BeforeEach
    void assembleChainAndCaptureLogs() {
        // 운영과 같은 순서다: RequestId(-110) → RequestLog(-109) → Security(-100).
        mvc = MockMvcBuilders.webAppContextSetup(context)
                .addFilters(new RequestIdFilter(), new RequestLogFilter(), springSecurityFilterChain)
                .build();

        requestLogger = (Logger) LoggerFactory.getLogger("request");
        captured = new MdcCapturingAppender();
        captured.setContext(requestLogger.getLoggerContext());
        captured.start();
        requestLogger.addAppender(captured);
    }

    @AfterEach
    void releaseLogs() {
        requestLogger.detachAppender(captured);
        captured.stop();
    }

    @Test
    void loggedInRequestCarriesTheInternalUserId() throws Exception {
        User user = penguin2();

        mvc.perform(get("/api/wallet").session(sessionOf(user)))
                .andExpect(status().isOk());

        assertThat(captured.mdcAt(0))
                .as("요청 로그 줄의 MDC")
                .containsEntry("userId", String.valueOf(user.getId()))
                .containsKey("requestId");
    }

    @Test
    void anonymousRequestHasNoUserIdKeyAtAll() throws Exception {
        mvc.perform(get("/api/ranking"))
                .andExpect(status().isOk());

        assertThat(captured.mdcAt(0))
                .as("로그인하지 않았으면 빈 값이 아니라 키가 없어야 한다")
                .doesNotContainKey("userId")
                .containsKey("requestId");
    }

    /**
     * 이 테스트가 없으면 정리를 빠뜨려도 앞의 두 테스트는 통과한다. 톰캣은 스레드를 재사용하므로
     * MDC에 남은 값은 <b>다음 사람의 로그에 앞사람의 id로</b> 실린다 — 빠진 것보다 나쁘다.
     * MockMvc는 호출한 스레드에서 그대로 돌기 때문에 여기서 실제로 재현된다.
     */
    @Test
    void userIdDoesNotLeakIntoTheNextRequestOnTheSameThread() throws Exception {
        User user = penguin2();

        mvc.perform(get("/api/wallet").session(sessionOf(user)))
                .andExpect(status().isOk());
        mvc.perform(get("/api/ranking"))
                .andExpect(status().isOk());

        assertThat(captured.mdcAt(0)).containsEntry("userId", String.valueOf(user.getId()));
        assertThat(captured.mdcAt(1))
                .as("두 번째는 비로그인 요청이다")
                .doesNotContainKey("userId");
    }

    @Test
    void theLogLineCarriesNoNickname() throws Exception {
        User user = penguin2();

        mvc.perform(get("/api/wallet").session(sessionOf(user)))
                .andExpect(status().isOk());

        // 먼저 검사할 로그가 실제로 있는지 확인한다. 이 단언이 없으면 로그를 한 줄도 남기지 않게
        // 만들어도 아래의 doesNotContain이 빈 문자열을 보고 통과한다.
        assertThat(captured.mdcAt(0)).containsEntry("userId", String.valueOf(user.getId()));
        assertThat(captured.everythingWritten()).doesNotContain(LEAK_NICKNAME);
    }

    /**
     * 로그인 세션이 CSRF 토큰 없이 상태 변경을 시도하면 {@code CsrfFilter}가 거기서 체인을
     * 끊는다. <b>바로 그 요청이 누구 것인지 알고 싶은 자리다.</b> 필터가 CsrfFilter보다 뒤에
     * 있으면 이 로그에서 userId가 빠진다.
     */
    @Test
    void requestRejectedByCsrfStillCarriesTheUserId() throws Exception {
        User user = penguin2();

        mvc.perform(post("/api/auth/logout").session(sessionOf(user)))
                .andExpect(status().is4xxClientError());

        assertThat(captured.mdcAt(0))
                .as("CSRF에서 끊긴 요청의 로그")
                .containsEntry("userId", String.valueOf(user.getId()));
    }

    /**
     * 위 테스트들은 필터를 손으로 끼우므로 <b>운영의 등록 순서를 바꿔도 모른다.</b> 그런데 이
     * 기능은 순서가 전부다: 바깥 두 필터가 시큐리티보다 안쪽으로 가면 401로 끝나는 요청의 로그가
     * 통째로 사라지고, {@code RequestIdFilter}가 {@code RequestLogFilter}보다 안쪽이면 로그를
     * 쓰기 전에 MDC가 비워진다. 그래서 실제 등록값을 여기서 따로 본다.
     */
    @Test
    void productionFilterOrderLetsTheLogLineSeeUserId() {
        int requestIdOrder = registrationOrder("requestIdFilter");
        int requestLogOrder = registrationOrder("requestLogFilter");
        int securityOrder = registrationOrder("securityFilterChainRegistration");

        assertThat(requestIdOrder)
                .as("MDC를 걷는 필터가 로그를 쓰는 필터보다 바깥이어야 한다")
                .isLessThan(requestLogOrder);
        assertThat(requestLogOrder)
                .as("두 필터 모두 시큐리티보다 바깥이어야 401·403 요청도 로그에 남는다")
                .isLessThan(securityOrder);

        List<Filter> securityFilters = springSecurityFilterChain.getFilterChains().get(0).getFilters();
        int contextHolder = indexOfType(securityFilters, SecurityContextHolderFilter.class);
        int userIdMdc = indexOfType(securityFilters, UserIdMdcFilter.class);
        int csrf = indexOfType(securityFilters, CsrfFilter.class);
        int authorization = indexOfType(securityFilters, AuthorizationFilter.class);

        assertThat(userIdMdc)
                .as("SecurityContext가 선 뒤여야 읽을 값이 있다")
                .isGreaterThan(contextHolder);
        assertThat(userIdMdc)
                .as("체인을 끊는 필터들보다 앞이어야 거절된 요청에도 남는다")
                .isLessThan(csrf)
                .isLessThan(authorization);
    }

    /** 등록 빈의 타입이 서로 달라서({@code FilterRegistrationBean}·위임 프록시) {@code Ordered}로 받는다. */
    private int registrationOrder(String beanName) {
        return beans.getBean(beanName, Ordered.class).getOrder();
    }

    private static int indexOfType(List<Filter> filters, Class<?> type) {
        for (int i = 0; i < filters.size(); i++) {
            if (type.isInstance(filters.get(i))) {
                return i;
            }
        }
        throw new AssertionError(type.getSimpleName() + "이 시큐리티 체인에 없다");
    }

    private User penguin2() {
        return userRepository.findByGoogleSub("mock-sub-2").orElseThrow();
    }

    /** 브라우저가 SESSION 쿠키로 들고 오는 것과 같은 상태를 세션에 직접 심는다. */
    private MockHttpSession sessionOf(User user) {
        PenguinPrincipal principal =
                RedisSessions.principal("mock-sub-2", user.getId(), LEAK_NICKNAME);
        SecurityContext securityContext = SecurityContextHolder.createEmptyContext();
        securityContext.setAuthentication(
                new OAuth2AuthenticationToken(principal, principal.getAuthorities(), "google"));

        MockHttpSession session = new MockHttpSession();
        session.setAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY, securityContext);
        return session;
    }

    /**
     * MDC를 <b>이벤트가 들어오는 순간</b>에 복사한다.
     *
     * <p>Logback의 {@code LoggingEvent}는 MDC 스냅샷을 처음 읽힐 때 채운다. 그 시점이 언제인지는
     * 이 테스트가 정하지 못한다 — 같은 이벤트를 먼저 처리한 다른 appender가 확정시킬 수도 있고,
     * 아무도 읽지 않았다면 단언하는 순간(= MDC가 이미 비워진 뒤)에 처음 채워질 수도 있다.
     * {@code append}는 {@code log.info} 안에서 동기로 불리므로, 여기서 복사해 두면 그 순서에
     * 기대지 않고 이벤트 발생 당시의 MDC를 확보한다.
     */
    private static final class MdcCapturingAppender extends AppenderBase<ILoggingEvent> {

        private final List<Map<String, String>> mdcSnapshots = new ArrayList<>();
        private final List<String> written = new ArrayList<>();

        @Override
        protected void append(ILoggingEvent event) {
            Map<String, String> mdc = event.getMDCPropertyMap();
            mdcSnapshots.add(mdc == null ? Map.of() : Map.copyOf(mdc));
            written.add(event.getFormattedMessage() + " " + argumentsOf(event) + " " + mdc);
        }

        Map<String, String> mdcAt(int index) {
            assertThat(mdcSnapshots)
                    .as("요청 로그가 %d줄 이상 남아야 한다", index + 1)
                    .hasSizeGreaterThan(index);
            return mdcSnapshots.get(index);
        }

        /** 메시지·구조화 인자·MDC를 모두 이은 문자열 — PII가 어느 자리로 새도 걸린다. */
        String everythingWritten() {
            return String.join("\n", written);
        }

        private static String argumentsOf(ILoggingEvent event) {
            Object[] arguments = event.getArgumentArray();
            if (arguments == null) {
                return "";
            }
            return java.util.Arrays.stream(arguments)
                    .map(String::valueOf)
                    .collect(Collectors.joining(" "));
        }
    }
}
