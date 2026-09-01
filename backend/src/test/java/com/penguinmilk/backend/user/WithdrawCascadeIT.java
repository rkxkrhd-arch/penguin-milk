package com.penguinmilk.backend.user;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.penguinmilk.backend.common.config.Constants;
import com.penguinmilk.backend.ranking.RankingBoard;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import com.penguinmilk.backend.support.RedisSessions;
import com.penguinmilk.backend.wallet.Wallet;
import com.penguinmilk.backend.wallet.WalletRepository;
import jakarta.servlet.Filter;
import jakarta.servlet.http.Cookie;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import javax.sql.DataSource;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.SpyBean;
import org.springframework.core.io.FileSystemResource;
import org.springframework.data.redis.RedisConnectionFailureException;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.init.ScriptUtils;
import org.springframework.security.web.FilterChainProxy;
import org.springframework.session.Session;
import org.springframework.session.SessionRepository;
import org.springframework.session.web.http.CookieSerializer;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.web.context.WebApplicationContext;

/**
 * T069 — 탈퇴는 흔적을 남기지 않는다(FR-009, SC-006, clarify Q2). 돈 경로라 먼저 쓴다(헌법 IX).
 *
 * <p>확인하는 것은 네 가지다.
 * <ol>
 *   <li><b>DB 연쇄</b> — users 행과 함께 지갑·포지션·주문·랭킹 스냅샷이 사라진다(FK CASCADE).</li>
 *   <li><b>남의 화면</b> — 나를 라이벌로 등록해 둔 penguin2의 목록에서도 내가 빠진다.
 *       이게 남으면 남의 라이벌 목록에 없는 사람이 뜬다.</li>
 *   <li><b>Redis</b> — 순위표(ranking:live)에서 빠지고, 내 세션이 <b>다른 기기까지</b> 전부 끊긴다.</li>
 *   <li><b>재가입</b> — 같은 구글 계정으로 다시 가입하면 <b>새 사용자</b>다. 예전 id·성적을 물려받지
 *       않고 시드 ₩10,000,000을 새로 받는다(clarify Q2).</li>
 * </ol>
 *
 * <p>픽스처는 seed의 penguin3다 — 라이벌로 등록당한 관계(R__006)가 이미 그 사람 앞으로 있다.
 * 시드 데이터를 실제로 지우므로 <b>끝나면 seed 스크립트를 다시 돌려 원상복구</b>한다.
 * 컨테이너 DB를 다른 통합 테스트와 공유하기 때문이다(TRUNCATE … RESTART IDENTITY라 id도 그대로 돌아온다).
 */
@SpringBootTest
class WithdrawCascadeIT extends PostgresRedisContainers {

    private static final String GOOGLE_SUB = "mock-sub-3";
    private static final String NICKNAME = "penguin3";
    private static final String RIVAL_OWNER = "mock-sub-2";   // penguin3을 라이벌로 등록해 둔 사람
    private static final FileSystemResource SEED_USERS = new FileSystemResource("../seed/R__006_users.sql");

    @Autowired
    private WebApplicationContext context;

    @Autowired
    @Qualifier("springSessionRepositoryFilter")
    private Filter sessionRepositoryFilter;

    @Autowired
    private FilterChainProxy springSecurityFilterChain;

    @Autowired
    private SessionRepository<? extends Session> sessionRepository;

    @Autowired
    private CookieSerializer cookieSerializer;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private WalletRepository walletRepository;

    @Autowired
    private RivalRepository rivalRepository;

    /** Redis가 죽은 순간을 재현하려면 스파이가 필요하다 — {@link #redisFailureLeavesTheAccountIntact}. */
    @SpyBean
    private RankingBoard rankingBoard;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private DataSource dataSource;

    private MockMvc mvc;
    private RedisSessions redisSessions;

    private long userId;
    private long walletId;
    private long rivalOwnerId;
    private Cookie laptop;
    private Cookie phone;
    private final Map<Long, Long> rankingBefore = new HashMap<>();

