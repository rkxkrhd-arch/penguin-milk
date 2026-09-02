package com.penguinmilk.backend.company.calc;

import java.math.BigDecimal;
import java.util.Map;

/**
 * 색 판정 — 002 FR-022, {@code specs/002-stock-page/data-model.md §2-6}.
 *
 * <pre>
 * value == null             → na
 * industryAvg == null       → na   (화면은 이 경우 렌더 자체를 하지 않는다 — R-03)
 * industryCount &lt;= 1        → na   (비교 기준이 자기 자신이다 — 요청 ㉑)
 * 낮을수록 유리 &amp;&amp; value&lt;0  → na   (PER은 화면에서 `적자`. PBR·부채비율도 같은 이유)
 *
 * 낮을수록 유리:  per · pbr · debt_ratio            → value &lt; industryAvg ? good : bad
 * 높을수록 유리:  revenue_yoy · op_yoy · op_margin  → value &gt; industryAvg ? good : bad
 * ocf_sign:                                        → value &gt; 0 ? good : bad
 * </pre>
 *
 * <h2>방향이 지표마다 반대다</h2>
 *
 * 한 방향으로 통일하면 절반이 뒤집힌다 — <b>부채비율이 업종보다 높은 종목이 초록</b>이 되고
 * 사용자는 빚이 많은 회사를 안전한 것으로 읽는다. 그래서 방향을 지표 이름에 붙여 둔다.
 *
 * <h2>ocf_sign은 업종과 비교하지 않는다</h2>
 *
 * 부호 지표라 "업종보다 높다"가 성립하지 않는다. 업종 평균(양수 비율)은 <b>병기용</b>이고
 * 판정은 자기 부호만 본다. 다만 <b>평균이 아예 없으면 그것도 {@code na}</b>다 —
 * §2-6이 그 규칙을 방향 처리보다 앞에 뒀다.
 *
 * <h2>낮을수록 유리한 지표의 음수는 전부 판단 불가다</h2>
 *
 * 그 규칙에 그냥 넣으면 <b>적자 기업이 가장 유리한 초록</b>이 된다 — 이익이 없는 것은 싼 것이
 * 아니다. 시드 주석도 <i>"적자 기업은 계산 자체가 안 된다"</i>로 적혀 있다.
 *
 * <p>처음에는 예외를 {@code "per"} 문자열에만 걸었고, 그래서 <b>음수 PBR·부채비율이 초록</b>으로
 * 남아 있었다(코드리뷰 2026-09-02). 음수 PBR은 자기자본 잠식이다 — PER 가드가 막으려던 것과
 * 같은 거짓말이라 방향에 걸어 셋을 함께 덮었다.
 *
 * <p><b>{@code verdict}는 색만 정한다.</b> 표시 여부는 {@code industryAvg}가 정한다(R-03) —
 * 그래서 업종 평균이 없어도 {@code na}를 돌려주고, 감추는 것은 화면의 일이다.
 */
public final class Verdict {

    /** 계약 {@code Metric.verdict} enum. */
    public enum Result {
        GOOD("good"),
        BAD("bad"),
        NA("na");

        private final String wire;

        Result(String wire) {
            this.wire = wire;
        }

        /** 계약 표기(소문자). enum 이름과 다르다. */
        public String wire() {
            return wire;
        }
    }

    /** 유리 방향. 지표 이름에 붙여 두어야 통일 실수가 나지 않는다. */
    private enum Direction {
        /** 낮을수록 유리 — per · pbr · debt_ratio. */
        LOWER,
        /** 높을수록 유리 — revenue_yoy · op_yoy · op_margin. */
        HIGHER,
        /** 부호만 본다 — ocf_sign. 업종 평균과 비교하지 않는다. */
        SIGN,
    }

