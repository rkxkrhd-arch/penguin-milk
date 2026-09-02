package com.penguinmilk.backend.ranking;

import static org.assertj.core.api.Assertions.assertThat;

import com.penguinmilk.backend.support.PostgresRedisContainers;
import com.penguinmilk.backend.user.User;
import com.penguinmilk.backend.user.UserRepository;
import java.math.BigDecimal;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.Statement;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

/**
 * 랭킹 스냅샷과 복원 (FR-009, SC-008).
 *
 * <p>스냅샷은 두 가지를 위해 있다 — <b>복원</b>(랭킹 저장소가 비었을 때)과 <b>MDD 표본</b>(FR-022).
 * 복원을 재계산이 아니라 스냅샷으로 하는 이유를 이 테스트가 증명한다: {@code price:*}까지
 * 사라진 상태에서도 순위가 되살아난다.
 *
 * <p>잡은 {@code @Scheduled}가 꺼진 컨텍스트에서 메서드를 직접 불러 검증한다 — 트리거와
 * 하는 일이 분리돼 있어 가능하다(헌법 VI).
 */
@SpringBootTest
@ActiveProfiles("seed")
class RankingSnapshotJobIT extends PostgresRedisContainers {

    @Autowired
    private RankingSnapshotJob job;

    @Autowired
    private RankingSnapshotRepository snapshotRepository;

    @Autowired
    private RankingService rankingService;

    @Autowired
    private RankingRefresher rankingRefresher;

    @Autowired
    private RankingBoard rankingBoard;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private StringRedisTemplate redis;

    @Autowired
    private JdbcTemplate jdbc;

    /** 다른 인스턴스를 흉내 내려면 풀에 반납되지 않는 별도 세션이 필요하다. */
    @Autowired
    private javax.sql.DataSource dataSource;

    private Map<String, String> originalPrices;

    @org.junit.jupiter.api.BeforeEach
    void keepSeedPrices() {
        originalPrices = capturePrices(redis);
    }

    @AfterEach
    void restoreSeedState() {
        restorePrices(redis, originalPrices);
        // seed가 넣은 스냅샷 3행만 남긴다(그것은 R__006이 다시 넣는다).
        jdbc.update("delete from ranking_snapshot where captured_at > ?",
                java.sql.Timestamp.from(OffsetDateTime.now().minusMinutes(30).toInstant()));
        rankingRefresher.refreshAll();
    }

    private long userId(String googleSub) {
        return userRepository.findByGoogleSub(googleSub).map(User::getId).orElseThrow();
    }

    // ── 적재 (FR-009) ──────────────────────────────────────────────

    @Test
    @DisplayName("한 실행은 사용자마다 한 행씩, 전부 같은 captured_at으로 남긴다 — 그 값이 배치 식별자다")
    void one_run_writes_one_batch() {
        job.run();

        OffsetDateTime latest = snapshotRepository.findMaxCapturedAt().orElseThrow();
        List<RankingSnapshot> batch = snapshotRepository.findByCapturedAt(latest);

        assertThat(batch).hasSize(3);   // seed penguin1·2·3
        assertThat(batch).extracting(RankingSnapshot::getCapturedAt).containsOnly(latest);
        assertThat(batch).extracting(RankingSnapshot::getRank).containsExactlyInAnyOrder(1, 2, 3);
    }

    @Test
    @DisplayName("확인율이 함께 남는다 — penguin1은 0.6667, 주문 0건인 penguin2는 NULL")
    void snapshot_carries_check_rate() {
        job.run();

        OffsetDateTime latest = snapshotRepository.findMaxCapturedAt().orElseThrow();
        Map<Long, BigDecimal> byUser = snapshotRepository.findByCapturedAt(latest).stream()
                .collect(java.util.HashMap::new,
                        (m, s) -> m.put(s.getUserId(), s.getCheckRate()),
                        java.util.HashMap::putAll);

        assertThat(byUser.get(userId("mock-sub-1"))).isEqualByComparingTo("0.6667");
        assertThat(byUser.get(userId("mock-sub-2")))
                .as("주문 0건은 0%가 아니라 값이 없다")
                .isNull();
    }

    @Test
    @DisplayName("점수는 스냅샷에도 지갑과 같은 값으로 들어간다 — 재계산이 앞에 있다")
    void snapshot_total_matches_the_board() {
        job.run();

        OffsetDateTime latest = snapshotRepository.findMaxCapturedAt().orElseThrow();
        for (RankingSnapshot snapshot : snapshotRepository.findByCapturedAt(latest)) {
            assertThat(rankingBoard.score(snapshot.getUserId()))
                    .contains(snapshot.getTotalAssetKrw());
        }
    }

