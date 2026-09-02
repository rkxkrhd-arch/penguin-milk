package com.penguinmilk.backend.support;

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
}
