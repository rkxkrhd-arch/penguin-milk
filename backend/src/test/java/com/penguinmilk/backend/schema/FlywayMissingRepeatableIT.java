package com.penguinmilk.backend.schema;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.exception.FlywayValidateException;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.testcontainers.containers.PostgreSQLContainer;

/**
 * {@code S15P21E103-172} — <b>적용 기록은 있는데 파일이 없는 마이그레이션이 기동을 막지
 * 않는지</b> 확인한다.
 *
 * <h4>왜 이 테스트가 생겼는가</h4>
 * 목 seed({@code seed/R__001}~{@code R__006})가 pm에 한 번 적용된 뒤 그 기록이
 * {@code flyway_schema_history}에 남았다. 그 뒤 서버에서 {@code seed} 프로파일을 걷어내자
 * (같은 이슈의 앞선 MR) 여섯 개가 파일 없는 상태가 되어 Flyway 검증이 <b>백엔드 기동을
 * 막았다.</b>
 *
 * <pre>
 *   Validate failed: Migrations have failed validation
 *   Detected applied migration not resolved locally: 001 company.
 *   ... (여섯 개)
 * </pre>
 *
 * 배포가 그 자리에서 죽었다. 고침은 {@code application.yml}의
 * {@code spring.flyway.ignore-migration-patterns: "*:missing"} 한 줄이고, 이 테스트가 그
 * 한 줄이 실제로 그 상황을 통과시키는지 본다.
 *
 * <h4>왜 타입을 좁히지 않는가</h4>
 * {@code repeatable:missing}으로 좁히는 것이 정확하지만 <b>커뮤니티 에디션에서 불가능하다.</b>
 * {@code ValidatePattern}이 타입에 {@code repeatable}·{@code versioned}를 받으면
 * {@code FlywayRedgateEditionRequiredException}을 던진다(flyway-core 10.10.0). 아래
 * {@link #narrowingTheTypeNeedsThePaidEdition}이 그 사실을 고정한다 — 다음 사람이 "왜 이걸
 * 안 좁혔지" 하고 고쳤다가 기동이 깨지는 것을 막는다.
 *
 * <h4>{@code *}로 넓어진 구멍은 어디서 막는가</h4>
 * 버전 마이그레이션이 사라진 경우도 함께 관용된다. 그쪽은 {@link SchemaSyncIT}가 막는다 —
 * 빈 DB에 마이그레이션을 다 돌린 결과와 {@code schema.sql}을 비교하므로 {@code V1}이
 * 지워지면 거기서 먼저 깨진다.
 *
 * <h4>컨텍스트를 띄우지 않는다</h4>
 * {@link SchemaSyncIT}와 같은 이유다. 보는 것이 "이 Flyway 설정이 이 DB 상태를
 * 통과시키는가"이고, Spring 설정이나 seed가 끼면 그 질문이 흐려진다.
 */
class FlywayMissingRepeatableIT {

    /** {@code application.yml}이 쓰는 값. 그쪽을 고치면 이 상수도 함께 고쳐야 한다. */
    private static final String IGNORE_PATTERN = "*:missing";

    private static final File SPEC = new File("../specs/001-foundation/schema.sql");

    private static PostgreSQLContainer<?> postgres;

    @BeforeAll
    static void startContainer() {
        // SchemaSyncIT와 같은 이유로 저장소 밖 빌드에서는 건너뛴다.
        assumeTrue(SPEC.exists(), "저장소 밖 빌드로 보고 건너뜀");
        postgres = new PostgreSQLContainer<>("postgres:16.15");
        postgres.start();
    }

    @AfterAll
    static void stopContainer() {
        if (postgres != null) {
            postgres.stop();
        }
    }

    /**
     * pm에서 실제로 일어난 순서를 그대로 재현한다.
     *
     * <p>① seed가 있는 상태로 적용 → ② seed 위치를 걷어냄 → ③ 다시 기동. ③에서 죽었다.
     *
     * @param seedDir 목 seed 자리. {@code R__}로 시작하는 파일 하나를 두었다가 위치에서
     *     빼면 "적용 기록은 있는데 파일이 없는" 상태가 된다
     */
    @Test
    @DisplayName("적용 기록만 남은 반복 마이그레이션이 있어도 기동한다")
    void aRepeatableMigrationThatLostItsFileDoesNotBlockStartup(@TempDir Path seedDir)
            throws Exception {
        String database = createDatabase("with_seed_then_without");
        Path seedFile = writeSeedFile(seedDir);

        // ① seed 위치를 포함해 적용한다 — pm이 seed 프로파일로 돌던 상태다.
        flyway(database, seedDir).migrate();

        // ② 파일을 지운다. 서버에서 seed 프로파일을 걷어낸 것과 Flyway에게는 같은 상태다
        //    (그 위치를 더 이상 보지 않으므로 파일이 없는 것과 구별되지 않는다).
        Files.delete(seedFile);

        // ③ seed 없이 다시 돈다. 이 호출이 pm에서 죽었다.
        assertThat(flyway(database).migrate().success)
                .as("이 단언이 깨졌다면 배포가 다시 같은 자리에서 죽는다")
                .isTrue();
    }

