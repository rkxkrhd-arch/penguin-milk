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

    /** 이 테스트가 넣은 주문·일봉 — 반드시 지운다. */
    private final List<UUID> createdOrders = new java.util.ArrayList<>();
    private final List<Object[]> createdPrices = new java.util.ArrayList<>();

    @AfterEach
    void undoScoringAndFixtures() {
        createdOrders.forEach(coid -> jdbc.update("delete from orders where client_order_id = ?", coid));
        createdOrders.clear();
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
        assertThat(orderRepository.findByScoredAtIsNullOrderByExecutedAtAsc()).hasSize(3);

        int scored = scoringEngine.scoreT1();

        assertThat(scored).isEqualTo(3);
        assertThat(orderRepository.findByScoredAtIsNullOrderByExecutedAtAsc()).isEmpty();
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
