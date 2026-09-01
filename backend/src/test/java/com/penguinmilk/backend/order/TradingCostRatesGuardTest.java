package com.penguinmilk.backend.order;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;

/**
 * 요율 단일 출처 정적 검사(T069, FR-027, 헌법 추가 제약 — `ConstitutionArchTest` 패턴 확장).
 *
 * <p>{@code spec/plan.md §14} 요율은 {@code TradingCostRates} <b>한 곳에만</b> 산다. 다른 코드나
 * 설정에 같은 숫자를 다시 적어 두면 3주차에 실제 값을 확정할 때 한쪽만 고쳐져 조용히 어긋난다 —
 * 돈 경로에서 가장 비싼 종류의 버그다. ArchUnit은 타입 의존만 보므로 리터럴은 여기서 본문으로 잡는다.
 */
class TradingCostRatesGuardTest {

    /** 유일한 정의 지점. */
    private static final String SINGLE_SOURCE = "TradingCostRates.java";

    /** 길이 내림차순 — {@code 0.0015} 안의 {@code 0.001}이 먼저 매칭되지 않게. */
    private static final List<String> RATE_LITERALS =
            List.of("0.0000278", "0.00015", "0.0015", "0.001", "0.22");

    /** 앞뒤가 숫자·점이면 다른 수의 일부다({@code 10.001}·{@code 0.0015}) — 그때는 잡지 않는다. */
    private static final Pattern RATE = Pattern.compile(
            "(?<![\\d.])(" + String.join("|", RATE_LITERALS) + ")(?![\\d])");

    private static final List<String> SCANNED_SUFFIXES =
            List.of(".java", ".yml", ".yaml", ".properties", ".sql");

    @Test
    void rate_literals_live_only_in_trading_cost_rates() throws IOException {
        List<String> offenders = new ArrayList<>();

        for (Path root : List.of(Path.of("src/main/java"), Path.of("src/main/resources"))) {
            assertThat(root)
                    .as("테스트 작업 디렉터리가 backend/가 아니다 — %s", root.toAbsolutePath())
                    .exists();

            try (Stream<Path> tree = Files.walk(root)) {
                for (Path file : tree.filter(Files::isRegularFile).toList()) {
                    String name = file.getFileName().toString();
                    if (name.equals(SINGLE_SOURCE) || SCANNED_SUFFIXES.stream().noneMatch(name::endsWith)) {
                        continue;
                    }
                    List<String> lines = Files.readAllLines(file);
                    for (int i = 0; i < lines.size(); i++) {
                        if (RATE.matcher(lines.get(i)).find()) {
                            offenders.add("%s:%d — %s".formatted(file, i + 1, lines.get(i).strip()));
                        }
                    }
                }
            }
        }

        assertThat(offenders)
                .as("§14 요율은 %s 하나에만 적는다(FR-027). 아래는 중복 정의 — 상수를 참조하도록 고칠 것",
                        SINGLE_SOURCE)
                .isEmpty();
    }

    @Test
    void every_guarded_literal_actually_appears_in_the_single_source() throws IOException {
        // 가드가 헛돌지 않게: 상수 파일이 요율을 바꾸면 이 목록도 함께 고쳐야 한다.
        String source = Files.readString(
                Path.of("src/main/java/com/penguinmilk/backend/common/config/" + SINGLE_SOURCE));

        assertThat(RATE_LITERALS)
                .as("%s에 없는 리터럴을 지키고 있다 — 요율이 바뀌었으면 이 테스트의 목록도 갱신할 것", SINGLE_SOURCE)
                .allSatisfy(literal -> assertThat(source).contains(literal));
    }
}
