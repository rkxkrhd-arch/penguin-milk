package com.penguinmilk.backend.support;

import java.util.HashMap;
import java.util.Map;
import java.util.Set;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.PostgreSQLContainer;

/**
 * Testcontainers 공용 베이스(T032) — postgres 16.15 · redis 7.4.11 싱글턴 컨테이너.
 * Flyway가 V1(= schema.sql) + ../seed(R__ 목 데이터)를 적용한다 — 통합 테스트 픽스처 = seed 데이터.
 */
public abstract class PostgresRedisContainers {

    static final PostgreSQLContainer<?> POSTGRES;
    static final GenericContainer<?> REDIS;

    static {
        POSTGRES = new PostgreSQLContainer<>("postgres:16.15");
        REDIS = new GenericContainer<>("redis:7.4.11").withExposedPorts(6379);
        POSTGRES.start();
        REDIS.start();
    }

    @DynamicPropertySource
    static void containerProperties(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        registry.add("spring.datasource.username", POSTGRES::getUsername);
        registry.add("spring.datasource.password", POSTGRES::getPassword);
        registry.add("spring.data.redis.host", REDIS::getHost);
        registry.add("spring.data.redis.port", () -> REDIS.getMappedPort(6379));
        registry.add("spring.flyway.locations", () -> "classpath:db/migration,filesystem:../seed");
        // 004: 컨텍스트가 뜨는 순간 @Scheduled 트리거가 한 번 발화한다. 그러면 seed 주문이
        // 테스트가 보기도 전에 채점돼 `채점 대기`를 단언하는 테스트가 실행 순서를 탄다.
        // 잡의 내용은 메서드를 직접 불러 검증하고, 컨텍스트에서는 아예 돌지 않게 한다(SchedulingConfig).
        registry.add("penguin.scheduling.enabled", () -> "false");
    }

    /**
     * 시세를 흔드는 테스트가 쓴다. Redis 컨테이너는 <b>싱글턴</b>이라 클래스 사이에 상태가 남는다 —
     * {@code price:*}를 지우거나 덮은 뒤 되돌리지 않으면 seed 시세를 단언하는 다른 클래스가
     * 실행 순서에 따라 깨진다(실제로 {@code SeedSmokeIT} 5개가 그렇게 깨졌다).
     */
    protected static Map<String, String> capturePrices(StringRedisTemplate redis) {
        Map<String, String> saved = new HashMap<>();
        Set<String> keys = redis.keys("price:*");
        if (keys != null) {
            for (String key : keys) {
                String value = redis.opsForValue().get(key);
                if (value != null) {
                    saved.put(key, value);
                }
            }
        }
        return saved;
    }

    /** {@link #capturePrices}가 담아 둔 시세로 되돌린다. 그 사이 새로 생긴 키는 지운다. */
    protected static void restorePrices(StringRedisTemplate redis, Map<String, String> saved) {
        Set<String> current = redis.keys("price:*");
        if (current != null) {
            current.stream().filter(k -> !saved.containsKey(k)).forEach(redis::delete);
        }
        if (!saved.isEmpty()) {
            redis.opsForValue().multiSet(saved);
        }
    }
}
