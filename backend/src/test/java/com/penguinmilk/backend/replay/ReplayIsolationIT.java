package com.penguinmilk.backend.replay;

import static org.assertj.core.api.Assertions.assertThat;

import com.penguinmilk.backend.company.CompanyRepository;
import com.penguinmilk.backend.order.dto.ConfirmRequest;
import com.penguinmilk.backend.order.dto.Saw;
import com.penguinmilk.backend.ranking.RankingBoard;
import com.penguinmilk.backend.ranking.RankingService;
import com.penguinmilk.backend.replay.dto.ReplaySessionView;
import com.penguinmilk.backend.scoring.ScoringEngine;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import com.penguinmilk.backend.user.UserRepository;
import com.penguinmilk.backend.wallet.Order;
import com.penguinmilk.backend.wallet.OrderRepository;
import com.penguinmilk.backend.wallet.SawAggregate;
import com.penguinmilk.backend.wallet.TradedAmount;
import com.penguinmilk.backend.wallet.Wallet;
import com.penguinmilk.backend.wallet.WalletRepository;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.data.domain.PageRequest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

/**
 * ★ 009 S40 · S84 — SC-003: <b>플레이 10회차 뒤에도 1차 결과가 글자까지 같다</b>(FR-024·FR-048·FR-050).
 *
 * <p>전후 비교다. live 지갑 현금 · 랭킹 점수(ZSET)와 순위 · 확인율 집계 · 기여도 · 컷인 첫 매수 판정 ·
 * 내 주문 목록 · T+1 채점 대상을 떠 두고, 세션을 열 번 돌린 뒤(시작 → 미국 매수 → 매도 → 종료) 같은지
 * 본다. 마지막으로 T+1 채점을 직접 돌려 플레이 주문이 채점되지 않는 것도 본다.
 *
 * <p>랭킹 읽기는 테스트 안에서만 한다 — {@code replay} 패키지는 {@code ranking}에 의존할 수 없다
 * ({@code ConstitutionArchTest}). 여기서 읽는 것은 "바뀌지 않았다"를 말하기 위해서다(S84).
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("seed")
@Transactional
class ReplayIsolationIT extends PostgresRedisContainers {

    private static final int RUNS = 10;

    @Autowired private JdbcTemplate jdbc;
    @Autowired private UserRepository users;
    @Autowired private CompanyRepository companies;
    @Autowired private WalletRepository wallets;
    @Autowired private OrderRepository orders;
    @Autowired private RankingBoard rankingBoard;
    @Autowired private RankingService rankingService;
    @Autowired private ScoringEngine scoringEngine;
    @Autowired private ReplaySessionService sessions;
    @Autowired private ReplayOrderService replayOrders;
    @Autowired private ReplayQueryRepository queries;
    @Autowired private ReplaySessionRepository sessionRepository;

    private long penguin1;
    private long nvda;
    private long presetId;

    /** 1차가 보는 것 전부. 전후로 두 번 떠서 통째로 비교한다. */
    private record Snapshot(long liveCash, Optional<Long> rankingScore, int rank, List<SawAggregate> sawAll,
            Optional<SawAggregate> sawMine, List<TradedAmount> traded, long liveCount, List<UUID> myOrders,
            List<UUID> recentSells, List<UUID> unscored) {
    }

    @BeforeEach
    void fixtures() {
        penguin1 = ReplayFixtures.userId(users, "mock-sub-1");
        nvda = ReplayFixtures.companyId(companies, "US", "NVDA");
        LocalDate startOn = ReplayFixtures.mondayWeeksAgo(8);
        presetId = ReplayFixtures.playablePreset(jdbc, startOn, 4);
        ReplayFixtures.fxOn(jdbc, startOn.minusDays(1), "1300.0000");
    }

    private Snapshot snapshot() {
        OffsetDateTime weekAgo = OffsetDateTime.now().minusDays(7);
        return new Snapshot(
                wallets.findByUserIdAndKind(penguin1, Wallet.KIND_LIVE).orElseThrow().getCashKrw(),
                rankingBoard.score(penguin1),
                rankingService.rankOf(penguin1),
                orders.sawAggregateAll(),
                orders.sawAggregate(penguin1),
                orders.tradedAmountByCompany(penguin1),
                orders.countLiveByUserId(penguin1),
                orders.findLiveByUserIdOrderByExecutedAtDesc(penguin1, PageRequest.of(0, 20))
                        .getContent().stream().map(Order::getClientOrderId).toList(),
                orders.findLiveByUserIdAndSideAndExecutedAtAfter(penguin1, "sell", weekAgo)
                        .stream().map(Order::getClientOrderId).toList(),
                orders.findUnscoredLive().stream().map(Order::getClientOrderId).toList());
    }

    private static ConfirmRequest order(long companyId, String side, int qty) {
        return new ConfirmRequest(companyId, side, qty, UUID.randomUUID(), new Saw(true, true, true, true), List.of());
    }

    /** 한 회차 — 시작 → 매수 → 매도 → 종료(skip). 서비스 직접 호출로 열 번 돌리기에 충분히 가볍다. */
    private String playOnce() {
        ReplaySessionView s = sessions.start(penguin1, presetId);
        replayOrders.place(penguin1, s.id(), order(nvda, "buy", 5));
        replayOrders.place(penguin1, s.id(), order(nvda, "sell", 2));
        sessions.finish(penguin1, s.id(), "skip");
        return s.runId();
    }

    @Test
    @DisplayName("★ SC-003 — 세션 10회차(매수·매도 20건) 뒤 live 지갑·랭킹·집계 여섯이 글자까지 같다")
    void tenRunsLeaveThePrimaryResultsUntouched() {
        Snapshot before = snapshot();

        List<String> runs = new ArrayList<>();
        for (int i = 0; i < RUNS; i++) {
            runs.add(playOnce());
        }

        Snapshot after = snapshot();
        assertThat(after).isEqualTo(before);

        // 플레이 주문은 실제로 있다 — 비교가 공허하지 않다는 증거
        List<Order> replayOrderRows = new ArrayList<>();
        for (String runId : runs) {
            ReplaySession session = sessionRepository.findByRunIdAndUserId(runId, penguin1).orElseThrow();
            replayOrderRows.addAll(queries.findRunOrders(session.cursor()));
        }
        assertThat(replayOrderRows).hasSize(RUNS * 2);
        assertThat(wallets.findByKind(Wallet.KIND_REPLAY).stream().filter(w -> w.getUserId() == penguin1).count())
                .isGreaterThanOrEqualTo(RUNS);

        // S84 — 랭킹 점수는 그대로다. replay 패키지는 ranking을 부를 수 없고(ArchUnit), 부르지도 않았다.
        assertThat(rankingBoard.score(penguin1)).isEqualTo(before.rankingScore());
        assertThat(rankingService.rankOf(penguin1)).isEqualTo(before.rank());

        // T+1 채점을 돌려도 플레이 주문은 채점되지 않는다 — scored_at이 null로 남는다(FR-024)
        scoringEngine.scoreT1();
        for (String runId : runs) {
            ReplaySession session = sessionRepository.findByRunIdAndUserId(runId, penguin1).orElseThrow();
            assertThat(queries.findRunOrders(session.cursor()))
                    .allSatisfy(o -> assertThat(o.getScoredAt()).isNull());
        }
        assertThat(orders.findUnscoredLive()).as("seed의 live 주문은 채점됐다(대조군)").isEmpty();
    }

    @Test
    @DisplayName("회차마다 지갑이 새로 시드로 시작한다 — 이전 회차의 손익이 넘어오지 않는다(FR-023)")
    void eachRunStartsFromSeed() {
        String first = playOnce();
        Wallet firstWallet = wallets.findByKind(Wallet.KIND_REPLAY).stream()
                .filter(w -> first.equals(w.getRunId())).findFirst().orElseThrow();
        assertThat(firstWallet.getCashKrw()).as("매수·매도 뒤 현금이 움직였다").isNotEqualTo(10_000_000L);

        ReplaySessionView second = sessions.start(penguin1, presetId);
        Wallet secondWallet = wallets.findByKind(Wallet.KIND_REPLAY).stream()
                .filter(w -> second.runId().equals(w.getRunId())).findFirst().orElseThrow();
        assertThat(secondWallet.getCashKrw()).isEqualTo(10_000_000L);
        assertThat(secondWallet.getRunId()).isNotEqualTo(first);
    }
}
