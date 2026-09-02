package com.penguinmilk.backend.company.calc;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;

/**
 * 색 판정 — 002 FR-022, {@code specs/002-stock-page/data-model.md §2-6}.
 *
 * <p><b>유리 방향이 지표마다 반대다.</b> PER·PBR·부채비율은 <i>낮을수록</i> 좋고, 매출 YoY·
 * 영업이익 YoY·영업이익률은 <i>높을수록</i> 좋다. 한 방향으로 통일하면 절반이 색이 뒤집히고,
 * <b>부채비율이 업종보다 높은 종목이 초록으로 칠해진다</b> — 돈을 다루는 화면에서 그건 거짓말이다.
 *
 * <p>그리고 <b>모르는 값에 의미색을 칠하지 않는다</b>(§2-2 · AGENTS.md §1). 값이 없거나
 * 업종 평균이 없거나 PER이 적자면 {@code na}다.
 */
class VerdictTest {

    private static BigDecimal num(String v) {
        return v == null ? null : new BigDecimal(v);
    }

    /** 기본 모집단은 4종목 — 단독 그룹(count 1)은 별도 테스트에서 다룬다. */
    private static Verdict.Result of(String metric, String value, String industryAvg) {
        return Verdict.of(metric, num(value), num(industryAvg), 4);
    }

    @Nested
    @DisplayName("낮을수록 유리 — per · pbr · debt_ratio")
    class LowerIsBetter {

        @Test
        @DisplayName("업종 평균보다 낮으면 good")
        void belowAverageIsGood() {
            assertThat(of("per", "8.0", "22.1")).isEqualTo(Verdict.Result.GOOD);
            assertThat(of("pbr", "3.0", "3.8")).isEqualTo(Verdict.Result.GOOD);
            assertThat(of("debt_ratio", "0.41", "0.58")).isEqualTo(Verdict.Result.GOOD);
        }

        /**
         * ★ 방향을 뒤집으면 여기가 깨진다 — <b>부채비율이 업종보다 높은데 초록</b>이 되고,
         * 사용자는 빚이 많은 회사를 안전한 것으로 읽는다.
         */
        @Test
        @DisplayName("★ 업종 평균보다 높으면 bad — 부채비율이 높은데 초록이면 안 된다")
        void aboveAverageIsBad() {
            assertThat(of("per", "30.0", "22.1")).isEqualTo(Verdict.Result.BAD);
            assertThat(of("pbr", "5.0", "3.8")).isEqualTo(Verdict.Result.BAD);
            assertThat(of("debt_ratio", "1.20", "0.58")).isEqualTo(Verdict.Result.BAD);
        }

        @Test
        @DisplayName("평균과 같으면 bad — `낮을수록 유리`의 엄격 비교(§2-6)")
        void equalIsBad() {
            // §2-6: `value < industryAvg ? good : bad` — 같으면 유리가 아니다.
            assertThat(of("per", "22.1", "22.1")).isEqualTo(Verdict.Result.BAD);
        }
    }

    @Nested
    @DisplayName("높을수록 유리 — revenue_yoy · op_yoy · op_margin")
    class HigherIsBetter {

        @Test
        @DisplayName("업종 평균보다 높으면 good")
        void aboveAverageIsGood() {
            assertThat(of("revenue_yoy", "0.22", "0.09")).isEqualTo(Verdict.Result.GOOD);
            assertThat(of("op_yoy", "0.31", "0.12")).isEqualTo(Verdict.Result.GOOD);
            assertThat(of("op_margin", "0.28", "0.19")).isEqualTo(Verdict.Result.GOOD);
        }

        @Test
        @DisplayName("★ 업종 평균보다 낮으면 bad")
        void belowAverageIsBad() {
            assertThat(of("revenue_yoy", "0.05", "0.09")).isEqualTo(Verdict.Result.BAD);
            assertThat(of("op_margin", "0.10", "0.19")).isEqualTo(Verdict.Result.BAD);
        }

        @Test
        @DisplayName("음수 성장은 결손이 아니라 그냥 불리다")
        void negativeGrowthIsBadNotNa() {
            assertThat(of("revenue_yoy", "-0.05", "0.09")).isEqualTo(Verdict.Result.BAD);
        }

        @Test
        @DisplayName("평균과 같으면 bad — `높을수록 유리`도 엄격 비교")
        void equalIsBad() {
            assertThat(of("op_margin", "0.19", "0.19")).isEqualTo(Verdict.Result.BAD);
        }
    }

    @Nested
    @DisplayName("ocf_sign — 부호만 본다")
    class OcfSign {

        /**
         * ★ 영업현금흐름은 <b>업종 평균과 비교하지 않는다.</b> §2-6이
         * {@code value > 0 ? good : bad}로 정했다 — 부호 지표라 "업종보다 높다"가 성립하지 않는다.
         * 업종 평균(양수 비율)은 병기용일 뿐 판정에 쓰지 않는다.
         */
        @Test
        @DisplayName("★ 양수면 good · 음수면 bad — 업종 비율과 비교하지 않는다")
        void signOnly() {
            // 업종 양수 비율이 0.9(대부분 양수)여도 이 종목이 양수면 good이다.
            assertThat(of("ocf_sign", "1", "0.9")).isEqualTo(Verdict.Result.GOOD);
            // 비율이 0.1(대부분 음수)여도 이 종목이 음수면 bad다.
            assertThat(of("ocf_sign", "-1", "0.1")).isEqualTo(Verdict.Result.BAD);
        }
    }

    @Nested
    @DisplayName("na — 모르는 값에 의미색을 칠하지 않는다")
    class NotApplicable {

