package com.penguinmilk.backend.company;

import com.tngtech.archunit.core.importer.ImportOption;
import com.tngtech.archunit.junit.AnalyzeClasses;
import com.tngtech.archunit.junit.ArchTest;
import com.tngtech.archunit.lang.ArchRule;
import com.tngtech.archunit.lang.syntax.ArchRuleDefinition;

/**
 * 002 구조 검사(T012) — {@code specs/002-stock-page/plan.md} Structure Decision.
 *
 * <p>둘을 지킨다.
 * <ol>
 *   <li><b>헌법 III이 002 패키지에서도 산다</b> — 001 {@code ConstitutionArchTest}가
 *       {@code com.penguinmilk.backend} 전체에 같은 규칙을 걸어두었지만, 그 범위가 나중에
 *       좁아지면 002는 조용히 보호를 잃는다. 여기서 <b>company 패키지에 한정해 다시</b> 건다.
 *       규칙이 겹치는 것은 낭비가 아니라 보험이다</li>
 *   <li><b>{@code calc/}는 순수 함수만 둔다</b> — 파생 값 계산을 컨트롤러·서비스에서 떼어낸 이유가
 *       DB·스프링 없이 단위 테스트를 먼저 쓰기 위해서다(헌법 IX). 여기에 스프링이나 리포지터리가
 *       스며들면 그 성질이 조용히 죽고, 테스트는 컨테이너를 띄워야 돌아간다</li>
 * </ol>
 *
 * <p>{@code packages}를 001과 같은 {@code com.penguinmilk.backend}로 둔다 — ArchUnit이 클래스
 * 그래프를 {@code (locations, importOptions)}로 캐시하므로 범위를 좁게 쓰면 같은 트리를 두 번
 * 읽어 두 벌을 메모리에 들고 있는다. 규칙의 {@code resideInAPackage} 조건이 대상을 좁히므로
 * 넓은 범위로 가져와도 검사 결과는 같다.
 */
@AnalyzeClasses(packages = "com.penguinmilk.backend", importOptions = ImportOption.DoNotIncludeTests.class)
class CompanyArchTest {

    @ArchTest
    static final ArchRule companyNeverTouchesFxSource = ArchRuleDefinition.noClasses()
            .that().resideInAPackage("..backend.company..")
            .should().dependOnClassesThat().haveFullyQualifiedName("com.penguinmilk.backend.fx.FxRate")
            .orShould().dependOnClassesThat()
            .haveFullyQualifiedName("com.penguinmilk.backend.fx.FxRateRepository")
            .because("헌법 III — 002의 원화 환산은 FxGate 하나만 통과한다. "
                    + "환율 원천(fx_rate)에 직접 닿으면 화면마다 다른 환율이 나올 수 있다");

    @ArchTest
    static final ArchRule calcHasNoFrameworkDependency = ArchRuleDefinition.noClasses()
            .that().resideInAPackage("..company.calc..")
            .should().dependOnClassesThat().resideInAnyPackage(
                    "org.springframework..", "jakarta.persistence..")
            .because("002 plan — calc/는 DB·스프링 없이 단위 테스트가 도는 순수 함수만 둔다(헌법 IX). "
                    + "@Component·@Service 같은 스테레오타입도 여기 걸린다");

    @ArchTest
    static final ArchRule calcDoesNotTouchRepositories = ArchRuleDefinition.noClasses()
            .that().resideInAPackage("..company.calc..")
            .should().dependOnClassesThat().haveSimpleNameEndingWith("Repository")
            .because("002 plan — 조회는 ChartService가 하고 calc/는 값만 받는다. "
                    + "리포지터리가 들어오면 컨테이너 없이 테스트할 수 없다");
}
