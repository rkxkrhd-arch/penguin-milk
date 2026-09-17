package com.penguinmilk.backend.scoring;

import static org.assertj.core.api.Assertions.assertThat;

import com.penguinmilk.backend.company.Company;
import com.penguinmilk.backend.company.CompanyRepository;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import com.penguinmilk.backend.user.User;
import com.penguinmilk.backend.user.UserRepository;
import com.penguinmilk.backend.wallet.Order;
import com.penguinmilk.backend.wallet.OrderRepository;
import com.penguinmilk.backend.wallet.Wallet;
import com.penguinmilk.backend.wallet.WalletRepository;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

/**
 * T+1 채점의 조회 경로 (FR-019, Edge "종가 없음"·"공휴일", R-05).
 *
 * <p>순수 산식은 {@code ScoringEngineTest}가 본다. 여기서 굳히는 것은 <b>언제 채점하고 언제
 * 기다리는가</b>다 — 종가가 아직 없는 주문을 0%로 채점해 버리면 나중에 종가가 들어와도
 * 고칠 수 없다.
 *
 * <p><b>채점은 되돌린다.</b> seed 주문 3건은 {@code scored_at IS NULL}(채점 대기)로 다른 테스트가
 * 단언하는 픽스처다. 컨테이너가 클래스 사이에 공유되는 싱글턴이라 여기서 채점해 놓고 두면
 * {@code MyOrdersControllerIT}가 실행 순서를 탄다 — {@code PostgresRedisContainers}가
 * 스케줄러를 끄는 이유와 같은 문제다.
 */
@SpringBootTest
@ActiveProfiles("seed")
class ScoringEngineIT extends PostgresRedisContainers {

    @Autowired
    private ScoringEngine scoringEngine;

    @Autowired
    private OrderRepository orderRepository;

    @Autowired
    private CompanyRepository companyRepository;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private WalletRepository walletRepository;

    @Autowired
    private JdbcTemplate jdbc;

    /** 이 테스트가 넣은 주문·일봉·플레이 지갑 — 반드시 지운다. */
    private final List<UUID> createdOrders = new java.util.ArrayList<>();
    private final List<Object[]> createdPrices = new java.util.ArrayList<>();
    private final List<Long> createdWallets = new java.util.ArrayList<>();

    @AfterEach
    void undoScoringAndFixtures() {
        createdOrders.forEach(coid -> jdbc.update("delete from orders where client_order_id = ?", coid));
        createdOrders.clear();
        createdWallets.forEach(id -> jdbc.update("delete from wallet where id = ?", id));
        createdWallets.clear();
        createdPrices.forEach(key ->
                jdbc.update("delete from daily_price where company_id = ? and trade_date = ?", key));
        createdPrices.clear();

        // seed 주문을 다시 `채점 대기`로 — 이 열 셋이 픽스처의 일부다
        jdbc.update("update orders set scored_at = null, score_close_local = null, score_return = null");
    }

    private long companyId(String market, String code) {
        return companyRepository.findByMarket(market).stream()
                .filter(c -> c.getCode().equals(code))
                .findFirst().map(Company::getId).orElseThrow();
    }

    /** 오늘 체결된 주문 — T+1은 아직 오지 않았으므로 일봉이 없다. */
    private UUID insertOrderExecutedNow(long companyId, String side, BigDecimal price) {
        User penguin1 = userRepository.findByGoogleSub("mock-sub-1").orElseThrow();
        Wallet wallet = walletRepository.findByUserIdAndKind(penguin1.getId(), Wallet.KIND_LIVE).orElseThrow();
        UUID coid = UUID.randomUUID();
        jdbc.update("""
                insert into orders (client_order_id, user_id, wallet_id, company_id, side, qty,
                                    price_local, fx_rate, amount_krw, fee_krw, tax_krw, executed_at,
                                    saw_news, saw_chart, saw_volume, saw_fin)
                values (?, ?, ?, ?, ?, 1, ?, 1, 1, 0, 0, now(), false, false, false, false)
                """, coid, penguin1.getId(), wallet.getId(), companyId, side, price);
        createdOrders.add(coid);
        return coid;
    }

