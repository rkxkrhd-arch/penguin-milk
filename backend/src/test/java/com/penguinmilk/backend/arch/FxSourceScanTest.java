package com.penguinmilk.backend.arch;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.math.BigDecimal;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * SC-004 정적 스캔(T076) — <b>원화 환산이 환율 게이트를 우회하는 곳 0개.</b>
 *
 * <p>{@link ConstitutionArchTest}가 바이트코드로 잡지 못하는 세 구멍을 소스 텍스트로 막는다.
 * ArchUnit은 클래스 사이의 <i>의존</i>을 보는데, 아래 셋은 전부 <b>리터럴</b>이라
 * 컴파일 후 클래스 참조가 남지 않는다.
 *
 * <ol>
 *   <li><b>환율 리터럴</b> — {@code new BigDecimal("1380")}, {@code usd * 1380L} 처럼 환율을 코드에 박는 것.
 *       게이트를 부르지 않으므로 어떤 의존 규칙에도 걸리지 않는다. 장애가 나도 조용히 옛 환율로
 *       계산이 이어지고, 지갑과 랭킹이 서로 다른 수를 보이기 시작한다(NF-01 붕괴).</li>
 *   <li><b>{@code fx:} Redis 키</b> — {@code FxCacheWarmer.KEY_CURRENT}는 {@code static final String}이라
 *       자바가 상수를 <b>인라인</b>한다. 다른 패키지가 그 상수를 써도 클래스 참조가 사라져
 *       "FxCacheWarmer는 fx 안에서만"류의 ArchUnit 규칙이 전부 통과한다. 특히 {@code quote} 패키지는
 *       헌법 VI 예외로 {@code StringRedisTemplate}을 쓸 수 있어 실제로 열려 있는 문이다.</li>
 *   <li><b>{@code fx_rate} 생 SQL</b> — {@code FxRate} 엔티티를 거치지 않고 테이블을 직접 읽는 것.
 *       엔티티 접근 규칙(헌법 III)은 JPA 경로만 막는다. 이 리포는 {@code @Query(value = """ … """,
 *       nativeQuery = true)} 스타일을 쓰므로 <b>여러 줄에 걸친 SQL</b>을 반드시 함께 봐야 한다.</li>
 * </ol>
 *
 * <p><b>한계 — 알고 남겨 둔 것.</b> 둘은 못 본다. 문자열 연결로 조립되는 동적 SQL
 * ({@code "FROM " + table}), 그리고 환율을 <b>환율처럼 보이지 않는 이름</b>의 변수에 담아
 * 쓰는 것({@code long x = 1380L; … amount * x}). 전자는 AST 파서가 필요하고, 후자는 범위 안의
 * 모든 숫자를 의심해야 하는데 그러면 정상 코드 13곳(HTTP 503·자모 상수 588·연도 2026·TTL 3600)이
 * 함께 걸려 검사가 곧 꺼진다. 둘 다 값이 맞지 않는다.
 *
 * <p>이 스캔의 목적은 <b>실수로 새는 것</b>을 막는 것이지 작정한 우회를 막는 것이 아니다.
 * 작정한 우회는 코드 리뷰가 볼 몫이고, 이 검사는 리뷰가 놓치는 흔한 형태를 자동으로 걸러 준다.
 *
 * <p>실패하면 규칙을 낮추지 말고 <b>게이트를 부르도록</b> 코드를 고친다({@code FxGate.getUsdKrwRate()}).
 */
class FxSourceScanTest {

    /** 스캔 제외 — 환율의 주인이다(헌법 III). */
    private static final Path FX_PACKAGE = Path.of("src", "main", "java", "com", "penguinmilk", "backend", "fx");

    private static final Path SOURCE_ROOT = Path.of("src", "main", "java", "com", "penguinmilk", "backend");

