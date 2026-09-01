package com.penguinmilk.backend.arch;

import com.tngtech.archunit.core.importer.ImportOption;
import com.tngtech.archunit.junit.AnalyzeClasses;
import com.tngtech.archunit.junit.ArchTest;
import com.tngtech.archunit.lang.ArchRule;
import com.tngtech.archunit.lang.syntax.ArchRuleDefinition;

/**
 * 헌법 검사(T031, ArchUnit) — 위반 시 빌드 실패.
 * III 환율 단일 통과: fx_rate 테이블(FxRate·FxRateRepository) 접근은 fx 패키지만. 다른 코드는 FxGate 인터페이스만 본다.
 * VI 리포지토리 계층: EntityManager·JdbcTemplate·RedisTemplate 직접 사용은 fx·quote·리포지토리·SeedRunner만.
 * 컨트롤러는 리포지토리를 직접 주입받지 않는다(서비스 경유).
 */
@AnalyzeClasses(packages = "com.penguinmilk.backend", importOptions = ImportOption.DoNotIncludeTests.class)
class ConstitutionArchTest {

    @ArchTest
    static final ArchRule fxTableAccessOnlyInFxPackage = ArchRuleDefinition.classes()
            .that().haveFullyQualifiedName("com.penguinmilk.backend.fx.FxRate")
            .or().haveFullyQualifiedName("com.penguinmilk.backend.fx.FxRateRepository")
            .should().onlyHaveDependentClassesThat().resideInAPackage("com.penguinmilk.backend.fx")
            .because("헌법 III — 환율 원천(fx_rate) 접근은 fx 패키지 안에서만, 밖에서는 FxGate만 호출한다");

    @ArchTest
    static final ArchRule lowLevelDataAccessOnlyInAllowedPlaces = ArchRuleDefinition.noClasses()
            .that().resideOutsideOfPackages("com.penguinmilk.backend.fx", "com.penguinmilk.backend.quote",
                    "com.penguinmilk.backend.ranking")
            .and().doNotHaveSimpleName("SeedRunner")
            .should().dependOnClassesThat().haveNameMatching(
                    ".*(jakarta\\.persistence\\.EntityManager|JdbcTemplate|RedisTemplate|StringRedisTemplate).*")
            .because("헌법 VI — DB·Redis 저수준 접근은 리포지토리 계층과 fx·quote·ranking·SeedRunner에만 둔다. "
                    + "Redis 키마다 소유자가 하나다: fx:*는 fx, price:*는 quote, ranking:live는 ranking");

    @ArchTest
    static final ArchRule controllersDoNotInjectRepositories = ArchRuleDefinition.noClasses()
            .that().haveSimpleNameEndingWith("Controller")
            .should().dependOnClassesThat().haveSimpleNameEndingWith("Repository")
            .because("헌법 VI — 컨트롤러는 서비스 경유로만 데이터에 접근한다");

    @ArchTest
    static final ArchRule fxGateImplementationsStayInFxPackage = ArchRuleDefinition.classes()
            .that().implement("com.penguinmilk.backend.fx.FxGate")
            .should().resideInAPackage("com.penguinmilk.backend.fx")
            .because("헌법 III — 게이트 구현(캐시·폴백)은 fx 패키지 하나에 모인다");
}