    private Order reload(UUID clientOrderId) {
        return orderRepository.findByClientOrderId(clientOrderId).orElseThrow();
    }

    // ── 채점 (FR-019) ─────────────────────────────────────────────

    @Test
    @DisplayName("T+1 종가가 있는 주문이 채점된다 — seed 주문 3건은 과거 체결이라 종가가 있다")
    void scores_orders_whose_next_close_exists() {
        assertThat(orderRepository.findUnscoredLive()).hasSize(3);

        int scored = scoringEngine.scoreT1();

        assertThat(scored).isEqualTo(3);
        assertThat(orderRepository.findUnscoredLive()).isEmpty();
    }

    // ── 009 FR-024: 플레이 주문은 T+1 채점 대상이 아니다 (S01·S02) ──

    /**
     * 플레이 지갑({@code kind='replay'})의 주문은 2020년에 체결됐고 그 T+1 종가가 이미 있으므로,
     * 스캔이 지갑 종류를 보지 않으면 <b>오늘 폴링이 그것을 채점한다.</b> 채점된 플레이 주문은
     * 실시간 성적표에 섞이고, 세션이 끝날 때 구간 단위로 도는 진짜 채점과 두 벌이 된다.
     *
     * <p>픽스처는 이 클래스의 {@code @AfterEach}가 되돌린다 — 주문은 {@code client_order_id}로,
     * 지갑은 여기서 직접 지운다({@code ON DELETE CASCADE}가 주문도 함께 지우지만 순서를 명시한다).
     */
    @Test
    @DisplayName("★ 플레이 지갑의 미채점 주문은 T+1 채점에 잡히지 않는다 (009 FR-024 · SC-003)")
    void replay_wallet_orders_are_not_scored_by_t1_polling() {
        long samsung = companyId("KR", "005930");
        User penguin1 = userRepository.findByGoogleSub("mock-sub-1").orElseThrow();
        Long replayWallet = jdbc.queryForObject("""
                insert into wallet (user_id, kind, run_id, cash_krw) values (?, 'replay', 'scoring-it', 10000000)
                returning id
                """, Long.class, penguin1.getId());
        createdWallets.add(replayWallet);
        UUID replayOrder = UUID.randomUUID();
        // 20일 전 체결 — seed 일봉은 최근 90거래일이라 T+1 종가가 반드시 있다. 조건이 없으면 채점된다.
        jdbc.update("""
                insert into orders (client_order_id, user_id, wallet_id, company_id, side, qty,
                                    price_local, fx_rate, amount_krw, fee_krw, tax_krw, executed_at,
                                    saw_news, saw_chart, saw_volume, saw_fin)
                values (?, ?, ?, ?, 'buy', 1, 71000, 1, 71000, 0, 0, now() - interval '20 day', true, true, true, true)
                """, replayOrder, penguin1.getId(), replayWallet, samsung);
        createdOrders.add(replayOrder);

        assertThat(orderRepository.findUnscoredLive())
                .as("미채점 목록 자체가 live 지갑만 본다")
                .extracting(Order::getClientOrderId)
                .doesNotContain(replayOrder);

        int scored = scoringEngine.scoreT1();

        assertThat(scored).as("seed의 live 주문 3건만 채점된다").isEqualTo(3);
        assertThat(reload(replayOrder).getScoredAt())
                .as("플레이 주문은 T+1 채점을 받지 않는다 — 구간 채점(ReplayScoringService)의 몫이다")
                .isNull();
    }

    @Test
    @DisplayName("채점된 값은 산식과 일치한다 — 종가·성과율이 함께 남는다")
    void stored_values_match_the_formula() {
        scoringEngine.scoreT1();

        for (Order order : orderRepository.findAll()) {
            if (order.getScoredAt() == null) {
                continue;
            }
            assertThat(order.getScoreCloseLocal()).isNotNull();
            assertThat(order.getScoreReturn())
                    .isEqualByComparingTo(ScoringEngine.t1Return(
                            order.getSide(), order.getPriceLocal(), order.getScoreCloseLocal()));
        }
    }

