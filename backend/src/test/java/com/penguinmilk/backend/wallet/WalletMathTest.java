package com.penguinmilk.backend.wallet;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import org.junit.jupiter.api.Test;

/**
 * 돈 경로 선행 테스트(헌법 IX, C1) — {@link Wallet#applyBuy(long)}·{@link Wallet#applySell(long)}.
 * data-model.md §1-2, FR-006·FR-025. 총 출금액/총 입금액 기준 현금 증감, 음수 잔고 불가.
 */
class WalletMathTest {

    private Wallet wallet(long cashKrw) {
        return new Wallet(1L, cashKrw);
    }

    @Test
    void applyBuy_deducts_total_withdrawal() {
        Wallet w = wallet(10_000_000L);
        w.applyBuy(213_632L); // quickstart 시나리오 1: 213,600 + 32
        assertThat(w.getCashKrw()).isEqualTo(9_786_368L);
    }

    @Test
    void applyBuy_may_drain_to_exactly_zero() {
        Wallet w = wallet(213_632L);
        w.applyBuy(213_632L);
        assertThat(w.getCashKrw()).isZero();
    }

    @Test
    void applyBuy_rejects_when_settle_exceeds_cash_and_leaves_balance_unchanged() {
        Wallet w = wallet(213_631L);
        assertThatThrownBy(() -> w.applyBuy(213_632L))
                .isInstanceOfSatisfying(CustomError.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.INSUFFICIENT_CASH));
        assertThat(w.getCashKrw()).isEqualTo(213_631L);
    }

    @Test
    void applySell_adds_total_deposit() {
        Wallet w = wallet(9_786_368L);
        w.applySell(284_330L); // quickstart 시나리오 4: 284,800 − 43 − 427
        assertThat(w.getCashKrw()).isEqualTo(10_070_698L);
    }
}
