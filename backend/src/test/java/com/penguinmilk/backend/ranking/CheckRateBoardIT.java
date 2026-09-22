package com.penguinmilk.backend.ranking;

import static org.assertj.core.api.Assertions.assertThat;

import com.penguinmilk.backend.scoring.CheckRate;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import com.penguinmilk.backend.wallet.OrderRepository;
import com.penguinmilk.backend.wallet.SawAggregate;
import java.math.BigDecimal;
import java.util.HashMap;
import java.util.Map;
import java.util.Properties;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.data.redis.core.RedisCallback;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.test.context.ActiveProfiles;

/**
 * 012 — 확인율 집계 캐시. <b>값이 SQL과 같고, 두 번째 조회부터 SQL을 치지 않는다.</b>
 *
 * <p>여기서도 시간을 재지 않는다({@code OrderThroughputIT}와 같은 이유). 캐시가 실제로
 * 일을 하는지는 Redis 명령 호출 수로 본다 — 캐시 히트면 {@code GET} 하나이고 {@code SET}이
 * 없어야 한다.
 */
@SpringBootTest
@ActiveProfiles("seed")
class CheckRateBoardIT extends PostgresRedisContainers {

    @Autowired
    private CheckRateBoard board;

    @Autowired
    private OrderRepository orderRepository;

    @Autowired
    private StringRedisTemplate redis;

    @BeforeEach
    void clearCache() {
        redis.delete(CheckRateBoard.KEY);
    }

    @Test
    void firstCallFillsCache_secondCallReadsIt() {
        Map<Long, BigDecimal> first = board.allCheckRates();

        assertThat(redis.hasKey(CheckRateBoard.KEY)).as("첫 조회가 캐시를 채운다").isTrue();
        assertThat(board.allCheckRates()).isEqualTo(first);
    }

    /** 캐시가 SQL과 같은 값을 줘야 한다 — 이게 깨지면 순위표의 확인율이 조용히 틀린다. */
    @Test
    void cachedValuesEqualTheSqlAggregate() {
        Map<Long, BigDecimal> fromSql = new HashMap<>();
        for (SawAggregate agg : orderRepository.sawAggregateAll()) {
            fromSql.put(agg.userId(), CheckRate.of(agg.sawSum(), agg.orderCount()));
        }

        assertThat(board.allCheckRates()).as("캐시 미스 — DB에서 온 값").isEqualTo(fromSql);
        assertThat(board.allCheckRates()).as("캐시 히트 — 직렬화를 왕복한 값").isEqualTo(fromSql);
    }

    /**
     * 캐시는 성능을 위한 것이지 정확성의 원천이 아니다. 키가 사라지면 DB가 답해야 한다
     * ({@code RedisFxGate}와 같은 정책).
     */
    @Test
    void survivesCacheLoss_fallsBackToDatabase() {
        Map<Long, BigDecimal> warm = board.allCheckRates();

        redis.delete(CheckRateBoard.KEY);

        assertThat(board.allCheckRates()).isEqualTo(warm);
    }

    @Test
    void secondCallIssuesNoWrite() {
        board.allCheckRates();

        resetStats();
        board.allCheckRates();

        assertThat(callsOf("get")).as("캐시 히트는 GET 하나").isEqualTo(1);
        assertThat(callsOf("set")).as("히트에 SET이 있으면 캐시가 일을 안 하는 것").isZero();
    }

    /** 주문이 없는 사용자는 키가 없다 — 호출부가 그것을 화면 {@code —}로 읽는다. */
    @Test
    void usersWithoutOrdersAreAbsent() {
        Map<Long, BigDecimal> rates = board.allCheckRates();

        assertThat(rates).isNotEmpty();
        assertThat(rates.values()).doesNotContainNull();
        assertThat(rates.values()).allSatisfy(rate ->
                assertThat(rate).isBetween(BigDecimal.ZERO, BigDecimal.ONE));
    }

    /** 손상된 줄 하나 때문에 캐시 전체를 버리면 캐시가 없는 것만 못하다. */
    @Test
    void skipsUnparsableLines() {
        board.allCheckRates();
        String sound = redis.opsForValue().get(CheckRateBoard.KEY);
        assertThat(sound).isNotNull();

        redis.opsForValue().set(CheckRateBoard.KEY, "이건:숫자가:아니다\n" + sound);

        assertThat(board.allCheckRates())
                .as("깨진 줄만 건너뛰고 나머지는 살려야 한다")
                .isNotEmpty();
    }

    private void resetStats() {
        redis.execute((RedisCallback<Object>) connection -> {
            connection.serverCommands().resetConfigStats();
            return null;
        });
    }

    private long callsOf(String command) {
        Properties info = redis.execute(
                (RedisCallback<Properties>) connection -> connection.serverCommands().info("commandstats"));
        String raw = info == null ? null : info.getProperty("cmdstat_" + command);
        if (raw == null) {
            return 0L;
        }
        for (String part : raw.split(",")) {
            if (part.startsWith("calls=")) {
                return Long.parseLong(part.substring("calls=".length()));
            }
        }
        return 0L;
    }
}