    @BeforeEach
    void prepareFixture() {
        mvc = RedisSessions.mockMvc(context, sessionRepositoryFilter, springSecurityFilterChain);
        redisSessions = new RedisSessions(sessionRepository, cookieSerializer);

        User user = userRepository.findByGoogleSub(GOOGLE_SUB).orElseThrow();
        userId = user.getId();
        walletId = walletRepository.findByUserIdAndKind(userId, Wallet.KIND_LIVE).orElseThrow().getId();
        rivalOwnerId = userRepository.findByGoogleSub(RIVAL_OWNER).orElseThrow().getId();

        // seed에 없는 것만 보탠다: penguin3이 낸 주문 1건(=> 주문도 함께 지워지는지)과
        // penguin3이 직접 등록한 라이벌 1건(=> 반대 방향 관계도 지워지는지).
        jdbc.update("""
                INSERT INTO orders (client_order_id, user_id, wallet_id, company_id, side, qty,
                                    price_local, fx_rate, amount_krw, fee_krw, tax_krw,
                                    saw_news, saw_chart, saw_volume, saw_fin)
                SELECT ?::uuid, ?, ?, c.id, 'buy', 10, 195000.0000, 1.0000, 1950000, 2925, 0,
                       true, true, true, true
                FROM company c WHERE c.market = 'KR' AND c.code = '005380'
                """, UUID.randomUUID().toString(), userId, walletId);
        jdbc.update("INSERT INTO rival (user_id, rival_user_id) SELECT ?, id FROM users WHERE nickname = 'penguin1'",
                userId);

        // 순위표 등재 상태를 만든다. 원래 값은 기억해 두었다가 복구한다(다른 IT가 ranking:live 크기를 본다).
        rankingBefore.clear();
        userRepository.findAll().forEach(u -> rankingBoard.score(u.getId())
                .ifPresent(score -> rankingBefore.put(u.getId(), score)));
        rankingBoard.put(userId, 8_200_000L);

        redisSessions.clearSessionsOf(GOOGLE_SUB);
        laptop = redisSessions.signIn(GOOGLE_SUB, userId, NICKNAME);
        phone = redisSessions.signIn(GOOGLE_SUB, userId, NICKNAME);
    }

    /** seed 사용자 3명을 통째로 되돌린다 — 이 테스트만 DB 픽스처를 실제로 파괴하기 때문이다. */
    @AfterEach
    void restoreSeedUsers() throws Exception {
        redisSessions.clearSessionsOf(GOOGLE_SUB);
        userRepository.findAll().forEach(u -> rankingBoard.remove(u.getId()));   // 재가입으로 생긴 id까지
        try (var connection = dataSource.getConnection()) {
            ScriptUtils.executeSqlScript(connection, SEED_USERS);
        }
        rankingBefore.forEach(rankingBoard::put);
    }

    @Test
    void withdrawRemovesEverythingTheAccountOwned() throws Exception {
        long rivalsOfOwnerBefore = rivalRepository.countByUserId(rivalOwnerId);
        assertThat(rivalsOfOwnerBefore).as("seed: penguin2가 penguin3을 라이벌로 두고 있다").isGreaterThan(0);

        withdraw(laptop).andExpect(status().isNoContent());

        assertThat(userRepository.findByGoogleSub(GOOGLE_SUB)).as("계정").isEmpty();
        assertThat(walletRepository.findByUserIdAndKind(userId, Wallet.KIND_LIVE)).as("지갑").isEmpty();
        assertThat(countIn("position", "wallet_id", walletId)).as("포지션").isZero();
        assertThat(countIn("orders", "user_id", userId)).as("주문").isZero();
        assertThat(countIn("ranking_snapshot", "user_id", userId)).as("랭킹 스냅샷").isZero();
        assertThat(countIn("rival", "rival_user_id", userId)).as("나를 등록한 관계").isZero();
        assertThat(countIn("rival", "user_id", userId)).as("내가 등록한 관계").isZero();
        assertThat(rivalRepository.countByUserId(rivalOwnerId))
                .as("penguin2의 라이벌 수가 하나 줄어야 한다").isEqualTo(rivalsOfOwnerBefore - 1);

        assertThat(rankingBoard.score(userId)).as("ranking:live 등재").isEmpty();
    }

