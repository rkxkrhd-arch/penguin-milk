package com.penguinmilk.backend.fx;

import static org.assertj.core.api.Assertions.assertThat;

import com.penguinmilk.backend.common.config.SeedRunner;
import com.penguinmilk.backend.ranking.RankingBoard;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import com.penguinmilk.backend.user.User;
import com.penguinmilk.backend.user.UserRepository;
import com.penguinmilk.backend.wallet.AssetValuationService;
import com.penguinmilk.backend.wallet.Wallet;
import com.penguinmilk.backend.wallet.WalletRepository;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

/**
 * T050 (NF-01, FR-023, SC-002) — <b>이 테스트가 빨간불이면 머지하지 않는다</b>(008 FR-016).
 *
 * <p>지갑 화면이 보여 주는 총 평가자산과 랭킹 점수가 <b>원 단위까지</b> 같아야 한다.
 * 두 값이 어긋나면 "내 자산은 1,000만 원인데 랭킹에는 999만 원"이 되고, 그건 이 서비스에서
 * 가장 신뢰를 깎는 종류의 버그다. 같은 함수(AssetValuationService)·같은 환율 스냅샷을 쓰는지를
 * 실제 랭킹 산출 경로(SeedRunner → ranking:live ZSET)를 태워서 확인한다.
 *
 * <p>seed 프로파일을 켜는 이유가 그것이다 — 지갑 계산과 랭킹 적재를 각각 부르는 게 아니라,
 * 랭킹을 채우는 코드가 실제로 같은 함수를 부르는지 봐야 한다.
 */
@SpringBootTest
@ActiveProfiles("seed")
class Nf01FxConsistencyIT extends PostgresRedisContainers {

    @Autowired
    private SeedRunner seedRunner;

    @Autowired
    private RankingBoard rankingBoard;

    @Autowired
    private AssetValuationService assetValuationService;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private WalletRepository walletRepository;

    @Autowired
    private StringRedisTemplate redis;

    @Autowired
    private JdbcTemplate jdbc;

    private List<Map<String, Object>> originalRates;

    @BeforeEach
    void captureRates() {
        originalRates = jdbc.queryForList("select as_of, rate, source from fx_rate");
    }

    @AfterEach
    void restoreRates() {
        jdbc.update("delete from fx_rate");
        for (Map<String, Object> row : originalRates) {
            jdbc.update("insert into fx_rate (as_of, rate, source) values (?, ?, ?)",
                    row.get("as_of"), row.get("rate"), row.get("source"));
        }
        redis.delete(List.of(FxCacheWarmer.KEY_CURRENT, FxCacheWarmer.KEY_LAST));
    }

    /** 환율을 못 박고 랭킹을 다시 적재한다 — 캐시를 비워야 새 값이 게이트를 통과한다. */
    private void fixRateAndRebuildRanking(String rate) {
        jdbc.update("delete from fx_rate");
        jdbc.update("insert into fx_rate (as_of, rate, source) values (?, ?, 'test')",
                java.sql.Timestamp.from(OffsetDateTime.now().toInstant()), new BigDecimal(rate));
        redis.delete(List.of(FxCacheWarmer.KEY_CURRENT, FxCacheWarmer.KEY_LAST));
        seedRunner.run(null);
    }

    private long walletIdOf(String googleSub) {
        User user = userRepository.findByGoogleSub(googleSub).orElseThrow();
        return walletRepository.findByUserIdAndKind(user.getId(), Wallet.KIND_LIVE).orElseThrow().getId();
    }

    private long rankingScoreOf(String googleSub) {
        User user = userRepository.findByGoogleSub(googleSub).orElseThrow();
        return rankingBoard.score(user.getId())
                .orElseThrow(() -> new AssertionError("ranking:live에 " + googleSub + " 점수가 없다"));
    }

    private long valuationOf(String googleSub) {
        return assetValuationService.valuate(walletIdOf(googleSub)).totalAssetKrw();
    }

    /** penguin1 — NVDA(USD) + 삼성전자(KRW). 환율이 섞인 지갑이라 어긋나기 가장 쉬운 경우다. */
    @Test
    void walletAndRankingAgreeToTheWon() {
        fixRateAndRebuildRanking("1400.0000");

        assertThat(valuationOf("mock-sub-1"))
                .as("지갑 총 평가자산과 랭킹 점수는 원 단위까지 같아야 한다")
                .isEqualTo(rankingScoreOf("mock-sub-1"));
    }

    /** 환율이 바뀌면 두 값이 <b>함께</b> 움직인다 — 한쪽만 갱신되는 것이 NF-01이 막는 사고다. */
    @Test
    void bothMoveTogetherWhenRateChanges() {
        fixRateAndRebuildRanking("1300.0000");
        long walletAtLow = valuationOf("mock-sub-1");
        long rankingAtLow = rankingScoreOf("mock-sub-1");

        fixRateAndRebuildRanking("1500.0000");
        long walletAtHigh = valuationOf("mock-sub-1");
        long rankingAtHigh = rankingScoreOf("mock-sub-1");

        assertThat(walletAtLow).isEqualTo(rankingAtLow);
        assertThat(walletAtHigh).isEqualTo(rankingAtHigh);
        assertThat(walletAtHigh).as("환율이 오르면 미국 종목 보유분 평가액도 오른다")
                .isGreaterThan(walletAtLow);
    }

    /**
     * 국내 종목만 보유한 지갑은 환율과 무관하다 — penguin3(현대차 10주).
     * seed의 penguin2는 포지션이 아예 없어 같은 성질을 더 강하게 보여 준다.
     */
    @Test
    void domesticOnlyWalletIsUnaffectedByRate() {
        fixRateAndRebuildRanking("1300.0000");
        long domesticAtLow = valuationOf("mock-sub-3");
        long cashOnlyAtLow = valuationOf("mock-sub-2");

        fixRateAndRebuildRanking("1500.0000");

        assertThat(valuationOf("mock-sub-3")).isEqualTo(domesticAtLow);
        assertThat(valuationOf("mock-sub-2")).isEqualTo(cashOnlyAtLow);
        assertThat(rankingScoreOf("mock-sub-3")).isEqualTo(domesticAtLow);
    }
}
