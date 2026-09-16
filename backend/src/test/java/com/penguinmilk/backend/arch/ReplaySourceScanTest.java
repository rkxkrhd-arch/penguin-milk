package com.penguinmilk.backend.arch;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 009 SC-011 정적 스캔(S15) — <b>세션 경로에서 실시간 현재가·현재 환율·시계를 읽는 곳 0개, 그리고
 * 빌드가 그것을 막는다.</b>
 *
 * <p>{@link FxSourceScanTest}가 환율 리터럴에 대해 하는 일을 {@code replay} 패키지에 대해 그대로 한다.
 * 스펙 FR-037이 셈해 둔 대로 실시간 현재가를 읽는 곳이 아홉, 현재 환율을 읽는 곳이 여덟이다 — 그
 * 열일곱 곳에 "세션이면 커서 기준" 분기를 심는 대신 세션이 그 열일곱 곳을 <b>아예 부르지 않게</b>
 * 했고(plan-serving S1), 이 테스트가 그 사실을 소스 텍스트에서 확인한다.
 *
 * <p>넷을 금지한다. 셋은 FR-037·FR-039의 누출 지점이고, 하나는 시각이다.
 * <ol>
 *   <li>{@code QuoteService} — 실시간 현재가의 단일 통과 지점. 세션에는 현재가 개념이 없다(FR-037).</li>
 *   <li>무인자 {@code getUsdKrwRate()} — 현재 환율. 세션 환산은 {@code getUsdKrwRate(at)}만 통과한다(FR-039).</li>
 *   <li>{@code OffsetDateTime.now(…)}·{@code LocalDate.now(…)}·{@code Instant.now(…)}·{@code ZonedDateTime.now(…)}
 *       — 세션의 "지금"은 커서다. 시계를 읽는 코드가 하나 있으면 그 자리만 오늘을 본다.</li>
 *   <li>{@code AssetValuationService} — 1차 총 평가자산 함수. 안에서 현재가와 현재 환율을 읽는다(FR-037).</li>
 * </ol>
 *
 * <p><b>한계.</b> {@link FxSourceScanTest}와 같다 — 리플렉션·문자열 조립으로 작정하고 우회하는 것은
 * 못 본다. 이 스캔은 실수를 막는다. {@code ConstitutionArchTest}가 바이트코드 의존으로 한 겹 더 본다
 * ({@code replay}는 {@code ranking}·저수준 접근에 의존하지 못한다).
 *
 * <p>실패하면 규칙을 낮추지 말고 <b>커서 값으로 바꾼다</b> — 종가는 {@code ReplayQueryRepository},
 * 환율은 {@code getUsdKrwRate(cursor.weekEndOn …)}, 시각은 {@code AsOfCursor}.
 */
class ReplaySourceScanTest {

    private static final Path REPLAY_PACKAGE =
            Path.of("src", "main", "java", "com", "penguinmilk", "backend", "replay");

    /** 실시간 현재가 — 클래스 이름이 코드에 나오면 import든 필드든 호출이든 전부다. */
    private static final Pattern QUOTE_SERVICE = Pattern.compile("\\bQuoteService\\b");

    /** 1차 총 평가자산 — 현재가·현재 환율을 안에서 읽는다(FR-037). 세션 평가는 {@code ReplayValuationService}다. */
    private static final Pattern ASSET_VALUATION = Pattern.compile("\\bAssetValuationService\\b");

    /**
     * 무인자 환율 호출. 괄호 안이 공백뿐인 것만 잡는다 — {@code getUsdKrwRate(at)}은 통과해야 한다.
     * 메서드 참조 {@code ::getUsdKrwRate}도 잡는다 — 인자 없는 오버로드로 묶일 수 있다.
     */
    private static final Pattern FX_NOW = Pattern.compile("getUsdKrwRate\\s*\\(\\s*\\)|::\\s*getUsdKrwRate\\b");

    /** 시계. {@code now(clock)}도 잡는다 — 세션에는 주입 시계도 없다. 커서만 있다. */
    private static final Pattern CLOCK_NOW = Pattern.compile(
            "\\b(?:OffsetDateTime|LocalDate|LocalDateTime|Instant|ZonedDateTime|LocalTime)\\s*\\.\\s*now\\s*\\(");

    private record Finding(Path file, int line, String what) {

        @Override
        public String toString() {
            return "%s:%d — %s".formatted(file, line, what);
        }
    }

    @Test
    @DisplayName("★ SC-011 — replay 패키지에 QuoteService·무인자 getUsdKrwRate()·*.now()·AssetValuationService가 없다")
    void replayPackageReadsNothingLive() throws IOException {
        List<Finding> findings = new ArrayList<>();
        try (Stream<Path> files = replaySources()) {
            for (Path file : files.toList()) {
                String source = Files.readString(file);
                String code = FxSourceScanTest.blankComments(source);
                for (Hit hit : violationsIn(code)) {
                    findings.add(new Finding(file, lineOf(code, hit.offset()), hit.what()));
                }
            }
        }

        assertThat(findings)
                .as("""
                        세션 경로가 실시간 값을 읽는다(009 SC-011 · FR-037·FR-039).
                        세션의 지금은 커서(AsOfCursor)다 — 종가는 ReplayQueryRepository, 환율은 getUsdKrwRate(at)로.
                        발견 목록:
                        %s""", findings.stream().map(Finding::toString).toList())
                .isEmpty();
    }

