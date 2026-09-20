package com.penguinmilk.backend.quote.stream;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 컨플레이션 — 011 FR-006 · SC-003.
 *
 * <p><b>여기서 지키는 것은 두 가지다.</b> 버퍼가 종목 수를 넘지 않는 것과, 남는 값이 그 구간의
 * <b>마지막</b> 값인 것이다. 앞엣것이 깨지면 장중에 메모리가 자라고, 뒤엣것이 깨지면 화면이 최신가
 * 대신 중간 어딘가의 값을 보여 준다.
 *
 * <p>중간 값을 버려도 되는 이유는 시세가 최신 값만 의미 있는 데이터이기 때문이다. 체결 내역처럼
 * 쌓이는 데이터였다면 같은 최적화를 할 수 없다.
 */
class QuoteConflatorTest {

    private static QuoteTick tick(long companyId, String price, long epochSecond) {
        return new QuoteTick(companyId, new BigDecimal(price), new BigDecimal("70000"), "KRW", 0,
                Instant.ofEpochSecond(epochSecond));
    }

    @Test
    @DisplayName("같은 종목이 여러 번 와도 한 건만 나가고, 그 값은 마지막 것이다")
    void keepsOnlyTheLatest() {
        QuoteConflator conflator = new QuoteConflator();

        for (int i = 1; i <= 100; i++) {
            conflator.accept(tick(1L, String.valueOf(70000 + i), i));
        }

        assertThat(conflator.pendingCount()).isEqualTo(1);

        List<QuoteTick> drained = conflator.drain();
        assertThat(drained).hasSize(1);
        assertThat(drained.get(0).price()).isEqualByComparingTo("70100");
    }

    @Test
    @DisplayName("버퍼 크기가 종목 수를 넘지 않는다 — 넘으면 맵이 아니라 큐가 된 것이다")
    void bufferNeverExceedsCompanyCount() {
        QuoteConflator conflator = new QuoteConflator();

        for (int round = 0; round < 50; round++) {
            for (long companyId = 1; companyId <= 48; companyId++) {
                conflator.accept(tick(companyId, "100", round + 1));
            }
        }

        assertThat(conflator.pendingCount()).isEqualTo(48);
        assertThat(conflator.drain()).hasSize(48);
    }

    @Test
    @DisplayName("낡은 값은 최신 값을 덮지 않는다")
    void olderDoesNotOverwrite() {
        QuoteConflator conflator = new QuoteConflator();

        conflator.accept(tick(1L, "71500", 200));
        boolean applied = conflator.accept(tick(1L, "70000", 100));

        assertThat(applied).isFalse();
        assertThat(conflator.drain().get(0).price()).isEqualByComparingTo("71500");
    }

    @Test
    @DisplayName("버린 개수를 센다 — 컨플레이션이 실제로 동작하는지 보는 지표다")
    void countsDropped() {
        QuoteConflator conflator = new QuoteConflator();

        conflator.accept(tick(1L, "100", 300));
        conflator.accept(tick(1L, "100", 100));
        conflator.accept(tick(1L, "100", 200));

        assertThat(conflator.droppedCount()).isEqualTo(2);
    }

    @Test
    @DisplayName("비운 뒤에는 아무것도 남지 않는다")
    void drainEmptiesTheBuffer() {
        QuoteConflator conflator = new QuoteConflator();
        conflator.accept(tick(1L, "100", 1));

        assertThat(conflator.drain()).hasSize(1);
        assertThat(conflator.drain()).isEmpty();
        assertThat(conflator.pendingCount()).isZero();
    }

    @Test
    @DisplayName("비운 뒤에 온 값은 다음 차례에 나간다 — 플러시 중 도착한 값이 사라지지 않는다")
    void acceptsAfterDrain() {
        QuoteConflator conflator = new QuoteConflator();
        conflator.accept(tick(1L, "100", 1));
        conflator.drain();

        conflator.accept(tick(1L, "200", 2));

        assertThat(conflator.drain()).singleElement()
                .extracting(QuoteTick::price)
                .satisfies(p -> assertThat((BigDecimal) p).isEqualByComparingTo("200"));
    }
}
