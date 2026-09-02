package com.penguinmilk.backend.company;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

/**
 * T005 — 업종 한국어 이름 ↔ 코드(006 FR-002 ③).
 *
 * <p>가장 중요한 것은 마지막 테스트다: <b>이 표가 {@code schema.sql}의 CHECK 제약과 같은 여섯 개인가.</b>
 * 스키마에 업종이 늘었는데 여기를 안 고치면 그 업종은 검색으로 영영 닿지 못한다 — 에러도 안 난다.
 */
class IndustriesTest {

    @ParameterizedTest
    @CsvSource({
            "반도체, semiconductor",
            "자동차, auto",
            "석유, oil",
            "금융, finance",
            "통신, telecom",
            "신재생, renewable",
    })
    void koreanNameMapsToCodeAndBack(String korean, String code) {
        assertThat(Industries.codeOf(korean)).isEqualTo(code);
        assertThat(Industries.nameOf(code)).isEqualTo(korean);
    }

    @Test
    void surroundingSpaceIsIgnored() {
        assertThat(Industries.codeOf("  반도체 ")).isEqualTo("semiconductor");
    }

    /**
     * 업종명은 <b>완전 일치만</b>이다(`contracts/search-matching.md` §3).
     * 부분 일치를 허용하면 `반도` 하나로 업종 토픽 수백 건이 딸려 와 키워드 매칭의 의미가 사라진다.
     */
    @Test
    void partialOrUnknownNamesAreNotIndustries() {
        assertThat(Industries.codeOf("반도")).isNull();       // 부분 일치 금지
        assertThat(Industries.codeOf("반도체 장비")).isNull();  // 접두 일치도 금지
        assertThat(Industries.codeOf("블록체인")).isNull();
        assertThat(Industries.codeOf("")).isNull();
        assertThat(Industries.codeOf(null)).isNull();
    }

    /** 모르는 코드는 그대로 돌려준다 — 화면이 비는 것보다 낫다(Countries와 같은 판단). */
    @Test
    void unknownCodePassesThrough() {
        assertThat(Industries.nameOf("bio")).isEqualTo("bio");
        assertThat(Industries.nameOf(null)).isNull();
    }

    /**
     * <b>스키마가 진실이다.</b> {@code schema.sql}의 {@code industry} CHECK에 적힌 값 집합과
     * 이 표의 코드 집합이 같아야 한다. 스키마에 업종이 늘었는데 여기를 안 고치면 그 업종은
     * 검색으로 닿지 못하고, 에러도 나지 않아 아무도 모른다.
     */
    @Test
    void codesMatchSchemaCheckConstraint() throws IOException {
        Set<String> fromSchema = industryCheckValues();

        assertThat(fromSchema).as("schema.sql에서 industry CHECK를 못 읽었다 — 정규식 확인").isNotEmpty();
        assertThat(Industries.codes())
                .as("Industries의 코드가 schema.sql의 industry CHECK와 달라졌다")
                .isEqualTo(fromSchema);
    }

    /** {@code industry TEXT CHECK (industry IN ('semiconductor', 'auto', …))}에서 값만 뽑는다. */
    private static Set<String> industryCheckValues() throws IOException {
        String schema = Files.readString(Path.of("..", "specs", "001-foundation", "schema.sql"));
        Matcher check = Pattern.compile("industry\\s+TEXT\\s+NOT NULL\\s+CHECK\\s*\\(industry IN \\(([^)]*)\\)")
                .matcher(schema);
        if (!check.find()) {
            // company 테이블은 NOT NULL, topic 테이블은 nullable — 둘 중 아무 쪽이나 같은 목록이다
            check = Pattern.compile("industry\\s+TEXT\\s+CHECK\\s*\\(industry IN \\(([^)]*)\\)").matcher(schema);
            if (!check.find()) {
                return Set.of();
            }
        }
        return Arrays.stream(check.group(1).split(","))
                .map(value -> value.trim().replace("'", ""))
                .filter(value -> !value.isBlank())
                .collect(Collectors.toSet());
    }
}