    /**
     * 환율처럼 보이는 값의 범위. USD/KRW는 역사적으로 700~2000 사이에 있었다 — 넉넉히 잡아도
     * 이 대역의 수를 <b>BigDecimal로 만들거나 곱셈에 쓸</b> 이유가 없다. 현재 main에서 곱셈에 쓰이는
     * 리터럴은 {@code VolumeRatio}의 {@code 2} 하나뿐이고, BigDecimal 리터럴은 수수료율·백분율·컷인 임계뿐이다.
     */
    private static final BigDecimal FX_RANGE_LOW = new BigDecimal("500");
    private static final BigDecimal FX_RANGE_HIGH = new BigDecimal("5000");

    /**
     * 자바 숫자 리터럴 — 자리 구분 {@code _}, 지수, {@code L}·{@code d} 접미사를 모두 받는다.
     *
     * <p>앞뒤에 <b>식별자 경계</b>를 둔다. 없으면 {@code rate2026}·{@code baseline1380} 같은
     * 이름 속 숫자를 리터럴로 오인한다 — 멀쩡한 코드를 막는 검사는 곧 꺼진다.
     */
    private static final String NUMBER =
            "(?<![\\w.$])\\d[\\d_]*(?:\\.[\\d_]+)?(?:[eE][+-]?\\d+)?[LlFfDd]?(?![\\w.$])";

    /**
     * {@code new BigDecimal(1380)} · {@code new BigDecimal("1380")} · {@code BigDecimal.valueOf(1_380)}.
     * 단항 {@code +}도 받는다 — {@code new BigDecimal("+1380")}.
     */
    private static final Pattern BIG_DECIMAL_LITERAL = Pattern.compile(
            "(?:new\\s+BigDecimal\\s*\\(\\s*\"?|BigDecimal\\.valueOf\\s*\\(\\s*)\\+?(" + NUMBER + ")");

    /**
     * 곱셈에 직접 쓰인 리터럴 — {@code usd * 1380L}, {@code 1380 * qty}.
     * T076이 "{@code BigDecimal}/{@code long} 곱셈에 환율 리터럴"이라고 적은 자리가 여기다.
     * 괄호와 단항 {@code +}를 사이에 끼워도 걸린다 — {@code usd * (1380L)}, {@code usd * +1380L}.
     */
    private static final Pattern MULTIPLIED_LITERAL = Pattern.compile(
            "(?:\\*[\\s+(]*(" + NUMBER + ")|(" + NUMBER + ")[\\s)]*\\*)");

    /**
     * 곱셈을 <b>메서드로</b> 쓰는 형태 — {@code Math.multiplyExact(usd, 1380L)},
     * {@code amount.multiply(rate)}. {@code *} 연산자만 보면 이쪽이 통째로 빠져나간다.
     * {@code multiplyExact}는 오버플로를 피하려고 실제로 쓰는 방식이라 가정이 아니다.
     *
     * <p>인자 목록을 통째로 잡아 그 안의 숫자를 본다 — 인자가 몇 개든, 순서가 어떻든 걸린다.
     */
    private static final Pattern MULTIPLY_CALL = Pattern.compile("multiply\\w*\\s*\\(([^)]*)\\)");

    /**
     * <b>환율이라고 이름 붙인 변수</b>에 숫자를 대입하는 것 — {@code static final long USD_KRW = 1380L;}.
     * 이렇게 한 번 담아 두면 곱셈에 붙는 것은 리터럴이 아니라 이름이라 위 두 패턴을 빠져나간다.
     *
     * <p>범위만 보고 전부 잡을 수는 없다. 지금 main의 500~5000 리터럴 13개는 HTTP 503·자모 상수
     * 588·연도 2026·캐시 TTL 3600 처럼 <b>전부 환율과 무관</b>하다. 그걸 다 잡으면 타임아웃 하나
     * 고칠 때마다 환율 검사가 실패하고, 그런 검사는 곧 꺼진다. 그래서 이름으로 좁힌다.
     */
    private static final Pattern NAMED_RATE_ASSIGNMENT = Pattern.compile(
            "(\\w+)\\s*=\\s*(" + NUMBER + ")");

