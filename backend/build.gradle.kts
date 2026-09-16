
plugins {
    id("org.springframework.boot") version "3.3.4"
    id("io.spring.dependency-management") version "1.1.6"
    java
}

group = "com.penguinmilk"
version = "0.0.1-SNAPSHOT"

java {
    toolchain {
        languageVersion = JavaLanguageVersion.of(21)
    }
}

repositories {
    mavenCentral()
}

extra["testcontainers.version"] = "1.21.3"   // Boot 3.3 기본 1.19.8은 Docker Desktop 29 API와 비호환(400)

configurations.all {
    resolutionStrategy.eachDependency {
        // openapi-diff-core가 구버전 swagger-core를 끌어와 springdoc 2.6(2.2.22 필요)과 충돌 — 상향 고정
        if (requested.group == "io.swagger.core.v3") {
            useVersion("2.2.22")
        }
    }
}

dependencies {
    implementation("org.springframework.boot:spring-boot-starter-web")
    implementation("org.springframework.boot:spring-boot-starter-actuator")
    implementation("org.springframework.boot:spring-boot-starter-validation")
    implementation("org.springframework.boot:spring-boot-starter-security")
    implementation("org.springframework.boot:spring-boot-starter-oauth2-client")
    implementation("org.springframework.boot:spring-boot-starter-data-jpa")
    implementation("org.springframework.boot:spring-boot-starter-data-redis")
    implementation("org.springframework.session:spring-session-data-redis")
    // 003: order.placed 프로듀서. classpath에만 — core 프로파일은 NoOpOrderPlacedProducer로 기동
    // (penguin.events.enabled 미설정/false). Kafka 기동 의존 없음(헌법 추가 제약, research.md R-10).
    implementation("org.springframework.kafka:spring-kafka")
    // 011: 시세 전송. 상위 메시징 프로토콜(STOMP)은 쓰지 않는다 — 그 라우팅이 프로토콜 안에서만
    // 돌아 자산 SSE와 팬아웃이 갈리기 때문이다(research.md R6). 이 스타터에서 쓰는 것은 핸들러와
    // 핸드셰이크뿐이고, 구독 규약은 `contracts/README.md §①`이 정한 JSON 세 가지다.
    implementation("org.springframework.boot:spring-boot-starter-websocket")
    implementation("org.flywaydb:flyway-core")
    implementation("org.flywaydb:flyway-database-postgresql")
    runtimeOnly("org.postgresql:postgresql")
    implementation("org.springdoc:springdoc-openapi-starter-webmvc-ui:2.6.0")
    implementation("io.micrometer:micrometer-registry-prometheus")
    implementation("net.logstash.logback:logstash-logback-encoder:8.0")

    testImplementation("org.springframework.boot:spring-boot-starter-test")
    testImplementation("org.springframework.security:spring-security-test")
    testImplementation("org.springframework.boot:spring-boot-testcontainers")
    testImplementation("org.testcontainers:postgresql")
    testImplementation("org.testcontainers:junit-jupiter")
    testImplementation("com.tngtech.archunit:archunit-junit5:1.3.0")
    // openapi-diff 2.0.1은 계약의 oneOf null 타입 참조에서 NPE — 경로·메서드 검증은 parser로 직접 한다(T030)
    testImplementation("io.swagger.parser.v3:swagger-parser:2.1.22") {
        // javax 계열 swagger-core가 springdoc의 jakarta 계열과 같은 패키지로 충돌 — jakarta 쪽만 남긴다
        exclude(group = "io.swagger.core.v3", module = "swagger-core")
        exclude(group = "io.swagger.core.v3", module = "swagger-models")
        exclude(group = "io.swagger.core.v3", module = "swagger-annotations")
    }
}

tasks.withType<Test> {
    useJUnitPlatform()
    // Docker Engine 29+는 버전 접두사 없는 API 호출을 거부한다 — docker-java 프로브가 /vX.Y를 쓰게 고정
    systemProperty("api.version", "1.44")
}

// backend/Dockerfile이 `COPY src` **앞에서** 부르는 태스크다(S15P21E103-195). 의존성만 받는
// 레이어를 소스보다 위에 만들어, 자바 파일만 바뀐 재빌드가 의존성을 다시 받지 않게 한다.
//
// 왜 기존 태스크로는 안 되는가 — 2026-09-09 pm 실측(gradle:8.10.2-jdk21, 빈 캐시):
//   `bootJar`(소스 있음)      jar 154개 · 152초 · 캐시 340MB   ← 받아야 하는 전체
//   `dependencies`(소스 없음) jar  20개 ·  99초 · 캐시 234MB   ← 메타데이터만 해결한다
//   `bootJar`(소스 없음)      jar 154개 · 117초 · **rc=1**     ← 다 받은 뒤 메인 클래스에서 실패
// 즉 `dependencies`는 아티팩트를 받지 않고, `bootJar`는 소스 없이 성공할 수 없다.
//
// 그래서 bootJar가 실제로 쓰는 두 설정만 직접 해결한다. `resolve()`가 파일을 요구하므로
// 메타데이터가 아니라 아티팩트 jar이 내려온다. 테스트 설정은 넣지 않는다 — 이미지는
// `bootJar`만 돌리고 테스트는 Jenkins 워크스페이스에서 `gradlew check`가 맡는다.
tasks.register("resolveCiDependencies") {
    description = "bootJar에 필요한 의존성 아티팩트를 미리 내려받는다 (CI 이미지 레이어 전용)"
    doLast {
        listOf("compileClasspath", "runtimeClasspath").forEach { name ->
            configurations.getByName(name).resolve()
        }
    }
}

// R-09(schema.sql이 물리 스키마의 진실)는 SchemaSyncIT가 지킨다.
//
// 종전에는 이 자리에 verifySchemaSync가 있었고 schema.sql과 V1__baseline.sql의 SHA-256
// 완전 일치를 요구했다. V1 하나만 있을 때는 정확한 규칙이었지만 V2를 받을 자리가 없었다 —
// schema.sql을 고치면 SHA가 깨지고, V1을 고쳐 맞추면 이미 적용된 DB가 Flyway checksum
// 오류로 기동에 실패한다(S15P21E103-123).
//
// 대신 SchemaSyncIT가 빈 DB 두 개에 마이그레이션 전부와 schema.sql을 각각 적용하고 결과
// 스키마를 pg_dump로 비교한다. SHA 비교보다 강하다 — "V1이 복사본인가"가 아니라
// "마이그레이션을 다 돌리면 진짜 그 스키마가 되는가"를 본다.
//
// 스키마 변경 절차는 src/main/resources/db/migration/README.md에 있다.
