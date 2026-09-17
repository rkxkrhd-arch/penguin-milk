package com.penguinmilk.backend.wallet.stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.penguinmilk.backend.quote.stream.QuoteTick;
import com.penguinmilk.backend.wallet.AssetValuationService;
import com.penguinmilk.backend.wallet.PositionRepository;
import com.penguinmilk.backend.wallet.WalletService;
import java.io.IOException;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

/**
 * 자산 재계산 대상 선별과 전송 — 011 FR-020·FR-021.
 *
 * <p><b>여기서 지키는 것은 "안 보는 사람의 자산을 계산하지 않는다"이다.</b> 시세는 장중에 초당
 * 수십 번 움직이는데, 그때마다 그 종목 보유자 전원을 평가하면 사용자가 늘수록 계산이 곱으로 는다.
 * 접속 중인 사람만, 그 종목을 들고 있을 때만 계산한다.
 *
 * <p>그리고 <b>같은 지갑을 한 주기에 여러 번 계산하지 않는다.</b> 한 묶음에 그 사람의 보유 종목이
 * 셋 들어 있어도 자산은 한 번만 계산해 한 번만 보낸다.
 */
class AssetPushServiceTest {

    private AssetStreamRegistry registry;
    private PositionRepository positions;
    private WalletService walletService;
    private AssetPushService service;

    /** 보낸 이벤트를 세는 가짜 방출기. */
    private static final class RecordingEmitter extends SseEmitter {
        final List<Object> sent = new ArrayList<>();
        boolean fail;

        @Override
        public void send(SseEmitter.SseEventBuilder builder) throws IOException {
            if (fail) {
                throw new IOException("끊겼다");
            }
            sent.add(builder);
        }
    }

    private static QuoteTick tick(long companyId) {
        return new QuoteTick(companyId, new BigDecimal("100"), new BigDecimal("100"), "KRW", 0,
                Instant.ofEpochSecond(1));
    }

    private static AssetValuationService.Valuation valuation(long total) {
        return new AssetValuationService.Valuation(total, 0, total, 0, BigDecimal.ZERO, 0, 0,
                BigDecimal.ZERO, null, OffsetDateTime.now(), List.of());
    }

    @BeforeEach
    void setUp() {
        registry = new AssetStreamRegistry();
        positions = mock(PositionRepository.class);
        walletService = mock(WalletService.class);
        when(walletService.myWallet(anyLong())).thenReturn(valuation(10_000_000L));
        service = new AssetPushService(registry, positions, walletService);
    }

    private RecordingEmitter connect(long userId, long walletId) {
        RecordingEmitter emitter = new RecordingEmitter();
        registry.add(userId, walletId, emitter);
        return emitter;
    }

    @Test
    @DisplayName("아무도 접속하지 않았으면 질의조차 하지 않는다")
    void noQueryWithoutConnections() {
        service.onTicks(List.of(tick(1L)));

        verify(positions, never()).findWalletIdsHolding(any(), any());
    }

    @Test
    @DisplayName("접속 중인 지갑 안에서만 보유자를 찾는다 — 두 조건을 함께 건다")
    void asksOnlyAboutConnectedWallets() {
        connect(7L, 70L);
        when(positions.findWalletIdsHolding(any(), any())).thenReturn(List.of(70L));

        service.onTicks(List.of(tick(1L), tick(2L)));

        ArgumentCaptor<Collection<Long>> companies = ArgumentCaptor.forClass(Collection.class);
        ArgumentCaptor<Collection<Long>> wallets = ArgumentCaptor.forClass(Collection.class);
        verify(positions).findWalletIdsHolding(companies.capture(), wallets.capture());
        assertThat(companies.getValue()).containsExactlyInAnyOrder(1L, 2L);
        assertThat(wallets.getValue()).containsExactly(70L);
    }

    @Test
    @DisplayName("묶음 하나에 질의도 한 번이다 — 틱마다 던지면 장중에 초당 수십 번이 된다")
    void queriesOncePerBatch() {
        connect(7L, 70L);
        when(positions.findWalletIdsHolding(any(), any())).thenReturn(List.of());

        service.onTicks(List.of(tick(1L), tick(2L), tick(3L), tick(4L)));

        verify(positions, times(1)).findWalletIdsHolding(any(), any());
    }

    @Test
    @DisplayName("보유자면 계산해서 보낸다")
    void pushesToHolder() {
        RecordingEmitter emitter = connect(7L, 70L);
        when(positions.findWalletIdsHolding(any(), any())).thenReturn(List.of(70L));

        service.onTicks(List.of(tick(1L)));
        service.flush();

        assertThat(emitter.sent).hasSize(1);
        assertThat(service.pushedCount()).isEqualTo(1);
    }

    @Test
    @DisplayName("보유하지 않은 종목의 시세는 아무 계산도 일으키지 않는다")
    void ignoresNonHolder() {
        RecordingEmitter emitter = connect(7L, 70L);
        when(positions.findWalletIdsHolding(any(), any())).thenReturn(List.of());

        service.onTicks(List.of(tick(99L)));
        service.flush();

        assertThat(emitter.sent).isEmpty();
        verify(walletService, never()).myWallet(anyLong());
    }