    /** {@code fxRate}·{@code USD_KRW}·{@code exchangeRate}는 환율이고, {@code FX_CACHE_TTL_SECONDS}는 아니다. */
    private static boolean looksLikeARateName(String identifier) {
        String normalized = identifier.replace("_", "").toLowerCase(Locale.ROOT);
        return normalized.contains("rate") || normalized.contains("usdkrw");
    }

    /**
     * 환율 캐시 키 접두사. 여는 따옴표를 함께 요구하지 않는다 — 텍스트블록에 적으면 따옴표가
     * 바로 앞에 없다({@code """\nfx:usdkrw\n"""}). 주석은 이미 걷혔고, 자바 코드에서 {@code fx:}가
     * 문자열 밖에 나올 일은 라벨뿐이라 이대로 두어도 시끄럽지 않다(현재 fx 패키지 밖 0건).
     */
    private static final Pattern FX_REDIS_KEY = Pattern.compile("(?<![\\w.$])fx:");

    /**
     * {@code fx_rate}가 나오면 <b>일단 막고</b>, 정당한 쓰임만 예외로 뺀다({@link #FX_RATE_COLUMN_MAPPING}).
     *
     * <p>처음엔 반대로 했다 — {@code FROM|JOIN} 뒤에 오는 것만 잡았다. 그러면 SQL이 허용하는
     * 다른 표기가 전부 빠져나간다: 쉼표 조인({@code FROM account a, fx_rate r}), {@code TABLE fx_rate},
     * 문자열 연결로 조립된 SQL({@code "FROM " + "fx_rate"}). 문법을 하나씩 쫓는 정규식은 항상 진다.
     *
     * <p>기본을 금지로 두면 표기와 무관하게 걸린다. 대신 <b>정당한 쓰임을 정확히 알아야</b> 하는데,
     * 이 리포에서는 하나뿐이다 — {@code orders.fx_rate} 컬럼 매핑(체결 시점 환율을 기록해 둔 값이라
     * 원천 조회가 아니다). {@code avg_fx_rate}(Position)는 {@code _} 때문에 단어 경계가 성립하지 않아
     * 애초에 걸리지 않는다.
     */
    private static final Pattern FX_RATE_TOKEN = Pattern.compile("(?i)\\bfx_rate\\b");

    /**
     * 유일한 상시 예외 — JPA 컬럼 이름. {@code @Column} 안일 때만이다.
     * {@code name = "fx_rate"}만 보면 {@code String name = "fx_rate";} 뒤에 SQL을 조립하는
     * 우회까지 통과시킨다.
     */
    private static final Pattern FX_RATE_COLUMN_MAPPING = Pattern.compile(
            "(?i)@Column\\s*\\([^)]*name\\s*=\\s*\"(fx_rate)\"");

    /**
     * 한 줄짜리 예외 표시. 기본을 금지로 뒀으니 언젠가 정당한 예외가 나온다 —
     * 로그 필드 이름이라든가. 그때 규칙을 통째로 낮추는 대신 그 줄에만 표시를 남긴다.
     *
     * <pre>{@code log.info("fx_rate 갱신"); // SC-004-ok: 로그 문구지 테이블 조회가 아니다}</pre>
     *
     * <p>표시가 <b>diff에 남는다</b>는 것이 요점이다. 검사를 끄는 것과 달리 리뷰어 눈에 걸리고,
     * 이유를 적게 되어 있다. 이유 없이 표시만 붙이는 것은 리뷰에서 잡을 몫이다.
     */
    private static final String SUPPRESSION_MARKER = "SC-004-ok";

    private record Finding(Path file, int line, String what) {

        @Override
        public String toString() {
            return "%s:%d — %s".formatted(file, line, what);
        }
    }