    /**
     * <b>고침에 실효성이 있는지</b> 확인한다. 설정을 빼면 실제로 막히는지 본다.
     *
     * <p>이 단언이 없으면 위 테스트는 "원래 통과하는 것"을 재고 있을 수도 있다. 실제로
     * Flyway의 기본값이 검증을 켜는 것이므로 빠지면 실패해야 한다.
     */
    @Test
    @DisplayName("설정을 빼면 그 상태가 기동을 막는다")
    void withoutTheSettingTheSameStateBlocksStartup(@TempDir Path seedDir) throws Exception {
        String database = createDatabase("without_the_setting");
        Path seedFile = writeSeedFile(seedDir);

        flyway(database, seedDir).migrate();
        Files.delete(seedFile);

        assertThatThrownBy(() -> Flyway.configure()
                        .dataSource(urlOf(database), postgres.getUsername(), postgres.getPassword())
                        .locations("classpath:db/migration")
                        .load()
                        .migrate())
                .isInstanceOf(FlywayValidateException.class)
                .hasMessageContaining("not resolved locally");
    }

    /**
     * <b>타입을 좁히면 죽는다.</b> {@code repeatable:missing}이 정확한 표현인데 커뮤니티
     * 에디션이 받지 않는다.
     *
     * <p>이 단언은 회귀 방지가 아니라 <b>경고</b>다. 다음 사람이 {@code *}가 넓다고 보고
     * 좁히려 할 때 이 테스트가 먼저 실패해 이유를 알려 준다. 유료 에디션으로 옮기면 이
     * 테스트가 실패하고, 그때는 {@code application.yml}과 함께 좁히면 된다.
     */
    @Test
    @DisplayName("repeatable로 좁히는 것은 유료 에디션이 필요하다")
    void narrowingTheTypeNeedsThePaidEdition(@TempDir Path seedDir) throws Exception {
        String database = createDatabase("narrow_pattern");
        Path seedFile = writeSeedFile(seedDir);
        flyway(database, seedDir).migrate();
        Files.delete(seedFile);

        // `.load()`가 아니라 `.migrate()`에서 터진다 — 패턴은 검증이 실제로 돌 때 파싱된다.
        // 처음에 `.load()`만 부르고 예외를 기다렸다가 이 테스트가 실패해서 알았다.
        assertThatThrownBy(() -> Flyway.configure()
                        .dataSource(urlOf(database), postgres.getUsername(), postgres.getPassword())
                        .locations("classpath:db/migration")
                        .ignoreMigrationPatterns("repeatable:missing")
                        .load()
                        .migrate())
                .as("이 예외가 사라졌다면 에디션이 바뀐 것이다. application.yml도 좁힐 수 있다")
                .hasMessageContaining("not supported by OSS Edition");
    }

    // 도우미

    /** {@code application.yml}과 같은 설정. {@code extra}가 있으면 seed 위치를 더한다. */
    private static Flyway flyway(String database, Path... extra) {
        String[] locations = new String[1 + extra.length];
        locations[0] = "classpath:db/migration";
        for (int i = 0; i < extra.length; i++) {
            locations[i + 1] = "filesystem:" + extra[i].toAbsolutePath();
        }
        return Flyway.configure()
                .dataSource(urlOf(database), postgres.getUsername(), postgres.getPassword())
                .locations(locations)
                .ignoreMigrationPatterns(IGNORE_PATTERN)
                .load();
    }

    /**
     * 목 seed 자리에 반복 마이그레이션 하나를 둔다.
     *
     * <p>내용은 스키마를 건드리지 않는 것으로 고른다. 이 테스트가 보는 것은 <b>검증 통과
     * 여부</b>이고, 표를 만들거나 지우면 그 질문에 잡음이 섞인다.
     */
    private static Path writeSeedFile(Path seedDir) throws Exception {
        Path file = seedDir.resolve("R__001_mock.sql");
        Files.writeString(file, "SELECT 1;\n", StandardCharsets.UTF_8);
        return file;
    }

    private static String createDatabase(String name) throws Exception {
        try (var connection = java.sql.DriverManager.getConnection(
                        urlOf(postgres.getDatabaseName()),
                        postgres.getUsername(), postgres.getPassword());
                var statement = connection.createStatement()) {
            statement.execute("create database " + name);
        }
        return name;
    }

    private static String urlOf(String database) {
        return "jdbc:postgresql://" + postgres.getHost() + ":" + postgres.getFirstMappedPort()
                + "/" + database;
    }
}
