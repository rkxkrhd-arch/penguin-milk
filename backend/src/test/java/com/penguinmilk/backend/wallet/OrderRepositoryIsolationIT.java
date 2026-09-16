package com.penguinmilk.backend.wallet;

import static org.assertj.core.api.Assertions.assertThat;

import com.penguinmilk.backend.company.Company;
import com.penguinmilk.backend.company.CompanyRepository;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import com.penguinmilk.backend.user.User;
import com.penguinmilk.backend.user.UserRepository;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.data.domain.PageRequest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

/**
 * 009 FR-024 — <b>주문 집계 여섯 곳이 플레이 지갑의 주문을 보지 않는다</b> (S03·S04 · SC-003).
 *
 * <p>스펙이 표로 적어 둔 여섯 곳이다: 확인율 집계(전체·개인) · 종목별 기여도 · 컷인 첫 매수 판정 ·
 * 내 주문 목록 · 최근 매도 조회(컷인 ③). 여기에 T+1 채점 스캔이 더해진다({@code ScoringEngineIT}).
 * 전부 사용자 기준으로 돌아서 {@code orders.wallet_id}를 조건으로 쓰는 쿼리가 하나도 없었다.
 *
 * <p><b>방식은 전후 비교다.</b> 플레이 지갑을 만들고 그 지갑에 주문을 넣은 뒤, 여섯 조회의 결과가
 * 넣기 전과 <b>글자까지 같은지</b> 본다. 기대값을 seed에서 손으로 세어 두면 seed가 바뀔 때마다 이
 * 테스트가 깨지고, 그러면 "1차 결과가 달라지지 않았다"가 아니라 "seed가 바뀌었다"를 재는 셈이다.
 *
 * <p>{@code @Transactional}이라 픽스처는 롤백된다. 지갑·주문 삽입은 {@code JdbcTemplate}으로 하되
 * 같은 트랜잭션에 참여하므로 JPA 조회가 그 행을 본다.
 */
@SpringBootTest
@ActiveProfiles("seed")
@Transactional
class OrderRepositoryIsolationIT extends PostgresRedisContainers {

    @Autowired
    private OrderRepository orderRepository;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private CompanyRepository companyRepository;

    @Autowired
    private JdbcTemplate jdbc;

    private long penguin1;
    private long nvda;
    private long samsung;

    /** 여섯 조회의 결과를 한 번에 떠 둔 것. 전후 비교의 단위다. */
    private record Snapshot(
            List<SawAggregate> sawAll,
            Optional<SawAggregate> sawMine,
            List<TradedAmount> traded,
            long liveCount,
            List<UUID> myOrders,
            List<UUID> recentSells,
            List<UUID> unscored) {
    }

    @BeforeEach
    void ids() {
        penguin1 = userRepository.findByGoogleSub("mock-sub-1").map(User::getId).orElseThrow();
        nvda = companyId("US", "NVDA");
        samsung = companyId("KR", "005930");
    }

    private long companyId(String market, String code) {
        return companyRepository.findByMarket(market).stream()
                .filter(c -> c.getCode().equals(code))
                .findFirst().map(Company::getId).orElseThrow();
    }

    private Snapshot snapshot() {
        OffsetDateTime weekAgo = OffsetDateTime.now().minusDays(7);
        return new Snapshot(
                orderRepository.sawAggregateAll(),
                orderRepository.sawAggregate(penguin1),
                orderRepository.tradedAmountByCompany(penguin1),
                orderRepository.countLiveByUserId(penguin1),
                orderRepository.findLiveByUserIdOrderByExecutedAtDesc(penguin1, PageRequest.of(0, 20))
                        .getContent().stream().map(Order::getClientOrderId).toList(),
                orderRepository.findLiveByUserIdAndSideAndExecutedAtAfter(penguin1, "sell", weekAgo)
                        .stream().map(Order::getClientOrderId).toList(),
                orderRepository.findUnscoredLive().stream().map(Order::getClientOrderId).toList());
    }