    @Test
    @DisplayName("SC-004 — 환율 리터럴·fx 캐시 키·fx_rate 생 SQL이 fx 패키지 밖에 없다")
    void noFxBypassOutsideFxPackage() throws IOException {
        List<Finding> findings = new ArrayList<>();
        try (Stream<Path> files = javaFilesOutsideFxPackage()) {
            for (Path file : files.toList()) {
                String source = Files.readString(file);
                String[] rawLines = source.split("\n", -1);
                String code = blankComments(source);
                for (Hit hit : violationsIn(code)) {
                    int line = lineOf(code, hit.offset());
                    // 표시는 주석에 있으므로 blankComments 이전의 원본 줄에서 찾는다
                    if (rawLines[line - 1].contains(SUPPRESSION_MARKER)) {
                        continue;
                    }
                    findings.add(new Finding(file, line, hit.what()));
                }
            }
        }

        assertThat(findings)
                .as("""
                        환율 게이트를 우회하는 코드가 fx 패키지 밖에서 발견됐다(SC-004).
                        원화 환산은 FxGate.getUsdKrwRate() 하나를 거쳐야 한다(헌법 III).
                        발견 목록:
                        %s""", findings.stream().map(Finding::toString).toList())
                .isEmpty();
    }

    /** 스캔이 실제로 파일을 읽고 있는지 — 경로가 어긋나면 위 테스트가 조용히 통과한다. */
    @Test
    void scanActuallyReadsSources() throws IOException {
        try (Stream<Path> files = javaFilesOutsideFxPackage()) {
            assertThat(files.count()).as("스캔 대상이 비어 있으면 검사가 아니다").isGreaterThan(20);
        }
    }

    /**
     * 규칙에 이빨이 있는지 — 표기를 바꾼다고 빠져나가지 못해야 한다.
     *
     * <p><b>완전하지 않다.</b> 환율을 이름 없는 변수에 담고({@code long x = 1380L;}) 곱하면 통과한다.
     * 그것까지 잡으려면 범위 안의 모든 숫자를 의심해야 하는데, 그건 정상 코드 13곳을 함께 잡아
     * 검사를 무용지물로 만든다({@link #NAMED_RATE_ASSIGNMENT} 주석). 이 스캔은 <b>실수</b>를 막는다.
     */
    @Test
    void theScanCatchesTheCommonWaysToHardcodeAnFxRate() {
        assertThat(reasons("BigDecimal rate = new BigDecimal(\"1380.50\");")).isNotEmpty();
        assertThat(reasons("BigDecimal r = new BigDecimal(1380);")).isNotEmpty();
        assertThat(reasons("var r = BigDecimal.valueOf(1_380);")).isNotEmpty();
        assertThat(reasons("var r = new BigDecimal(\"1.38e3\");")).isNotEmpty();
        assertThat(reasons("long krw = usd * 1380L;")).isNotEmpty();
        assertThat(reasons("long krw = 1380 * usd;")).isNotEmpty();

        // 곱셈을 메서드로 쓰는 형태 — multiplyExact는 오버플로를 피하려고 실제로 쓴다
        assertThat(reasons("long krw = Math.multiplyExact(usd, 1380L);")).isNotEmpty();
        assertThat(reasons("return amount.multiply(new BigDecimal(1380));")).isNotEmpty();

        // 괄호·단항 + 를 끼워도 마찬가지다
        assertThat(reasons("long krw = usd * (1380L);")).isNotEmpty();
        assertThat(reasons("long krw = usd * +1380L;")).isNotEmpty();
        assertThat(reasons("var r = new BigDecimal(\"+1380\");")).isNotEmpty();

        // 변수에 한 번 담아 두면 곱셈에 붙는 것은 리터럴이 아니다 — 이름으로 잡는다
        assertThat(reasons("private static final long USD_KRW = 1380L;")).isNotEmpty();
        assertThat(reasons("long fxRate = 1380;")).isNotEmpty();
        assertThat(reasons("var exchangeRate = 1384.20;")).isNotEmpty();
    }