    @Test
    void withdrawEndsEverySessionIncludingOtherDevices() throws Exception {
        withdraw(laptop).andExpect(status().isNoContent());

        assertThat(redisSessions.countSessionsOf(GOOGLE_SUB)).as("남은 세션").isZero();

        // 탈퇴를 요청한 기기도, 그대로 켜져 있던 다른 기기도 비로그인으로 돌아간다(SC-006)
        assertAuthenticated(laptop, false);
        assertAuthenticated(phone, false);
        mvc.perform(get("/api/wallet").cookie(phone))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
    }

    /** clarify Q2 — 같은 구글 계정으로 다시 가입하면 남남이다. 예전 성적을 물려받지 않고 시드를 새로 받는다. */
    @Test
    void signingUpAgainWithTheSameGoogleAccountCreatesAFreshUser() throws Exception {
        withdraw(laptop).andExpect(status().isNoContent());

        Cookie pending = redisSessions.signInPending(GOOGLE_SUB);
        Cookie xsrf = csrfCookie();
        mvc.perform(post("/api/users/me/nickname")
                        .cookie(pending, xsrf)
                        .header("X-XSRF-TOKEN", xsrf.getValue())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nickname\":\"" + NICKNAME + "\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.nicknameConfirmed").value(true));

        User reborn = userRepository.findByGoogleSub(GOOGLE_SUB).orElseThrow();
        assertThat(reborn.getId()).as("예전 id를 물려받지 않는다").isNotEqualTo(userId);
        assertThat(walletRepository.findByUserIdAndKind(reborn.getId(), Wallet.KIND_LIVE).orElseThrow()
                .getCashKrw()).isEqualTo(Constants.SEED_KRW);
        assertThat(countIn("orders", "user_id", reborn.getId())).as("예전 주문 성적은 따라오지 않는다").isZero();
    }

    /** 두 번 눌러도 결과는 같다 — 두 번째 요청은 이미 끊긴 세션이라 401이다(계약: 204·401뿐). */
    @Test
    void withdrawingTwiceWithTheSameSessionIsUnauthorizedNotAnError() throws Exception {
        withdraw(laptop).andExpect(status().isNoContent());
        withdraw(laptop)
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
    }

    /**
     * Redis 정리가 <b>도중에</b> 깨져도 계정은 지워지지 않는다.
     *
     * <p>일부러 가장 나쁜 순간을 고른다 — 세션은 이미 다 지워졌고 그다음 ZREM에서 Redis가 죽는 경우다.
     * Redis 정리는 원자적이지 않으므로 이 상태 자체는 막을 수 없다. 막아야 하는 것은 그 반대다:
     * <b>계정이 사라졌는데 세션이 살아 있는 조합</b>. 그건 되돌릴 방법이 없고 SC-006 위반이다.
     * 여기서 남는 것은 "세션이 끊긴 멀쩡한 계정"뿐 — 다시 로그인하거나 다시 누르면 된다.
     *
     * <p>커밋 뒤에 Redis를 정리하는 흔한 구조였다면 이 테스트는 통과할 수 없다. 그래서 순서가 바뀌면
     * 여기서 걸린다.
     */
    @Test
    void redisFailureMidCleanupLeavesTheAccountIntactAndTheRetrySucceeds() throws Exception {
        doThrow(new RedisConnectionFailureException("redis down")).when(rankingBoard).remove(userId);

        withdraw(laptop).andExpect(status().is5xxServerError());

        assertThat(userRepository.findByGoogleSub(GOOGLE_SUB)).as("계정이 남아 있어야 한다").isPresent();
        assertThat(walletRepository.findByUserIdAndKind(userId, Wallet.KIND_LIVE)).as("지갑").isPresent();
        assertThat(countIn("rival", "rival_user_id", userId)).as("라이벌 관계").isPositive();
        assertThat(countIn("orders", "user_id", userId)).as("주문").isPositive();

        Mockito.reset(rankingBoard);   // Redis 복구 — 사용자는 다시 로그인해 한 번 더 누른다
        Cookie again = redisSessions.signIn(GOOGLE_SUB, userId, NICKNAME);
        withdraw(again).andExpect(status().isNoContent());

        assertThat(userRepository.findByGoogleSub(GOOGLE_SUB)).isEmpty();
        assertThat(rankingBoard.score(userId)).isEmpty();
        assertThat(redisSessions.countSessionsOf(GOOGLE_SUB)).isZero();
    }

    /**
     * 탈퇴하는 <b>도중에</b> 다른 브라우저에서 구글 로그인이 끝나도 그 세션은 살아남지 못한다.
     *
     * <p>커밋 전까지 users 행은 다른 트랜잭션에게 아직 살아 있어 보인다(READ COMMITTED).
     * 그 순간 로그인이 끝나면 우리가 세션을 쓸고 지나간 뒤에 ROLE_USER 세션이 새로 저장된다 —
     * 계정은 없는데 로그인 상태인 유령이 남는다(SC-006 위반). 커밋 직후 한 번 더 쓰는 것이 그 답이다.
     *
     * <p>스레드 경합은 창이 좁아 불안정하므로, 트랜잭션의 마지막 Redis 연산 시점에 새 세션이
     * 끼어드는 것으로 그 순간을 결정적으로 재현한다.
     */
    @Test
    void aLoginThatLandsMidWithdrawalDoesNotSurvive() throws Exception {
        doAnswer(invocation -> {
            redisSessions.signIn(GOOGLE_SUB, userId, NICKNAME);   // 커밋 직전에 끼어든 로그인
            return invocation.callRealMethod();
        }).when(rankingBoard).remove(userId);

        withdraw(laptop).andExpect(status().isNoContent());

        assertThat(userRepository.findByGoogleSub(GOOGLE_SUB)).isEmpty();
        assertThat(redisSessions.countSessionsOf(GOOGLE_SUB))
                .as("끼어든 세션까지 정리돼야 한다").isZero();
    }

    /** CSRF 토큰 없는 탈퇴는 거부되고 계정은 그대로다 — 되돌릴 수 없는 요청일수록 중요하다(R-13). */
    @Test
    void withdrawWithoutCsrfTokenIsRejectedAndAccountSurvives() throws Exception {
        mvc.perform(delete("/api/users/me").cookie(laptop))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION"));

        assertThat(userRepository.findByGoogleSub(GOOGLE_SUB)).isPresent();
        assertThat(redisSessions.countSessionsOf(GOOGLE_SUB)).isEqualTo(2);
    }

    private org.springframework.test.web.servlet.ResultActions withdraw(Cookie session) throws Exception {
        Cookie xsrf = csrfCookie();
        return mvc.perform(delete("/api/users/me")
                .cookie(session, xsrf)
                .header("X-XSRF-TOKEN", xsrf.getValue()));
    }

    private Cookie csrfCookie() throws Exception {
        MvcResult result = mvc.perform(get("/api/auth/me")).andExpect(status().isOk()).andReturn();
        Cookie cookie = result.getResponse().getCookie("XSRF-TOKEN");
        assertThat(cookie).as("CSRF 쿠키가 내려와야 프론트가 상태 변경 요청을 보낼 수 있다").isNotNull();
        return cookie;
    }

    private void assertAuthenticated(Cookie session, boolean expected) throws Exception {
        mvc.perform(get("/api/auth/me").cookie(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.authenticated").value(expected));
    }

    private long countIn(String table, String column, long value) {
        Long count = jdbc.queryForObject(
                "SELECT count(*) FROM " + table + " WHERE " + column + " = ?", Long.class, value);
        return count == null ? 0L : count;
    }
}