    // ── 중복 실행 (blue/green) ─────────────────────────────────────

    @Test
    @DisplayName("잠금을 못 잡은 인스턴스는 아무것도 쓰지 않는다 — 같은 정각에 둘이 깨어난다")
    void second_instance_writes_nothing() throws Exception {
        job.run();
        long after1st = snapshotRepository.count();

        // 다른 인스턴스를 흉내 내려면 **다른 세션**이어야 한다. JdbcTemplate으로 락을 잡으면
        // 커넥션이 곧 풀로 돌아가고, 잡이 그 커넥션을 다시 받으면 같은 세션이라 재진입으로 통과한다
        // (실제로 그렇게 한 번 통과해서 이 테스트가 거짓 초록이었다). 커넥션을 붙잡고 있어야 한다.
        try (Connection other = dataSource.getConnection(); Statement st = other.createStatement()) {
            try (ResultSet rs = st.executeQuery("select pg_try_advisory_lock(hashtext('ranking-snapshot'))")) {
                assertThat(rs.next()).isTrue();
                assertThat(rs.getBoolean(1)).as("테스트가 먼저 락을 쥔다").isTrue();
            }

            job.run();

            assertThat(snapshotRepository.count())
                    .as("락을 못 잡았으면 한 행도 늘지 않는다")
                    .isEqualTo(after1st);

            st.execute("select pg_advisory_unlock(hashtext('ranking-snapshot'))");
        }
    }

    @Test
    @DisplayName("잠금이 풀리면 다음 실행은 정상이다 — 건너뛴 것은 그 회차뿐")
    void next_run_proceeds_after_lock_is_released() {
        job.run();
        long after1st = snapshotRepository.count();

        job.run();

        assertThat(snapshotRepository.count())
                .as("xact 락은 커밋과 함께 풀린다")
                .isGreaterThan(after1st);
    }

    // ── 복원 (SC-008) ──────────────────────────────────────────────

    @Test
    @DisplayName("랭킹 저장소가 비면 마지막 스냅샷으로 순위가 복원된다")
    void restores_from_the_latest_snapshot() {
        job.run();
        OffsetDateTime captured = snapshotRepository.findMaxCapturedAt().orElseThrow();
        Map<Long, Long> expected = snapshotRepository.findByCapturedAt(captured).stream()
                .collect(java.util.HashMap::new,
                        (m, s) -> m.put(s.getUserId(), s.getTotalAssetKrw()),
                        java.util.HashMap::putAll);

        redis.delete(RankingBoard.KEY);
        assertThat(rankingBoard.size()).isZero();

        List<RankingOrder.Ranked> restored = rankingService.rankAll();

        assertThat(restored).hasSize(expected.size());
        for (RankingOrder.Ranked r : restored) {
            assertThat(r.totalAssetKrw()).isEqualTo(expected.get(r.userId()));
        }
    }

    @Test
    @DisplayName("현재가까지 사라진 상태에서도 복원된다 — 재계산으로는 불가능한 상황이 복원의 이유다")
    void restores_even_when_prices_are_gone() {
        job.run();

        // FLUSHDB에 준하는 상태: 순위표와 현재가가 함께 사라졌다
        redis.delete(RankingBoard.KEY);
        redis.keys("price:*").forEach(redis::delete);

        List<RankingOrder.Ranked> restored = rankingService.rankAll();

        assertThat(restored).as("스냅샷은 DB에만 의존한다").hasSize(3);
    }

    @Test
    @DisplayName("복원된 갱신 시각은 그 스냅샷 시각이다 — 방금 계산한 것처럼 보이지 않는다")
    void restored_updated_at_is_the_snapshot_time() {
        job.run();
        OffsetDateTime captured = snapshotRepository.findMaxCapturedAt().orElseThrow();

        redis.delete(List.of(RankingBoard.KEY, RankingBoard.KEY_UPDATED_AT));
        rankingService.rankAll();

        assertThat(rankingBoard.updatedAt()).isPresent();
        assertThat(rankingBoard.updatedAt().orElseThrow().getEpochSecond())
                .isEqualTo(captured.toInstant().getEpochSecond());
    }

    @Test
    @DisplayName("복원 뒤 재계산이 최신 값으로 덮는다 — 복원은 임시 조치다")
    void refresh_after_restore_takes_over() {
        job.run();
        redis.delete(RankingBoard.KEY);
        rankingService.rankAll();   // 스냅샷으로 복원

        rankingRefresher.refreshAll();

        assertThat(rankingBoard.size()).isEqualTo(3);
        assertThat(rankingBoard.updatedAt()).isPresent();
    }
}