    @Test
    void theScanCatchesGateBypassThroughCacheKeyAndRawSql() {
        assertThat(reasons("redis.opsForValue().get(\"fx:usdkrw\");")).hasSize(1);
        assertThat(reasons("jdbc.query(\"SELECT rate FROM fx_rate ORDER BY as_of DESC\");")).hasSize(1);
        assertThat(reasons("jdbc.query(\"SELECT rate FROM public.fx_rate\");")).hasSize(1);
        assertThat(reasons("jdbc.query(\"SELECT rate FROM \\\"fx_rate\\\"\");")).hasSize(1);

        // SQL 문법을 하나씩 쫓지 않고 기본을 금지로 뒀기 때문에 표기가 달라도 걸린다
        assertThat(reasons("jdbc.query(\"SELECT r.rate FROM account a, fx_rate r\");")).hasSize(1);
        assertThat(reasons("jdbc.query(\"TABLE fx_rate\");")).hasSize(1);
        assertThat(reasons("jdbc.query(\"SELECT rate \" + \"FROM fx_rate\");")).hasSize(1);

        // 따옴표 없는 식별자는 대소문자를 가리지 않는다 — postgres에서 FX_RATE와 fx_rate는 같은 테이블이다
        assertThat(reasons("jdbc.query(\"SELECT rate FROM FX_RATE\");")).hasSize(1);
        assertThat(reasons("jdbc.query(\"SELECT rate FROM account a JOIN Fx_Rate r ON true\");")).hasSize(1);

        // 텍스트블록에 적으면 키 앞에 따옴표가 없다
        assertThat(reasons("""
                String key = ""\"
                        fx:usdkrw
                        ""\".strip();""")).hasSize(1);

        // 예외는 @Column 안에서만 — 이름만 같은 변수로 SQL을 조립하는 것은 통과시키지 않는다
        assertThat(reasons("String name = \"fx_rate\"; jdbc.query(\"SELECT rate FROM \" + name);"))
                .isNotEmpty();

        // 이 리포의 실제 작성 스타일 — @Query(value = \"\"\" … \"\"\", nativeQuery = true)
        assertThat(reasons("""
                @Query(value = ""\"
                        SELECT rate
                        FROM
                            fx_rate
                        ORDER BY as_of DESC
                        ""\", nativeQuery = true)""")).hasSize(1);
    }

    /** 시끄러우면 꺼진다 — 정상 코드가 걸리지 않는 것도 규칙의 일부다. */
    @Test
    void theScanStaysQuietOnLegitimateCode() {
        assertThat(reasons("new BigDecimal(\"0.00015\");")).isEmpty();          // 수수료율
        assertThat(reasons("BigDecimal.valueOf(100);")).isEmpty();              // 백분율
        assertThat(reasons("BigDecimal.valueOf(10_000_000);")).isEmpty();       // 시드 금액
        assertThat(reasons("return recent * 2;")).isEmpty();                    // 범위 밖

        // 범위 안이지만 환율이 아닌 것들 — main에 실제로 있는 값이다. 이게 걸리면 검사가 곧 꺼진다
        assertThat(reasons("public static final long FX_CACHE_TTL_SECONDS = 3600L;")).isEmpty();
        assertThat(reasons("private static final int MAX_RETURN_TO_LENGTH = 512;")).isEmpty();
        assertThat(reasons("int timeoutMs = 3000;")).isEmpty();
        assertThat(reasons("int base = 588;")).isEmpty();                       // 한글 자모 상수

        // 식별자 속 숫자는 리터럴이 아니다 — 이걸 잡으면 멀쩡한 코드가 빌드를 막는다
        assertThat(reasons("amount.multiply(rate2026)")).isEmpty();
        assertThat(reasons("Math.multiplyExact(amount, baseline1380)")).isEmpty();
        assertThat(reasons("long krw = usd * factor1380;")).isEmpty();

        // orders.fx_rate은 체결 시점 환율을 박제해 둔 컬럼이다 — 원천 조회가 아니므로 통과해야 한다.
        // 이 예외가 없으면 Order 엔티티를 건드릴 때마다 검사가 실패하고, 시끄러운 검사는 결국 꺼진다.
        assertThat(reasons("@Column(name = \"fx_rate\", nullable = false)")).isEmpty();
        assertThat(reasons("private BigDecimal fxRate;")).isEmpty();
        // avg_fx_rate(Position)는 앞의 _ 때문에 단어 경계가 없어 애초에 걸리지 않는다
        assertThat(reasons("@Column(name = \"avg_fx_rate\", nullable = false)")).isEmpty();

        // 주석은 코드가 아니다
        assertThat(reasons("// 환율은 1380 근처다. fx_rate 테이블에서 온다")).isEmpty();
        assertThat(reasons("/* var rate = new BigDecimal(1380); */")).isEmpty();
        assertThat(reasons("""
                /**
                 * SELECT rate FROM fx_rate 는 fx 패키지만 한다. 환율은 1380 근처.
                 */""")).isEmpty();
    }

