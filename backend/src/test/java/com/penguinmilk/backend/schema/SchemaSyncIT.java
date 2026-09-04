package com.penguinmilk.backend.schema;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.Statement;
import java.util.List;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.flywaydb.core.Flyway;
import org.testcontainers.containers.PostgreSQLContainer;

/**
 * 헌법 R-09 — <b>{@code schema.sql}이 물리 스키마의 진실인지</b> 확인한다
 * ({@code S15P21E103-123}).
 *
 * <h4>왜 SHA 비교를 대체했는가</h4>
 * 종전 검사({@code build.gradle.kts}의 {@code verifySchemaSync})는 {@code schema.sql}과
 * {@code V1__baseline.sql}의 SHA-256 완전 일치를 요구했다. V1 하나만 있을 때는 정확한 규칙이었지만
 * <b>V2를 받을 자리가 없었다.</b>
 *
 * <pre>
 *   스키마를 바꾸려면  → schema.sql을 고쳐야 하고 (R-09: schema.sql이 단일 진실)
 *   schema.sql을 고치면 → SHA가 달라져 검사가 실패하고
 *   그래서 V1도 고치면  → 이미 적용된 마이그레이션이라 Flyway checksum 오류로 기존 DB가 기동 실패
 * </pre>
 *
 * <p>006이 이 벽에 처음 닿았다({@code research.md} R-06 — {@code topic.title} trigram 인덱스를
 * 넣으려다 절차가 막혔다). 006은 규모 계산으로 우회했지만 다음 스펙은 그러지 못한다.
 *
 * <h4>대신 무엇을 보는가</h4>
 * 빈 DB 두 개에 각각 <b>마이그레이션 전부</b>와 <b>{@code schema.sql}</b>을 적용하고, 그 결과
 * 스키마를 {@code pg_dump}로 떠서 비교한다. 같으면 R-09가 지켜진 것이다.
 *
 * <p>SHA 비교보다 <b>강한</b> 검사다. 종전 검사는 "V1이 복사본인가"만 봤고, 이 검사는
 * "마이그레이션을 다 돌리면 진짜 그 스키마가 되는가"를 본다. 주석과 공백은 무시하므로
 * {@code schema.sql}의 설명을 고치는 것만으로 빌드가 깨지지도 않는다.
 *
 * <h4>V1은 동결이다</h4>
 * 앞으로 {@code V1__baseline.sql}을 편집하지 않는다. 스키마를 바꿀 때는 {@code schema.sql}을
 * 고치고 {@code Vn}을 새로 추가한다. 절차는 {@code db/migration/README.md}에 있다.
 *
 * <p>동결 사실을 V1 파일 안 주석으로 적지 않는 이유: <b>Flyway checksum이 파일 내용으로 계산되므로
 * 주석 한 줄만 넣어도 이미 적용된 DB가 기동에 실패한다.</b> 그래서 문서에만 남긴다.
 *
 * <h4>컨텍스트를 띄우지 않는다</h4>
 * Spring 컨텍스트도 seed도 쓰지 않는다. 이 테스트가 보는 것은 "빈 DB에 무엇을 적용하면 어떤
 * 스키마가 되는가"이고, seed 데이터나 애플리케이션 설정이 끼면 그 질문이 흐려진다. 컨텍스트를
 * 하나 더 만들지 않으므로 커넥션 풀 총량도 늘지 않는다({@code PostgresRedisContainers} 주석 참고).
 */
class SchemaSyncIT {

    /** 마이그레이션을 전부 적용한 DB. */
    private static final String MIGRATED = "migrated";

    /** {@code schema.sql}을 그대로 적용한 DB. */
    private static final String DECLARED = "declared";

    /** {@code schema.sql}이 앞서 나가고 {@code Vn}이 아직 없는 상태를 모사한 DB. */
    private static final String DRIFTED = "drifted";

    private static final File SPEC = new File("../specs/001-foundation/schema.sql");

    private static PostgreSQLContainer<?> postgres;

    /**
     * 컨테이너 하나에 DB 세 개를 만든다. {@code pg_dump} 출력에는 DB 이름이 주석으로만 들어가고
     * 정규화가 주석을 걷어내므로, DB가 달라도 같은 스키마면 덤프가 글자까지 같다.
     */
    @BeforeAll
    static void prepareDatabases() throws Exception {
        // 컨테이너 빌드 컨텍스트에는 specs/가 없다. 종전 검사도 같은 이유로 건너뛰었다.
        assumeTrue(SPEC.exists(), "specs/001-foundation/schema.sql 없음 — 저장소 밖 빌드로 보고 건너뜀");

        postgres = new PostgreSQLContainer<>("postgres:16.15");
        postgres.start();

        for (String database : List.of(MIGRATED, DECLARED, DRIFTED)) {
            execute(postgres.getDatabaseName(), "create database " + database);
        }

        Flyway.configure()
                .dataSource(urlOf(MIGRATED), postgres.getUsername(), postgres.getPassword())
                .locations("classpath:db/migration")
                .load()
                .migrate();

        String declaredSchema = Files.readString(SPEC.toPath(), StandardCharsets.UTF_8);
        execute(DECLARED, declaredSchema);
        execute(DRIFTED, declaredSchema);

        // 006 R-06이 넣으려다 만 인덱스를 여기서만 만든다. 스키마 차이를 하나 심어 두는 것이고
        // 실제 스키마는 건드리지 않는다.
        execute(DRIFTED, "create index idx_probe_topic_title_trgm on topic using gin (title gin_trgm_ops)");
    }