    /**
     * <b>0%로 채점하지 않는 것이 요점이다.</b> 종가가 없다는 것은 "성과가 0"이 아니라 "아직 모른다"다.
     * 채워 버리면 나중에 007 수집기가 일봉을 넣어도 {@code where scored_at is null} 때문에 못 고친다.
     */
    @Test
    @DisplayName("T+1 종가가 없으면 채점하지 않고 기다린다 — 오늘 체결은 다음 거래일 종가가 없다")
    void waits_when_the_next_close_is_missing() {
        long samsung = companyId("KR", "005930");
        UUID today = insertOrderExecutedNow(samsung, "buy", new BigDecimal("71000"));

        scoringEngine.scoreT1();

        assertThat(reload(today).getScoredAt())
                .as("오늘 체결의 T+1은 미래다 — seed 일봉은 오늘까지만 있다")
                .isNull();
        assertThat(reload(today).getScoreReturn()).isNull();
    }

    @Test
    @DisplayName("종가가 들어오면 다음 실행에서 채점된다 — 기다린 주문을 잃지 않는다")
    void scores_on_a_later_run_once_the_close_arrives() {
        long samsung = companyId("KR", "005930");
        UUID today = insertOrderExecutedNow(samsung, "buy", new BigDecimal("71000"));
        scoringEngine.scoreT1();
        assertThat(reload(today).getScoredAt()).isNull();

        // 007 수집기가 T+1 일봉을 넣은 상태를 만든다.
        // 기준일은 `scoreT1()`이 쓰는 것과 같아야 한다 — 그쪽은 주문의 executed_at을
        // 시장 시간대(KR = Asia/Seoul)로 잘라 marketDate로 삼는다. `LocalDate.now()`는
        // JVM 기본 시간대(CI는 UTC)라 15:00~24:00 UTC(= 00:00~09:00 KST)에 빌드가 돌면
        // 하루가 어긋나 종가를 엉뚱한 날짜에 넣게 된다(dev #123, 2026-09-07 03:46 KST에
        // 실제로 이 이유로 깨졌다). 방금 넣은 주문이므로 now()로 시장 날짜를 잡는다.
        LocalDate t1 = scoringEngine
                .nextTradingDay("KR", ScoringEngine.marketDate("KR", OffsetDateTime.now()))
                .orElseThrow();
        jdbc.update("insert into daily_price (company_id, trade_date, close_local, volume) values (?, ?, ?, ?)",
                samsung, t1, new BigDecimal("72420.0000"), 1_000_000L);
        createdPrices.add(new Object[] {samsung, t1});

        scoringEngine.scoreT1();

        assertThat(reload(today).getScoredAt()).isNotNull();
        assertThat(reload(today).getScoreCloseLocal()).isEqualByComparingTo("72420.0000");
        assertThat(reload(today).getScoreReturn())
                .as("(72,420 − 71,000) ÷ 71,000 = 2%")
                .isEqualByComparingTo("0.020000");
    }

    // ── 멱등 (blue/green · 10분 폴링) ─────────────────────────────

    @Test
    @DisplayName("두 번 연속 실행해도 값이 바뀌지 않는다 — 두 번째는 0건이다")
    void running_twice_changes_nothing() {
        int first = scoringEngine.scoreT1();
        List<BigDecimal> after1st = orderRepository.findAll().stream()
                .map(Order::getScoreReturn)
                .toList();

        int second = scoringEngine.scoreT1();

        assertThat(first).isEqualTo(3);
        assertThat(second).as("이미 채점된 것은 다시 세지 않는다").isZero();
        assertThat(orderRepository.findAll().stream().map(Order::getScoreReturn).toList())
                .as("where scored_at is null이 재실행을 막는다")
                .isEqualTo(after1st);
    }

    // ── 거래일 (Edge "공휴일") ────────────────────────────────────

    /**
     * 공휴일을 날짜 계산으로 흉내 낼 수 없어 캘린더에 묻는다. 2026 추석은 9/24~25이고 그 뒤가
     * 주말이라, 9/23(수) 체결의 T+1은 <b>닷새를 건너뛴</b> 9/28(월)이다.
     */
    @Test
    @DisplayName("연휴는 건너뛴다 — 추석 직전 9/23 체결의 T+1은 9/28이다")
    void skips_holidays_and_weekends() {
        assertThat(scoringEngine.nextTradingDay("KR", LocalDate.parse("2026-09-23")))
                .contains(LocalDate.parse("2026-09-28"));
    }