    /** 주석 제거기 자체의 검증 — 문자열 안의 {@code //}를 주석으로 오해하면 진짜 위반을 놓친다. */
    @Test
    void blankingCommentsKeepsStringsAndLineNumbers() {
        String withComment = "var url = \"http://x\"; // 주석";
        assertThat(blankComments(withComment))
                .as("길이가 보존돼야 발견 위치의 줄 번호가 맞는다")
                .hasSameSizeAs(withComment)
                .startsWith("var url = \"http://x\";")
                .doesNotContain("주석");

        assertThat(blankComments("a\n/* 두 줄\n   주석 */\nb")).hasLineCount(4);

        // 문자열 안의 //를 주석으로 오해하면 그 뒤의 진짜 위반이 통째로 사라진다
        assertThat(reasons("var url = \"http://x\"; var rate = new BigDecimal(1380);")).hasSize(1);
    }

    private Stream<Path> javaFilesOutsideFxPackage() throws IOException {
        return Files.walk(SOURCE_ROOT)
                .filter(path -> path.toString().endsWith(".java"))
                .filter(path -> !path.startsWith(FX_PACKAGE));
    }

    private record Hit(int offset, String what) {
    }

    private static List<String> reasons(String source) {
        return violationsIn(blankComments(source)).stream().map(Hit::what).toList();
    }

    /** 주석이 이미 걷힌 코드에서 위반을 찾는다. 파일 전체를 한 번에 보므로 여러 줄 SQL도 걸린다. */
    private static List<Hit> violationsIn(String code) {
        List<Hit> hits = new ArrayList<>();

        collectFxRangeLiterals(BIG_DECIMAL_LITERAL, code, hits,
                "환율로 보이는 BigDecimal 리터럴 %s — 환율은 FxGate에서 받아 온다");
        collectFxRangeLiterals(MULTIPLIED_LITERAL, code, hits,
                "환율로 보이는 값 %s 을 곱하고 있다 — 환율은 FxGate에서 받아 온다");

        Matcher call = MULTIPLY_CALL.matcher(code);
        while (call.find()) {
            Matcher argument = Pattern.compile(NUMBER).matcher(call.group(1));
            while (argument.find()) {
                if (inFxRange(argument.group())) {
                    hits.add(new Hit(call.start(1) + argument.start(),
                            "환율로 보이는 값 %s 을 곱하고 있다 — 환율은 FxGate에서 받아 온다"
                                    .formatted(argument.group())));
                }
            }
        }

        Matcher named = NAMED_RATE_ASSIGNMENT.matcher(code);
        while (named.find()) {
            if (looksLikeARateName(named.group(1)) && inFxRange(named.group(2))) {
                hits.add(new Hit(named.start(2), "환율 이름의 변수에 %s 를 박아 넣었다 — 환율은 FxGate에서 받아 온다"
                        .formatted(named.group(2))));
            }
        }

        Matcher key = FX_REDIS_KEY.matcher(code);
        while (key.find()) {
            hits.add(new Hit(key.start(), "fx 캐시 키를 직접 만진다 — 캐시는 RedisFxGate가 소유한다(R-03)"));
        }
        Set<Integer> columnMappings = new HashSet<>();
        Matcher mapping = FX_RATE_COLUMN_MAPPING.matcher(code);
        while (mapping.find()) {
            columnMappings.add(mapping.start(1));
        }
        Matcher table = FX_RATE_TOKEN.matcher(code);
        while (table.find()) {
            if (!columnMappings.contains(table.start())) {
                hits.add(new Hit(table.start(),
                        "fx_rate 테이블을 직접 읽는다 — 원천 접근은 fx 패키지만(헌법 III)"));
            }
        }
        return hits;
    }

