package com.penguinmilk.backend.quote.stream;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 구독 장부 — 011 FR-007 · FR-013 · FR-032.
 *
 * <p><b>여기서 지키는 것은 "틈이 생기지 않는다"와 "죽은 연결이 남지 않는다"이다.</b>
 *
 * <p>앞엣것은 구독 변경 방식의 문제다. 전부 해제하고 새 목록으로 다시 구독하면 그 사이에 도착한
 * 값을 아무도 받지 못한다. 수십 밀리초짜리 틈이라 개발 중에는 드러나지 않고, 장중에만 값이
 * 한 번씩 빠진다. 그래서 차이만 반영한다.
 *
 * <p>뒤엣것은 수명의 문제다. 연결이 죽었는데 장부에 남아 있으면 아무에게도 닿지 않는 값을 계속
 * 만들고, 그 종목은 영영 "누군가 보고 있는" 상태로 남는다.
 */
class QuoteSubscriptionsTest {

    /** 받은 것을 모아 두는 구독자. 전파 계층은 이것이 웹소켓인지 테스트 더블인지 모른다(FR-008). */
    private static final class Recorder implements QuoteSubscriber {
        private final List<QuoteTick> received = new ArrayList<>();

        @Override
        public void onTick(QuoteTick tick) {
            received.add(tick);
        }
    }

    @Test
    @DisplayName("구독한 종목의 구독자로 잡힌다")
    void registers() {
        QuoteSubscriptions subs = new QuoteSubscriptions();
        Recorder a = new Recorder();

        subs.setSubscriptions(a, Set.of(1L, 2L));

        assertThat(subs.subscribersOf(1L)).containsExactly(a);
        assertThat(subs.subscribersOf(2L)).containsExactly(a);
        assertThat(subs.watchedCompanies()).containsExactlyInAnyOrder(1L, 2L);
    }

    @Test
    @DisplayName("같은 종목을 두 번 넣어도 한 번으로 센다")
    void idempotent() {
        QuoteSubscriptions subs = new QuoteSubscriptions();
        Recorder a = new Recorder();

        subs.setSubscriptions(a, Set.of(1L));
        subs.setSubscriptions(a, Set.of(1L));

        assertThat(subs.subscribersOf(1L)).hasSize(1);
        assertThat(subs.subscriptionCount()).isEqualTo(1);
    }

    @Test
    @DisplayName("차이만 반영한다 — 유지되는 종목의 구독은 건드리지 않는다")
    void appliesOnlyTheDifference() {
        QuoteSubscriptions subs = new QuoteSubscriptions();
        Recorder a = new Recorder();

        subs.setSubscriptions(a, Set.of(1L, 2L, 3L));
        Set<QuoteSubscriber> beforeChange = subs.subscribersOf(2L);

        subs.setSubscriptions(a, Set.of(2L, 3L, 4L));

        assertThat(subs.subscribersOf(1L)).isEmpty();
        assertThat(subs.subscribersOf(4L)).containsExactly(a);
        // 유지된 종목은 집합 객체가 그대로다 — 해제와 재구독을 거치지 않았다는 뜻이다.
        assertThat(subs.subscribersOf(2L)).isSameAs(beforeChange);
    }

    @Test
    @DisplayName("빈 목록으로 맞추면 전부 빠진다")
    void clearsWithEmptySet() {
        QuoteSubscriptions subs = new QuoteSubscriptions();
        Recorder a = new Recorder();
        subs.setSubscriptions(a, Set.of(1L, 2L));

        subs.setSubscriptions(a, Set.of());

        assertThat(subs.watchedCompanies()).isEmpty();
        assertThat(subs.subscriptionCount()).isZero();
    }

    @Test
    @DisplayName("연결이 끊기면 그 구독자의 구독이 전부 정리된다")
    void removesOnDisconnect() {
        QuoteSubscriptions subs = new QuoteSubscriptions();
        Recorder a = new Recorder();
        Recorder b = new Recorder();
        subs.setSubscriptions(a, Set.of(1L, 2L));
        subs.setSubscriptions(b, Set.of(2L));

        subs.remove(a);

        assertThat(subs.subscribersOf(1L)).isEmpty();
        assertThat(subs.subscribersOf(2L)).containsExactly(b);
    }

    @Test
    @DisplayName("아무도 보지 않는 종목은 장부에서 사라진다 — 빈 집합이 쌓이면 안 된다")
    void dropsEmptyEntries() {
        QuoteSubscriptions subs = new QuoteSubscriptions();
        Recorder a = new Recorder();
        subs.setSubscriptions(a, Set.of(7L));

        subs.remove(a);

        assertThat(subs.isWatched(7L)).isFalse();
        assertThat(subs.watchedCompanies()).isEmpty();
    }

    @Test
    @DisplayName("같은 종목을 여럿이 봐도 각자 잡힌다")
    void multipleSubscribersPerCompany() {
        QuoteSubscriptions subs = new QuoteSubscriptions();
        Recorder a = new Recorder();
        Recorder b = new Recorder();

        subs.setSubscriptions(a, Set.of(1L));
        subs.setSubscriptions(b, Set.of(1L));

        assertThat(subs.subscribersOf(1L)).containsExactlyInAnyOrder(a, b);
        assertThat(subs.subscriptionCount()).isEqualTo(2);
    }
}