        @Test
        @DisplayName("값이 없으면 na")
        void missingValue() {
            assertThat(of("per", null, "22.1")).isEqualTo(Verdict.Result.NA);
        }

        /**
         * 업종 평균이 없으면 판단할 기준이 없다. <b>화면은 이 경우 렌더 자체를 하지 않지만</b>
         * (FR-023a) 서버는 그래도 {@code na}를 내려야 한다 — 색을 정하는 것과 표시 여부는
         * 다른 결정이다(§2-6 · research.md R-03).
         */
        @Test
        @DisplayName("업종 평균이 없으면 na")
        void missingIndustryAverage() {
            assertThat(of("per", "8.0", null)).isEqualTo(Verdict.Result.NA);
        }

        /**
         * ★ <b>PER 음수는 `적자`다.</b> 낮을수록 유리 규칙에 그냥 넣으면 적자 기업이
         * <b>가장 유리한 초록</b>으로 칠해진다 — 이익이 없는 것이 싼 것이 아니다.
         */
        @Test
        @DisplayName("★ PER 음수(적자)는 na — 낮다고 초록이 되지 않는다")
        void negativePerIsNa() {
            assertThat(of("per", "-5.0", "22.1")).isEqualTo(Verdict.Result.NA);
        }

        @Test
        @DisplayName("PER 0은 적자가 아니다 — 판정이 돈다")
        void zeroPerIsNotLoss() {
            assertThat(of("per", "0", "22.1")).isEqualTo(Verdict.Result.GOOD);
        }

        /**
         * ★ <b>낮을수록 유리한 지표의 음수는 전부 na다.</b>
         *
         * 처음에는 예외를 {@code "per"} 문자열에만 걸어 <b>음수 PBR·부채비율이 초록</b>이었다
         * (코드리뷰 2026-09-02). 음수 PBR은 자기자본 잠식인데 `낮을수록 유리` 규칙이 그걸
         * "업종보다 싸다"로 칠한다 — PER 가드가 막으려던 그 거짓말이다.
         */
        @Test
        @DisplayName("★ 음수 PBR·부채비율도 na다 — 초록이 되지 않는다")
        void negativeLowerMetricsAreNa() {
            assertThat(of("pbr", "-1.0", "3.8")).isEqualTo(Verdict.Result.NA);
            assertThat(of("debt_ratio", "-0.5", "0.58")).isEqualTo(Verdict.Result.NA);
        }

        /** 높을수록 유리한 지표의 음수는 결손이 아니라 그냥 불리다 — 매출 역성장이 그렇다. */
        @Test
        @DisplayName("높을수록 유리한 지표의 음수는 na가 아니다")
        void negativeHigherMetricsAreBad() {
            assertThat(of("revenue_yoy", "-0.20", "0.09")).isEqualTo(Verdict.Result.BAD);
            assertThat(of("op_margin", "-0.10", "0.19")).isEqualTo(Verdict.Result.BAD);
        }

        /**
         * ★ <b>{@code ocf_sign}도 업종 평균이 없으면 na다.</b> §2-6이 그 규칙을 방향 처리보다
         * 앞에 뒀는데, 처음엔 SIGN 분기가 검사보다 먼저 return해 <b>good</b>이 나왔다
         * (코드리뷰 2026-09-02) — docblock에 규칙을 적어 놓고 코드가 건너뛰었다.
         */
        @Test
        @DisplayName("★ ocf_sign도 업종 평균이 없으면 na다")
        void ocfSignWithoutAverageIsNa() {
            assertThat(Verdict.of("ocf_sign", num("1"), null, 0)).isEqualTo(Verdict.Result.NA);
            assertThat(Verdict.of("ocf_sign", num("-1"), null, 0)).isEqualTo(Verdict.Result.NA);
        }

        /**
         * ★ <b>모집단이 자기 하나면 na다.</b> 평균 == 자기 값이라 엄격 비교가 전부 {@code bad}로
         * 떨어져, 화면에 <b>같은 숫자가 위아래로 찍히면서 "업종보다 나쁘다"</b>는 분홍이 붙었다.
         */
        @Test
        @DisplayName("★ industryCount가 1이면 na — 비교 기준이 자기 자신이다")
        void singleMemberGroupIsNa() {
            assertThat(Verdict.of("per", num("22.1"), num("22.1"), 1)).isEqualTo(Verdict.Result.NA);
            assertThat(Verdict.of("op_margin", num("0.19"), num("0.19"), 1)).isEqualTo(Verdict.Result.NA);
            assertThat(Verdict.of("ocf_sign", num("1"), num("1"), 1)).isEqualTo(Verdict.Result.NA);
        }

        @Test
        @DisplayName("모집단이 둘 이상이면 판정이 돈다")
        void multiMemberGroupJudges() {
            assertThat(Verdict.of("per", num("8.0"), num("22.1"), 2)).isEqualTo(Verdict.Result.GOOD);
        }

        @Test
        @DisplayName("모르는 지표 이름은 na다 — 조용히 한쪽 방향으로 판정하지 않는다")
        void unknownMetric() {
            assertThat(of("marketCap", "100", "50")).isEqualTo(Verdict.Result.NA);
        }
    }

    /** 계약 enum은 소문자다 — `good` · `bad` · `na`. */
    @Test
    @DisplayName("계약 enum 표기와 1:1이다")
    void contractWireValues() {
        assertThat(Verdict.Result.GOOD.wire()).isEqualTo("good");
        assertThat(Verdict.Result.BAD.wire()).isEqualTo("bad");
        assertThat(Verdict.Result.NA.wire()).isEqualTo("na");
    }
}