    private static void collectFxRangeLiterals(Pattern pattern, String code, List<Hit> hits, String message) {
        Matcher matcher = pattern.matcher(code);
        while (matcher.find()) {
            for (int group = 1; group <= matcher.groupCount(); group++) {
                String raw = matcher.group(group);
                if (raw != null && inFxRange(raw)) {
                    hits.add(new Hit(matcher.start(group), message.formatted(raw)));
                }
            }
        }
    }

    /** {@code 1_380L} · {@code 1.38e3} 같은 표기를 값으로 되돌려 범위를 본다. */
    private static boolean inFxRange(String literal) {
        String normalized = literal.replace("_", "").replaceAll("[LlFfDd]$", "");
        BigDecimal value;
        try {
            value = new BigDecimal(normalized);
        } catch (NumberFormatException notANumber) {
            return false;
        }
        return value.compareTo(FX_RANGE_LOW) >= 0 && value.compareTo(FX_RANGE_HIGH) <= 0;
    }

    /**
     * 주석을 공백으로 덮되 <b>길이와 줄 수는 그대로 둔다</b> — 그래야 발견 위치의 줄 번호가 맞는다.
     * 문자열·문자·텍스트블록 안은 건드리지 않는다: {@code "http://x"}의 {@code //}를 주석 시작으로
     * 읽으면 그 뒤에 있는 진짜 위반이 통째로 사라진다.
     */
    static String blankComments(String source) {
        StringBuilder out = new StringBuilder(source.length());
        int i = 0;
        while (i < source.length()) {
            char c = source.charAt(i);
            if (source.startsWith("\"\"\"", i)) {
                i = copyUntil(source, out, i + 3, "\"\"\"", 3);
            } else if (c == '"' || c == '\'') {
                i = copyQuoted(source, out, i, c);
            } else if (source.startsWith("//", i)) {
                i = blankUntilNewline(source, out, i);
            } else if (source.startsWith("/*", i)) {
                i = blankUntilBlockEnd(source, out, i);
            } else {
                out.append(c);
                i++;
            }
        }
        return out.toString();
    }

    private static int copyUntil(String source, StringBuilder out, int from, String terminator, int openLength) {
        out.append(source, from - openLength, from);
        int end = source.indexOf(terminator, from);
        int stop = end < 0 ? source.length() : end + terminator.length();
        out.append(source, from, stop);
        return stop;
    }

    private static int copyQuoted(String source, StringBuilder out, int start, char quote) {
        out.append(quote);
        int i = start + 1;
        while (i < source.length()) {
            char c = source.charAt(i);
            out.append(c);
            i++;
            if (c == '\\' && i < source.length()) {
                out.append(source.charAt(i));
                i++;
            } else if (c == quote || c == '\n') {
                break;
            }
        }
        return i;
    }

    private static int blankUntilNewline(String source, StringBuilder out, int start) {
        int i = start;
        while (i < source.length() && source.charAt(i) != '\n') {
            out.append(' ');
            i++;
        }
        return i;
    }

    private static int blankUntilBlockEnd(String source, StringBuilder out, int start) {
        int end = source.indexOf("*/", start);
        int stop = end < 0 ? source.length() : end + 2;
        for (int i = start; i < stop; i++) {
            out.append(source.charAt(i) == '\n' ? '\n' : ' ');
        }
        return stop;
    }

    private static int lineOf(String code, int offset) {
        int line = 1;
        for (int i = 0; i < offset && i < code.length(); i++) {
            if (code.charAt(i) == '\n') {
                line++;
            }
        }
        return line;
    }
}
