package com.penguinmilk.backend.quote.stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.math.BigDecimal;
import java.time.Instant;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 시세의 순서 판정 — 011 FR-014.
 *
 * <p><b>여기서 지키는 것은 "뒤로 가지 않는다"이다.</b> 도착 순서를 믿으면 화면 숫자가 뒤로 간다 —
 * 수집기가 재연결하면서 옛 값을 다시 보내고, 주기 조회와 실시간이 같은 구간을 겹쳐 물어 오고,
 * 컨슈머가 재시작하면 밀렸던 것이 한꺼번에 온다. 사용자에게는 가격이 잠깐 과거로 튀는 것으로
 * 보이고, 그 순간 매수 버튼을 누르면 틀린 값으로 주문한다.
 */
class TickOrderingTest {

    private static QuoteTick at(long epochSecond) {
        return new QuoteTick(1L, new BigDecimal("71500"), new BigDecimal("70800"), "KRW", 0,
                Instant.ofEpochSecond(epochSecond));
    }

    @Test
    @DisplayName("기준 시각이 뒤면 새롭다")
    void newerWins() {
        assertThat(at(200).isNewerThan(at(100))).isTrue();
    }

    @Test
    @DisplayName("기준 시각이 앞이면 새롭지 않다 — 늦게 도착해도 낡은 값이다")
    void olderLoses() {
        assertThat(at(100).isNewerThan(at(200))).isFalse();
    }

    @Test
    @DisplayName("기준 시각이 같으면 새롭지 않다 — 같은 값으로 갈아 끼우면 빈 갱신이 전원에게 나간다")
    void sameInstantIsNotNewer() {
        assertThat(at(100).isNewerThan(at(100))).isFalse();
    }

    @Test
    @DisplayName("가진 것이 없으면 무엇이든 새롭다")
    void anythingBeatsNothing() {
        assertThat(at(1).isNewerThan(null)).isTrue();
    }

    @Test
    @DisplayName("기준 시각이 없는 값은 만들 수 없다 — 순서를 판정할 방법이 사라진다")
    void asOfIsRequired() {
        assertThatThrownBy(() -> new QuoteTick(1L, BigDecimal.ONE, BigDecimal.ONE, "KRW", 0, null))
                .isInstanceOf(IllegalArgumentException.class);
    }
}