    @Test
    @DisplayName("같은 지갑이 한 주기에 여러 번 지목돼도 계산은 한 번이다")
    void conflatesPerWallet() {
        connect(7L, 70L);
        when(positions.findWalletIdsHolding(any(), any())).thenReturn(List.of(70L));

        service.onTicks(List.of(tick(1L)));
        service.onTicks(List.of(tick(2L)));
        service.onTicks(List.of(tick(3L)));
        service.flush();

        verify(walletService, times(1)).myWallet(7L);
    }

    @Test
    @DisplayName("비운 뒤에는 같은 값을 또 보내지 않는다")
    void flushClearsDirty() {
        connect(7L, 70L);
        when(positions.findWalletIdsHolding(any(), any())).thenReturn(List.of(70L));

        service.onTicks(List.of(tick(1L)));
        service.flush();
        service.flush();

        verify(walletService, times(1)).myWallet(7L);
    }

    @Test
    @DisplayName("한 사람이 탭을 여럿 열면 전부에게 같은 값이 간다")
    void pushesToEveryTab() {
        RecordingEmitter first = connect(7L, 70L);
        RecordingEmitter second = connect(7L, 70L);
        when(positions.findWalletIdsHolding(any(), any())).thenReturn(List.of(70L));

        service.onTicks(List.of(tick(1L)));
        service.flush();

        assertThat(first.sent).hasSize(1);
        assertThat(second.sent).hasSize(1);
        verify(walletService, times(1)).myWallet(7L);
    }

    @Test
    @DisplayName("한 연결이 끊겨 있어도 다른 연결은 받고, 끊긴 쪽만 장부에서 내려간다")
    void oneBrokenConnectionDoesNotStopTheRest() {
        RecordingEmitter broken = connect(7L, 70L);
        RecordingEmitter healthy = connect(7L, 70L);
        broken.fail = true;
        when(positions.findWalletIdsHolding(any(), any())).thenReturn(List.of(70L));

        service.onTicks(List.of(tick(1L)));
        service.flush();

        assertThat(healthy.sent).hasSize(1);
        assertThat(registry.connectionCount()).isEqualTo(1);
    }

    @Test
    @DisplayName("계산 전에 끊겼으면 계산하지 않는다")
    void skipsIfDisconnectedBeforeFlush() {
        RecordingEmitter emitter = connect(7L, 70L);
        when(positions.findWalletIdsHolding(any(), any())).thenReturn(List.of(70L));
        service.onTicks(List.of(tick(1L)));

        registry.connectionsOf(70L).forEach(registry::remove);
        service.flush();

        assertThat(emitter.sent).isEmpty();
        verify(walletService, never()).myWallet(anyLong());
    }

    @Test
    @DisplayName("평가가 실패해도 다음 지갑은 계속 처리한다")
    void oneFailedValuationDoesNotStopTheRest() {
        connect(7L, 70L);
        RecordingEmitter second = connect(8L, 80L);
        when(positions.findWalletIdsHolding(any(), any())).thenReturn(List.of(70L, 80L));
        when(walletService.myWallet(7L)).thenThrow(new IllegalStateException("평가 실패"));

        service.onTicks(List.of(tick(1L)));
        service.flush();

        assertThat(second.sent).hasSize(1);
    }
/**
     * 상한을 넘으면 <b>가장 오래된 연결부터</b> 고른다 (FR-029). 고르기만 하고 끊지는 않는다 —
     * 끊는 방법은 전송이 아는 일이라 장부는 전송을 모르는 채로 둔다.
     */
    @Test
    @DisplayName("지갑당 상한을 넘은 만큼 가장 오래 붙어 있던 것부터 고른다")
    void picksOldestOverCap() {
        RecordingEmitter first = connect(7L, 70L);
        RecordingEmitter second = connect(7L, 70L);
        connect(7L, 70L);

        var over = registry.overCap(70L, 1);

        assertThat(over).hasSize(2);
        assertThat(over.stream().map(c -> c.emitter()).toList())
                .as("먼저 붙은 둘이 나간다").containsExactly(first, second);
    }

    @Test
    @DisplayName("상한 안이면 아무도 고르지 않는다")
    void nothingUnderCap() {
        connect(7L, 70L);

        assertThat(registry.overCap(70L, 2)).isEmpty();
        assertThat(registry.overCap(70L, 0)).as("0은 상한을 걸지 않는다는 뜻이다").isEmpty();
    }

    @Test
    @DisplayName("인스턴스 상한은 지갑을 가리지 않고 오래된 것부터 고른다")
    void instanceCapSpansWallets() {
        RecordingEmitter oldest = connect(7L, 70L);
        connect(8L, 80L);
        connect(9L, 90L);

        var over = registry.overCapAcrossInstance(2);

        assertThat(over).hasSize(1);
        assertThat(over.get(0).emitter()).isEqualTo(oldest);
    }
}