    /**
     * 마감 중 종가 매매(003 FR-031, 2026-09-17)가 열리면서 <b>거래일이 아닌 날의 체결</b>이
     * 실제로 생긴다. 종전에는 장중에만 체결됐으므로 {@code marketDate}가 거래일이 아닌 날을
     * 돌려줄 일이 없어 아무도 밟지 않던 자리다.
     *
     * <p>금요일 마감 후 토요일에 산 주문은 <b>금요일 종가로 체결되고 월요일 종가로 채점된다.</b>
     * {@code nextTradingDay}가 {@code executedOn.plusDays(1)} 이상을 찾으므로 토·일 어느 쪽에서
     * 시작해도 같은 월요일에 닿는다 — 그래야 마감 후 이틀 동안 같은 값으로 산 사람들의 채점
     * 기준이 갈리지 않는다.
     */
    @Test
    @DisplayName("주말 체결도 다음 거래일에 채점된다 — 토·일 매수의 T+1은 둘 다 월요일이다")
    void weekend_fills_are_scored_on_the_next_trading_day() {
        // 2026-09-11(금) 마감 후 ~ 09-13(일)에 체결된 주문은 전부 09-14(월) 종가로 채점된다.
        assertThat(scoringEngine.nextTradingDay("KR", LocalDate.parse("2026-09-11")))
                .as("금요일 장중 체결")
                .contains(LocalDate.parse("2026-09-14"));
        assertThat(scoringEngine.nextTradingDay("KR", LocalDate.parse("2026-09-12")))
                .as("토요일 체결 — 거래일이 아닌 날이 executedOn으로 들어온다")
                .contains(LocalDate.parse("2026-09-14"));
        assertThat(scoringEngine.nextTradingDay("KR", LocalDate.parse("2026-09-13")))
                .as("일요일 체결")
                .contains(LocalDate.parse("2026-09-14"));
    }

    /** 토요일 체결의 시장 날짜는 토요일이다 — 직전 거래일로 당겨 두면 위 판정이 하루 어긋난다. */
    @Test
    @DisplayName("마감 후 체결의 날짜는 체결한 날 그대로다")
    void after_hours_fill_keeps_its_own_market_date() {
        assertThat(ScoringEngine.marketDate("KR", OffsetDateTime.parse("2026-09-12T10:00:00+09:00")))
                .isEqualTo(LocalDate.parse("2026-09-12"));
    }

    @Test
    @DisplayName("미국 캘린더는 따로다 — 노동절(9/7) 직전 금요일의 T+1은 9/8이다")
    void uses_the_us_calendar_for_us_orders() {
        assertThat(scoringEngine.nextTradingDay("US", LocalDate.parse("2026-09-04")))
                .as("9/5·6 주말, 9/7 Labor Day 휴장")
                .contains(LocalDate.parse("2026-09-08"));
    }

    @Test
    @DisplayName("캘린더가 끝나면 채점하지 않는다 — 다음 해 표가 들어오면 채점된다")
    void returns_empty_past_the_calendar() {
        assertThat(scoringEngine.nextTradingDay("KR", LocalDate.parse("2026-12-31"))).isEmpty();
    }

    @Test
    @DisplayName("체결 시각이 그 시장의 며칠인지로 T+1을 정한다 — 미국은 뉴욕 날짜다")
    void t1_starts_from_the_market_date() {
        OffsetDateTime kstMorning = OffsetDateTime.parse("2026-09-09T05:00:00+09:00");

        // 뉴욕에서는 9/8(화)이므로 T+1은 9/9(수)다. KST로 잘랐다면 9/10이 됐을 것이다.
        assertThat(scoringEngine.nextTradingDay("US", ScoringEngine.marketDate("US", kstMorning)))
                .contains(LocalDate.parse("2026-09-09"));
    }
}
