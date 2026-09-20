package com.penguinmilk.backend.replay;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.penguinmilk.backend.common.observability.Metrics;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 009 S50 — 게이트는 커서 이후 값을 만나면 빈 값으로 대체하지 않고 실패하며 지표를 올린다(FR-036). */
class ReplayGateTest {

    private final SimpleMeterRegistry registry = new SimpleMeterRegistry();
    private final ReplayGate gate = new ReplayGate(new Metrics(registry));
    private final AsOfCursor cursor = new AsOfCursor(1L, "run", 1L, 3, 8, LocalDate.of(2020, 3, 13));

    private double leaks() {
        return registry.get("replay_asof_leak_total").counter().count();
    }

    @Test
    @DisplayName("커서 이하는 그대로 통과하고 지표는 0이다")
    void passesDatesOnOrBeforeCursor() {
        assertThat(gate.check(cursor, LocalDate.of(2020, 3, 13), "x")).isEqualTo(LocalDate.of(2020, 3, 13));
        assertThat(gate.check(cursor, LocalDate.of(2020, 3, 9), "x")).isEqualTo(LocalDate.of(2020, 3, 9));
        assertThat(gate.check(cursor, (LocalDate) null, "x")).as("값 없음은 누출이 아니다").isNull();
        assertThat(leaks()).isZero();
    }

    @Test
    @DisplayName("★ 커서 이후 날짜는 예외 + replay_asof_leak_total +1")
    void failsClosedOnFutureDate() {
        assertThatThrownBy(() -> gate.check(cursor, LocalDate.of(2020, 3, 14), "price.tradeDate"))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("price.tradeDate");
        assertThat(leaks()).isEqualTo(1.0);
    }

    @Test
    @DisplayName("시각 값은 KST 날짜로 접어 본다 — 종료일 23:59 KST 고시는 통과, 다음 날 00:01은 실패")
    void checksTimestampsByKstDate() {
        assertThat(gate.check(cursor, OffsetDateTime.parse("2020-03-13T23:59:00+09:00"), "fx.asOf")).isNotNull();
        assertThatThrownBy(() -> gate.check(cursor, OffsetDateTime.parse("2020-03-14T00:01:00+09:00"), "fx.asOf"))
                .isInstanceOf(IllegalStateException.class);
    }
}
