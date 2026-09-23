package com.penguinmilk.backend.company;

import static org.assertj.core.api.Assertions.assertThat;

import com.penguinmilk.backend.support.PostgresRedisContainers;
import java.util.Properties;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.data.redis.core.RedisCallback;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.test.context.ActiveProfiles;

/**
 * 012 — 스크리너 한 화면에 시세 왕복이 하나인지.
 *
 * <p>이 클래스의 docblock이 스스로를 "배칭을 논하는 클래스"라고 부르면서 SQL만 배칭하고
 * 시세는 종목마다 GET을 내고 있었다. 그 회귀를 막는다.
 *
 * <p>시간이 아니라 Redis 명령 호출 수를 단언하는 이유는 {@code QuoteBatchIT}에 적어 두었다.
 */
@SpringBootTest
@ActiveProfiles("seed")
class ScreenerQuoteBatchIT extends PostgresRedisContainers {

    @Autowired
    private ScreenerService screenerService;

    @Autowired
    private StringRedisTemplate redis;

    @Test
    void screen_readsQuotesInOneRoundTrip() {
        resetStats();

        ScreenerService.Screener result = screenerService.screen("semiconductor", "KR", "change");

        assertThat(result.count()).isEqualTo(4);
        assertThat(callsOf("get")).as("종목마다 GET을 내면 안 된다").isZero();
        assertThat(callsOf("mget")).as("MGET 한 번이어야 한다").isEqualTo(1);
    }

    /**
     * 뱃지가 붙는 정렬에서도 시세 왕복은 하나다 — 뱃지는 SQL 두 개를 더 쓸 뿐
     * 시세를 다시 읽지 않는다.
     */
    @Test
    void screen_withBadgeSort_stillOneRoundTrip() {
        resetStats();

        screenerService.screen("semiconductor", "KR", "per");

        assertThat(callsOf("get")).isZero();
        assertThat(callsOf("mget")).isEqualTo(1);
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
