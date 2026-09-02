package com.penguinmilk.backend.scoring;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 돈 경로 선행 테스트(헌법 IX, R-14) — {@link CheckRate}. FR-021·SC-007.
 *
 * <p>확인율 = Σ(주문별 확인 항목 수) ÷ (주문 수 × 4). 이 값이 랭킹 행·포트폴리오·성적표
 * <b>세 곳에 같이</b> 나가므로 산식이 한 곳에 있어야 한다. 검산 벡터는 quickstart 시나리오 5.
 */
class CheckRateTest {

    @Test
    @DisplayName("주문 4건의 확인 항목 4·2·0·4 → 10/16 = 62.5% (spec US5 Independent Test)")
    void spec_vector_four_orders() {
        BigDecimal rate = CheckRate.of(4 + 2 + 0 + 4, 4);

        assertThat(rate).isEqualByComparingTo("0.6250");
        assertThat(CheckRate.toPct(rate)).isEqualByComparingTo("62.50");
    }

    @Test
    @DisplayName("seed penguin1 주문 3건 합 8 → 8/12 = 66.67% (나누어떨어지지 않는 경우)")
    void seed_fixture_vector_rounds_to_four_decimals() {
        BigDecimal rate = CheckRate.of(3 + 2 + 3, 3);

        // 0.66666… → 소수 4자리 HALF_UP. check_rate NUMERIC(5,4)에 그대로 들어간다
        assertThat(rate).isEqualByComparingTo("0.6667");
        assertThat(CheckRate.toPct(rate)).isEqualByComparingTo("66.67");
    }

    @Test
    @DisplayName("주문 0건은 0%가 아니라 null — 화면은 `—`를 그린다")
    void no_orders_is_null_not_zero() {
        assertThat(CheckRate.of(0, 0)).isNull();
        assertThat(CheckRate.toPct(null)).isNull();
    }

    @Test
    @DisplayName("한 건에서 넷 다 확인 → 100%")
    void all_four_checked_in_single_order() {
        BigDecimal rate = CheckRate.of(4, 1);

        assertThat(rate).isEqualByComparingTo("1.0000");
        assertThat(CheckRate.toPct(rate)).isEqualByComparingTo("100.00");
    }

    @Test
    @DisplayName("아무것도 확인하지 않은 주문만 있으면 0% — null과 구분된다")
    void nothing_checked_is_zero_not_null() {
        BigDecimal rate = CheckRate.of(0, 3);

        assertThat(rate).isEqualByComparingTo("0.0000");
        assertThat(CheckRate.toPct(rate)).isEqualByComparingTo("0.00");
    }

    @Test
    @DisplayName("확인율은 0~1을 벗어나지 않는다 — check_rate CHECK 제약과 같은 범위")
    void stays_within_schema_check_constraint() {
        for (long orders = 1; orders <= 25; orders++) {
            for (long sum = 0; sum <= orders * 4; sum++) {
                BigDecimal rate = CheckRate.of(sum, orders);
                assertThat(rate).isNotNull();
                assertThat(rate.doubleValue()).isBetween(0.0, 1.0);
            }
        }
    }
}
