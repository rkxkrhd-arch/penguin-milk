package com.penguinmilk.backend.support;

import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.PostgreSQLContainer;

/**
 * Testcontainers 공용 베이스(T032) — postgres 16.15 · redis 7.4.11 싱글턴 컨테이너.
 * Flyway가 V1(= schema.sql) + ../seed(R__ 목 데이터)를 적용한다 — 통합 테스트 픽스처 = seed 데이터.
 *
 * <p><b>커넥션 풀을 좁게 잡는다</b>(2026-09-02). 컨테이너는 하나인데 Spring 컨텍스트는 여럿이다 —
 * {@code @SpyBean}·{@code @TestConfiguration}·다른 프로퍼티가 하나라도 다르면 컨텍스트가 갈리고,
 * 갈릴 때마다 <b>Hikari 풀이 기본 10커넥션</b>을 더 잡는다. 컨텍스트 10개면 그대로 100이고
 * postgres 기본 {@code max_connections}가 100이라, <b>테스트를 하나 더 추가하는 순간</b>
 * 그 컨텍스트의 Flyway가 커넥션을 못 얻어 통째로 죽는다. 실제로 그렇게 터졌다
 * ({@code WithdrawCascadeIT} 7건이 {@code FlywaySqlException → PSQLException}으로 실패).
 *
 * <p>테스트는 컨텍스트 안에서 순차로 도니 풀이 클 이유가 없다. 4면 충분하고, 컨텍스트가
 * 20개로 늘어도 80이라 여유가 있다. 동시 경합을 스레드로 태우는 테스트가 생기면 그때 이 수를 올린다.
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
        // 컨텍스트 수 × 풀 크기가 postgres max_connections(100)를 넘지 않게 — 위 주석 참고
        registry.add("spring.datasource.hikari.maximum-pool-size", () -> 4);
        registry.add("spring.datasource.hikari.minimum-idle", () -> 1);
    }
}