    /** 스캔이 실제로 파일을 읽고 있는지 — 패키지가 비어 있으면 위 테스트가 조용히 통과한다. */
    @Test
    void scanActuallyReadsReplaySources() throws IOException {
        try (Stream<Path> files = replaySources()) {
            assertThat(files.count()).as("replay 패키지에 자바 파일이 있어야 검사다").isGreaterThan(0);
        }
    }

    /** 규칙에 이빨이 있는지 — 표기를 바꿔도 걸린다 (S17 "일부러 부숴서 확인"의 단위 판). */
    @Test
    void theScanCatchesTheForbiddenReads() {
        assertThat(reasons("import com.penguinmilk.backend.quote.QuoteService;")).isNotEmpty();
        assertThat(reasons("private final QuoteService quotes;")).isNotEmpty();
        assertThat(reasons("BigDecimal p = quoteService.getQuote(company).price();")).isEmpty(); // 이름만으로는 못 잡는다 — import·필드에서 잡힌다
        assertThat(reasons("FxQuote fx = fxGate.getUsdKrwRate();")).isNotEmpty();
        assertThat(reasons("FxQuote fx = fxGate.getUsdKrwRate( );")).isNotEmpty();
        assertThat(reasons("Supplier<FxQuote> s = fxGate::getUsdKrwRate;")).isNotEmpty();
        assertThat(reasons("OffsetDateTime at = OffsetDateTime.now();")).isNotEmpty();
        assertThat(reasons("OffsetDateTime at = OffsetDateTime.now(clock);")).isNotEmpty();
        assertThat(reasons("LocalDate today = LocalDate.now(ZoneId.of(\"Asia/Seoul\"));")).isNotEmpty();
        assertThat(reasons("Instant at = Instant.now();")).isNotEmpty();
        assertThat(reasons("assetValuationService.valuate(walletId)")).isEmpty(); // 변수명은 안 잡는다
        assertThat(reasons("private final AssetValuationService valuation;")).isNotEmpty();
    }

    /** 세션이 써야 하는 형태는 통과한다 — 시끄러우면 꺼진다. */
    @Test
    void theScanStaysQuietOnCursorBasedCode() {
        assertThat(reasons("FxQuote fx = fxGate.getUsdKrwRate(cursor.weekEndOn().atTime(11, 0).atZone(KST).toInstant());"))
                .isEmpty();
        assertThat(reasons("LocalDate end = cursor.weekEndOn();")).isEmpty();
        assertThat(reasons("OffsetDateTime executedAt = end.atTime(16, 0).atOffset(ZoneOffset.UTC);")).isEmpty();
        assertThat(reasons("// QuoteService를 부르지 않는다 — OffsetDateTime.now()도 없다")).isEmpty();
        assertThat(reasons("/** getUsdKrwRate() 무인자 호출 금지 */")).isEmpty();
        assertThat(reasons("String key = \"QuoteService\";")).isNotEmpty(); // 문자열이어도 잡는다 — 우회 여지를 남기지 않는다
    }

    private static Stream<Path> replaySources() throws IOException {
        if (!Files.isDirectory(REPLAY_PACKAGE)) {
            return Stream.empty();
        }
        return Files.walk(REPLAY_PACKAGE).filter(path -> path.toString().endsWith(".java"));
    }

    private record Hit(int offset, String what) {
    }

    private static List<String> reasons(String source) {
        return violationsIn(FxSourceScanTest.blankComments(source)).stream().map(Hit::what).toList();
    }

    private static List<Hit> violationsIn(String code) {
        List<Hit> hits = new ArrayList<>();
        collect(QUOTE_SERVICE, code, hits, "실시간 현재가(QuoteService)를 읽는다 — 세션 평가는 주차 종가만(FR-037)");
        collect(ASSET_VALUATION, code, hits, "1차 총 평가자산(AssetValuationService)을 부른다 — 안에서 현재가·현재 환율을 읽는다(FR-037)");
        collect(FX_NOW, code, hits, "현재 환율(getUsdKrwRate())을 읽는다 — 세션은 getUsdKrwRate(at)만(FR-039)");
        collect(CLOCK_NOW, code, hits, "시계(*.now)를 읽는다 — 세션의 지금은 커서(AsOfCursor)다");
        return hits;
    }

    private static void collect(Pattern pattern, String code, List<Hit> hits, String message) {
        Matcher matcher = pattern.matcher(code);
        while (matcher.find()) {
            hits.add(new Hit(matcher.start(), message));
        }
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