    @AfterAll
    static void stopContainer() {
        if (postgres != null) {
            postgres.stop();
        }
    }

    /**
     * R-09의 본문이다. 이 단언이 깨졌다면 {@code schema.sql}과 마이그레이션이 갈린 것이고,
     * <b>배포 DB가 스펙과 다른 모양</b>이라는 뜻이다.
     *
     * <p>고치는 방향은 하나뿐이다. {@code schema.sql}을 진실로 두고 부족한 {@code Vn}을 더한다.
     * {@code V1}을 고쳐 맞추면 이미 적용된 DB가 기동에 실패한다.
     */
    @Test
    @DisplayName("마이그레이션을 다 돌리면 schema.sql이 선언한 스키마가 된다")
    void migrationsProduceTheSchemaTheSpecDeclares() throws Exception {
        assertThat(dump(MIGRATED))
                .as("두 스키마가 갈렸다. schema.sql을 진실로 두고 Vn을 추가해 맞춘다 — "
                        + "V1을 고치면 이미 적용된 DB가 Flyway checksum 오류로 기동에 실패한다")
                .containsExactlyElementsOf(dump(DECLARED));
    }

    /**
     * <b>이 비교에 이빨이 있는지</b> 확인한다.
     *
     * <p>위 단언이 늘 통과하는 종류의 것이면 아무 회귀도 못 잡는다. 그래서 마이그레이션이
     * 한 걸음 뒤처진 상황을 실제로 만들어 두고, 비교가 그 차이를 잡아내는지 본다. 심어 둔 것은
     * 인덱스 하나이며, 스키마 변경 가운데 가장 눈에 안 띄는 종류다.
     */
    @Test
    @DisplayName("Vn이 빠지면 비교가 그것을 잡아낸다")
    void theComparisonCatchesAMigrationThatFellBehind() throws Exception {
        assertThat(dump(DRIFTED))
                .as("인덱스 하나가 더 있는 스키마인데도 같다고 나오면 이 비교는 아무것도 지키지 못한다")
                .isNotEqualTo(dump(MIGRATED));
    }

    // 도우미

    /**
     * {@code pg_dump}로 스키마만 떠서 <b>비교할 수 있는 형태</b>로 만든다.
     *
     * <p>{@code flyway_schema_history}는 제외한다. Flyway가 자기 이력을 담으려고 만드는 표이므로
     * {@code schema.sql} 쪽에는 없고, 그것 때문에 비교가 항상 실패한다.
     *
     * <p>소유자와 권한도 뺀다. 두 DB의 소유자는 같지만 덤프에 그 줄이 들어가면 비교가 스키마가
     * 아닌 것까지 보게 된다.
     *
     * <p>덤프 맨 앞과 맨 뒤에 붙는 psql 메타 명령 두 줄(restrict·unrestrict)도 뺀다. 요즘
     * {@code pg_dump}는 덤프를 psql로 되먹일 때 메타 명령이 섞여 드는 것을 막으려고 그 두 줄을
     * 넣는데, <b>줄마다 무작위 토큰이 들어가서</b> 같은 스키마를 두 번 떠도 글자가 달라진다.
     *
     * <p>이름을 주석에 백슬래시째로 적지 않는다. 자바는 <b>주석 안에서도</b> 백슬래시 뒤의
     * {@code u}를 유니코드 이스케이프로 읽어서 컴파일이 깨진다.
     *
     * @return 주석과 빈 줄을 걷어낸 줄 목록. 줄 목록으로 돌려주면 단언이 실패할 때 AssertJ가
     *     <b>몇 번째 줄이 어떻게 다른지</b> 보여 준다 — 280줄짜리 문자열 두 개를 비교하면
     *     그 메시지를 사람이 읽을 수 없다
     */
    private static List<String> dump(String database) throws Exception {
        String command = "PGPASSWORD='" + postgres.getPassword() + "' pg_dump"
                + " --schema-only --no-owner --no-privileges"
                + " --exclude-table=flyway_schema_history"
                + " -U " + postgres.getUsername() + " " + database;
        var result = postgres.execInContainer("sh", "-c", command);
        if (result.getExitCode() != 0) {
            throw new IllegalStateException("pg_dump 실패(" + database + "): " + result.getStderr());
        }
        return result.getStdout().lines()
                .map(String::stripTrailing)
                .filter(line -> !line.isBlank())
                .filter(line -> !line.startsWith("--"))
                .filter(line -> !line.startsWith("\\restrict")
                        && !line.startsWith("\\unrestrict"))
                .toList();
    }

    /**
     * 여러 문장을 한 번에 실행한다. {@code schema.sql}에는 함수 정의({@code $$ … $$})가 없으므로
     * 세미콜론으로 이어진 문장을 드라이버가 그대로 처리한다.
     */
    private static void execute(String database, String sql) throws Exception {
        try (Connection connection = DriverManager.getConnection(
                urlOf(database), postgres.getUsername(), postgres.getPassword());
                Statement statement = connection.createStatement()) {
            statement.execute(sql);
        }
    }

    /** {@code getJdbcUrl()}은 기본 DB를 가리키므로 이름만 바꿔 조립한다. */
    private static String urlOf(String database) {
        return "jdbc:postgresql://" + postgres.getHost() + ":" + postgres.getFirstMappedPort()
                + "/" + database;
    }
}
