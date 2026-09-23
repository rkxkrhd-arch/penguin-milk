package com.penguinmilk.backend.arch;

import com.tngtech.archunit.core.importer.ImportOption;
import com.tngtech.archunit.junit.AnalyzeClasses;
import com.tngtech.archunit.junit.ArchTest;
import com.tngtech.archunit.lang.ArchRule;
import com.tngtech.archunit.lang.syntax.ArchRuleDefinition;

/**
 * 헌법 검사(T031·T076, ArchUnit) — 위반 시 빌드 실패.
 * III 환율 단일 통과: fx_rate 테이블(FxRate·FxRateRepository) 접근은 fx 패키지만. 다른 코드는 FxGate 인터페이스만 본다.
 * VI 리포지토리 계층: EntityManager·JdbcTemplate·RedisTemplate 직접 사용은 fx·quote·ranking·search·리포지토리·SeedRunner만.
 * 컨트롤러는 리포지토리를 직접 주입받지 않는다(서비스 경유).
 * SC-004 원화 환산 지점: 환율 숫자를 꺼내는 패키지를 넷으로 고정한다.
 *
 * <p>여기서 못 잡는 우회(환율 리터럴·fx 캐시 키 문자열·fx_rate 생 SQL)는 {@link FxSourceScanTest}가 본다 —
 * 전부 리터럴이라 컴파일 후 클래스 참조가 남지 않아 ArchUnit의 사정권 밖이다.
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
                    "com.penguinmilk.backend.ranking", "com.penguinmilk.backend.search")
            .and().doNotHaveSimpleName("SeedRunner")
            .should().dependOnClassesThat().haveNameMatching(
                    ".*(jakarta\\.persistence\\.EntityManager|JdbcTemplate|RedisTemplate|StringRedisTemplate).*")
            .because("헌법 VI — DB·Redis 저수준 접근은 리포지토리 계층과 fx·quote·ranking·search·SeedRunner에만 둔다. "
                    + "Redis 키마다 소유자가 하나다: fx:*는 fx, price:*는 quote, ranking:live·saw:agg는 ranking, "
                    + "search:spiking:*는 search(SpikingKeywordBoard)");

    /**
     * 헌법 IV — <b>서빙 요청 경로에 LLM 호출이 없다</b>(005 T011 · SC-005).
     *
     * <p>토픽 제목·요약은 배치가 미리 만들어 DB에 넣는다. 지금은 {@code topic} 패키지에서
     * 부를 대상이 아예 없지만, <b>"레포트에 한 줄만 더 붙이자"가 온디맨드 생성이 들어오는
     * 지점이다</b>(005 NW-15 NON-GOAL). 그때 리뷰가 아니라 빌드가 막는다.
     *
     * <p>HTTP 클라이언트 자체를 금지한다 — LLM 라이브러리 이름을 나열하면 새 라이브러리가
     * 그물을 빠져나간다. 005는 DB만 읽으므로 밖으로 나갈 일이 없다.
     */
    @ArchTest
    static final ArchRule topicPackageMakesNoOutboundCalls = ArchRuleDefinition.noClasses()
            .that().resideInAPackage("com.penguinmilk.backend.topic..")
            .should().dependOnClassesThat().resideInAnyPackage(
                    "org.springframework.web.client..", "java.net.http..")
            .because("헌법 IV — 서빙 요청 경로에서 LLM(또는 어떤 외부 API도) 호출하지 않는다. "
                    + "토픽 제목·요약은 배치가 미리 만들어 둔 것만 읽는다(005 FR-021·SC-005)");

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

    /**
     * SC-004 — 환율 숫자는 게이트가 준 것이어야 한다. {@code FxQuote}를 <b>직접 만드는</b> 것을 막는다.
     *
     * <p>아래 규칙이 "{@code FxQuote.rate()}는 이 패키지들에서만"이라고 해도, 그 {@code FxQuote}를
     * 아무나 만들 수 있으면 소용이 없다 — {@code new FxQuote(어디선가_읽은_값, …).rate()} 한 줄이면
     * 게이트를 통째로 건너뛴다. 만드는 쪽을 fx 하나로 묶어야 "게이트가 준 값"이라는 말이 성립한다.
     *
     * <p><b>예외 하나 — {@code OrderService}.</b> 지난 주문을 다시 보여줄 때 응답에 싣는 환율은
     * <i>지금</i> 환율이 아니라 <b>그 주문이 체결된 순간의 환율</b>이다({@code orders.fx_rate}에 박제돼
     * 있다). 게이트에 물어보면 오히려 틀린 값이 나온다 — 그 주문의 손익은 체결 환율로 계산됐기
     * 때문이다. 게이트 우회가 아니라 성격이 다른 값이라 예외로 둔다.
     *
     * <p>다만 같은 {@code FxQuote} 타입이 "현재 환율"과 "체결 당시 환율" 두 뜻으로 쓰이는 것은
     * 모델링상 아쉽다. 계약({@code openapi.yaml})이 정한 응답 형태라 여기서 바꾸지 않는다.
     */
    @ArchTest
    static final ArchRule onlyTheGateMintsFxQuotes = ArchRuleDefinition.noClasses()
            .that().resideOutsideOfPackage("com.penguinmilk.backend.fx")
            .and().doNotHaveFullyQualifiedName("com.penguinmilk.backend.order.OrderService")
            .should().callConstructor("com.penguinmilk.backend.fx.FxQuote",
                    "java.math.BigDecimal", "java.time.OffsetDateTime", "boolean")
            .because("SC-004 — 환율 값을 만들어 내는 곳은 게이트 하나다. 밖에서는 받아서 쓰기만 한다");

    /**
     * SC-004 — 원화 환산이 일어나는 <b>패키지</b>를 고정한다.
     *
     * <p>{@code FxGate}를 부르는 것 자체는 자유다. 다만 게이트가 돌려준 {@link
     * com.penguinmilk.backend.fx.FxQuote}에서 <b>환율 숫자를 꺼내는</b> 순간이 곧 환산 지점이고,
     * 그 지점이 어디인지는 셀 수 있어야 한다("검사로 확인", SC-004). 지금은 넷이다 —
     * 평가(wallet)·주문(order)·종목 화면(company), 그리고 게이트 자신(fx).
     *
     * <p><b>패키지 단위인 것은 의식적인 선택이다.</b> 클래스 단위로 좁히면 002·004가 화면을 붙일
     * 때마다 깨지고, 고치는 방법이 "내 클래스를 목록에 추가"뿐이라 아무 생각 없이 목록만 길어진다 —
     * 그러면 검사가 형식만 남는다. 패키지 경계는 잘 안 바뀌므로 규칙이 깨질 때가 실제로 드물고,
     * 드물게 깨질 때 그 질문("왜 auth에서 환산하지?")이 의미를 가진다.
     * 대신 위 {@link #onlyTheGateMintsFxQuotes}가 "그 숫자가 게이트에서 왔는가"를 따로 지킨다.
     *
     * <p>이 규칙이 깨졌다면 둘 중 하나다. 화면에 환율을 <i>보여주기만</i> 한다면 {@code FxQuote}를
     * 그대로 응답에 실어 보내면 된다(숫자를 꺼낼 이유가 없다). 정말로 그 패키지에서 환산해야
     * 한다면 여기 패키지를 추가하되, 왜 새 환산 지점이 필요한지를 리뷰에서 답해야 한다.
     */
    @ArchTest
    static final ArchRule krwConversionHappensOnlyInKnownPlaces = ArchRuleDefinition.noClasses()
            .that().resideOutsideOfPackages("com.penguinmilk.backend.fx", "com.penguinmilk.backend.wallet",
                    "com.penguinmilk.backend.order", "com.penguinmilk.backend.company",
                    // 009 — 세션 평가·체결은 주차 시점 환율(getUsdKrwRate(at))로 환산한다(FR-039 · plan-serving S1).
                    // 규칙 목록 갱신이지 원칙 완화가 아니다. 무인자 호출은 ReplaySourceScanTest가 따로 막는다.
                    "com.penguinmilk.backend.replay..")
            .should().callMethod("com.penguinmilk.backend.fx.FxQuote", "rate")
            .because("SC-004 — 환율 숫자를 꺼내는 곳 = 원화 환산 지점. 목록은 fx·wallet·order·company·replay 다섯으로 고정한다");

    /**
     * 009 FR-048·FR-037 — <b>세션 경로는 랭킹과 실시간 평가에 닿지 않는다</b>(plan-serving S1).
     *
     * <p>{@code ReplaySourceScanTest}가 소스 텍스트로 {@code QuoteService}·무인자 환율·시계를 막고,
     * 여기는 바이트코드 의존으로 <b>패키지 경계</b>를 막는다 — {@code ranking}(플레이 결과는 랭킹에
     * 반영되지 않는다)과 {@code quote}(세션에 현재가 개념이 없다). 저수준 접근 허용 목록
     * ({@link #lowLevelDataAccessOnlyInAllowedPlaces})에도 {@code replay}가 없으므로 커서를 Redis에
     * 두는 일은 그 규칙이 막는다(S2).
     */
    @ArchTest
    static final ArchRule replayDoesNotTouchRankingOrLiveQuotes = ArchRuleDefinition.noClasses()
            .that().resideInAPackage("com.penguinmilk.backend.replay..")
            .should().dependOnClassesThat().resideInAnyPackage(
                    "com.penguinmilk.backend.ranking..", "com.penguinmilk.backend.quote..")
            .because("009 FR-037·FR-048 — 세션은 실시간 현재가를 읽지 않고, 플레이 결과는 랭킹에 닿지 않는다");
}