    /** 플레이 지갑 하나 + 그 지갑의 주문 셋(매수 둘 · 어제 매도 하나, 확인 항목 전부 참). */
    private void insertReplayWalletWithOrders() {
        Long wallet = jdbc.queryForObject("""
                insert into wallet (user_id, kind, run_id, cash_krw) values (?, 'replay', ?, 10000000)
                returning id
                """, Long.class, penguin1, "iso-" + UUID.randomUUID());
        insertOrder(wallet, nvda, "buy", 5, "180.5", "1250", 1_128_125L, "now() - interval '30 day'");
        insertOrder(wallet, samsung, "buy", 10, "71000", "1", 710_000L, "now() - interval '10 day'");
        insertOrder(wallet, samsung, "sell", 4, "73500", "1", 294_000L, "now() - interval '1 day'");
    }

    private void insertOrder(long wallet, long company, String side, int qty, String price, String fx,
            long amountKrw, String executedAtSql) {
        jdbc.update("""
                insert into orders (client_order_id, user_id, wallet_id, company_id, side, qty,
                                    price_local, fx_rate, amount_krw, fee_krw, tax_krw, executed_at,
                                    saw_news, saw_chart, saw_volume, saw_fin)
                values (?, ?, ?, ?, ?, ?, ?::numeric, ?::numeric, ?, 0, 0, %s, true, true, true, true)
                """.formatted(executedAtSql),
                UUID.randomUUID(), penguin1, wallet, company, side, qty, price, fx, amountKrw);
    }

    @Test
    @DisplayName("★ 플레이 지갑의 주문이 생겨도 여섯 집계는 글자까지 같다 — 1차 결과 불변 (FR-024·FR-050)")
    void replay_orders_do_not_change_any_live_aggregate() {
        Snapshot before = snapshot();
        assertThat(before.myOrders()).as("seed penguin1 주문 3건이 기준선이다").hasSize(3);

        insertReplayWalletWithOrders();

        Snapshot after = snapshot();

        assertThat(after.sawAll()).as("확인율(전체) — 랭킹 동점 기준이 희석되면 안 된다")
                .usingRecursiveComparison().isEqualTo(before.sawAll());
        assertThat(after.sawMine()).as("확인율(개인)")
                .usingRecursiveComparison().isEqualTo(before.sawMine());
        assertThat(after.traded()).as("종목별 기여도 — 과거 매매가 실시간 성적표에 합산되면 안 된다")
                .usingRecursiveComparison().isEqualTo(before.traded());
        assertThat(after.liveCount()).as("컷인 ① 첫 매수 판정의 분모").isEqualTo(before.liveCount());
        assertThat(after.myOrders()).as("내 주문 목록이 과거 주문으로 덮이면 안 된다").isEqualTo(before.myOrders());
        assertThat(after.recentSells()).as("컷인 ③ 최근 매도 — 과거 매도가 급등 기준가가 되면 안 된다")
                .isEqualTo(before.recentSells());
        assertThat(after.unscored()).as("T+1 채점 스캔").isEqualTo(before.unscored());
    }

    /**
     * 비교가 이빨이 있는지 — 같은 주문을 <b>live</b> 지갑에 넣으면 여섯 집계가 전부 움직여야 한다.
     * 이것이 없으면 위 테스트는 조회가 아무것도 안 읽어도 통과한다.
     */
    @Test
    @DisplayName("같은 주문을 live 지갑에 넣으면 집계가 움직인다 — 비교가 실제로 무언가를 본다")
    void the_same_orders_in_the_live_wallet_do_change_the_aggregates() {
        Snapshot before = snapshot();
        long liveWallet = jdbc.queryForObject(
                "select id from wallet where user_id = ? and kind = 'live'", Long.class, penguin1);

        insertOrder(liveWallet, nvda, "buy", 5, "180.5", "1250", 1_128_125L, "now() - interval '30 day'");
        insertOrder(liveWallet, samsung, "sell", 4, "73500", "1", 294_000L, "now() - interval '1 day'");

        Snapshot after = snapshot();

        assertThat(after.sawMine().orElseThrow().orderCount())
                .isEqualTo(before.sawMine().orElseThrow().orderCount() + 2);
        assertThat(after.traded()).isNotEqualTo(before.traded());
        assertThat(after.liveCount()).isEqualTo(before.liveCount() + 2);
        assertThat(after.myOrders()).hasSize(before.myOrders().size() + 2);
        assertThat(after.recentSells()).hasSize(before.recentSells().size() + 1);
        assertThat(after.unscored()).hasSize(before.unscored().size() + 2);
    }
}
