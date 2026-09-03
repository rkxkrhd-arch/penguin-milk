import java.security.MessageDigest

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

// R-09: Flyway V1은 specs/001-foundation/schema.sql의 복사본이어야 한다(바이트 동일).
// 컨테이너 빌드 컨텍스트에는 specs/가 없으므로 원본이 보일 때만 검사한다(로컬·CI는 저장소 루트에서 실행).
val verifySchemaSync by tasks.registering {
    group = "verification"
    description = "V1__baseline.sql == specs/001-foundation/schema.sql (SHA-256)"
    val spec = file("../specs/001-foundation/schema.sql")
    val migration = file("src/main/resources/db/migration/V1__baseline.sql")
    inputs.files(spec, migration).optional()
    doLast {
        if (!spec.exists()) {
            logger.warn("verifySchemaSync: ${spec} 없음 — 저장소 밖 빌드로 보고 건너뜀")
            return@doLast
        }
        require(migration.exists()) { "V1__baseline.sql 없음 — specs/001-foundation/schema.sql을 복사하세요" }
        fun sha256(f: File) = MessageDigest.getInstance("SHA-256").digest(f.readBytes())
            .joinToString("") { "%02x".format(it) }
        val a = sha256(spec)
        val b = sha256(migration)
        require(a == b) {
            "V1__baseline.sql이 schema.sql과 다릅니다(spec=$a, v1=$b). " +
                "specs/001-foundation/schema.sql을 backend/src/main/resources/db/migration/V1__baseline.sql로 다시 복사하세요."
        }
    }
}

tasks.named("check") {
    dependsOn(verifySchemaSync)
}