    /**
     * 계약 {@code Metric.metric} enum 7종의 방향.
     *
     * <p>지표를 늘리면 여기 없어서 {@code na}가 되고 <b>색이 안 붙는다</b> — 조용히 한쪽
     * 방향으로 판정되는 것보다 낫다. 색이 없는 것은 눈에 보인다.
     */
    private static final Map<String, Direction> DIRECTIONS = Map.of(
            "per", Direction.LOWER,
            "pbr", Direction.LOWER,
            "debt_ratio", Direction.LOWER,
            "revenue_yoy", Direction.HIGHER,
            "op_yoy", Direction.HIGHER,
            "op_margin", Direction.HIGHER,
            "ocf_sign", Direction.SIGN);

    private Verdict() {
    }

    /**
     * @param industryCount 업종 평균 집계에 든 종목 수. <b>1이면 그 하나가 이 종목 자신이라</b>
     *     평균이 자기 값과 같아 비교가 성립하지 않는다 — {@code na}다(아래 참고)
     */
    public static Result of(String metric, BigDecimal value, BigDecimal industryAvg, int industryCount) {
        if (value == null) {
            return Result.NA;
        }
        Direction direction = DIRECTIONS.get(metric);
        if (direction == null) {
            return Result.NA;
        }

        /*
         * 업종 평균이 없으면 판단할 기준이 없다 — §2-6이 방향 처리보다 **앞**에 둔 규칙이다.
         *
         * ⚠️ 처음에는 SIGN 분기가 이 검사보다 앞에 있어 `ocf_sign`이 업종 평균 없이도
         * good/bad를 돌려줬다(코드리뷰 2026-09-02). docblock에 규칙을 그대로 적어 놓고
         * 코드가 건너뛰고 있었다.
         */
        if (industryAvg == null) {
            return Result.NA;
        }

        /*
         * ★ 모집단이 자기 하나면 평균 == 자기 값이라 엄격 비교가 전부 `bad`로 떨어진다.
         * 화면에는 **값과 업종 평균이 같은 숫자로 위아래에 찍히면서 "업종보다 나쁘다"**는
         * 분홍이 붙는다 — 자기가 업종 전체인 종목에 대고 하는 거짓말이다.
         *
         * §2-6은 이 경우를 다루지 않는다. "비교 기준이 자기 자신"은 판단 불가가 맞다고 보고
         * `na`로 뒀다 — 정정 요청에 적었다(요청 ㉑).
         */
        if (industryCount <= 1) {
            return Result.NA;
        }

        if (direction == Direction.SIGN) {
            // 업종 비율과 비교하지 않는다 — 부호 지표다.
            return value.signum() > 0 ? Result.GOOD : Result.BAD;
        }

        /*
         * ★ **낮을수록 유리한 지표의 음수는 판단 불가다.**
         *
         * 처음에는 예외를 문자열 `"per"`에만 걸었다. 그러면 <b>음수 PBR·부채비율이 초록</b>이
         * 된다 — 음수 PBR은 자기자본 잠식이고 음수 부채비율도 자본이 음수라는 뜻인데,
         * `낮을수록 유리` 규칙이 그걸 "업종보다 싸다"로 칠한다. PER 가드가 막으려던 그 거짓말이
         * 두 지표에 그대로 남아 있었다(코드리뷰 2026-09-02).
         *
         * 방향에 걸면 셋이 함께 덮인다. §2-6은 PER만 말하지만 근거는 같다 — 값이 음수면
         * 그 지표의 계산 전제가 깨진 것이고, 낮다고 유리한 것이 아니다.
         */
        if (direction == Direction.LOWER && value.signum() < 0) {
            return Result.NA;
        }

        int cmp = value.compareTo(industryAvg);
        return switch (direction) {
            case LOWER -> cmp < 0 ? Result.GOOD : Result.BAD;
            case HIGHER -> cmp > 0 ? Result.GOOD : Result.BAD;
            case SIGN -> throw new IllegalStateException("SIGN은 위에서 처리된다");
        };
    }
}
