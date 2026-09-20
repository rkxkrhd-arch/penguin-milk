package com.penguinmilk.backend.order;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.penguinmilk.backend.company.Company;
import com.penguinmilk.backend.company.CompanyRepository;
import com.penguinmilk.backend.company.MetricRepository;
import com.penguinmilk.backend.fx.FxGate;
import com.penguinmilk.backend.fx.FxQuote;
import com.penguinmilk.backend.order.dto.ConfirmRequest;
import com.penguinmilk.backend.order.dto.Saw;
import com.penguinmilk.backend.quote.QuoteService;
import com.penguinmilk.backend.wallet.Order;
import com.penguinmilk.backend.wallet.OrderRepository;
import com.penguinmilk.backend.wallet.Position;
import com.penguinmilk.backend.wallet.PositionRepository;
import com.penguinmilk.backend.wallet.Wallet;
import com.penguinmilk.backend.wallet.WalletRepository;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.test.util.ReflectionTestUtils;

/**
 * 체결 코어의 인자화 (009 FR-030·FR-039 · plan-serving S5 · tasks S05).
 *
 * <p>여기서 굳히는 것은 하나다 — <b>{@link OrderPlacement#settle}은 가격·환율·체결 시각을 인자로
 * 받고, 그 셋 밖의 어디에서도 값을 읽지 않는다.</b> 그래야 실시간(현재가·현재 환율·서버 시각)과
 * 세션(주차 종가·주차 환율·주차 종료일)이 <b>같은 산식</b>으로 수수료·세금·평단을 만든다(헌법 IX).
 * 코어가 시계나 현재가를 몰래 읽으면 2020년 주차의 주문이 오늘 값으로 체결된다.
 *
 * <p>돈 경로의 실제 금액 검산(원 단위 사사오입·잔고 차감·멱등)은 {@code OrderServiceIT}·
 * {@code TradingCostTest}가 한다. 여기는 <b>어디서 값이 오는가</b>만 본다.
 */
@ExtendWith(MockitoExtension.class)
class OrderPlacementTest {

    private static final Instant SERVER_NOW = Instant.parse("2026-08-31T02:00:00Z"); // 11:00 KST
    private static final OffsetDateTime WEEK_END_2020 = OffsetDateTime.parse("2020-03-13T16:00:00-04:00");

    @Mock private WalletRepository walletRepository;
    @Mock private PositionRepository positionRepository;
    @Mock private OrderRepository orderRepository;
    @Mock private CompanyRepository companyRepository;
    @Mock private MetricRepository metricRepository;
    @Mock private QuoteService quoteService;
    @Mock private FxGate fxGate;
    @Mock private MarketHours marketHours;
    @Mock private Company nvda;

    private OrderPlacement placement;

    @BeforeEach
    void setUp() {
        placement = new OrderPlacement(walletRepository, positionRepository, orderRepository, companyRepository,
                metricRepository, quoteService, fxGate, marketHours, Clock.fixed(SERVER_NOW, ZoneOffset.UTC));
        when(orderRepository.saveAndFlush(any(Order.class))).thenAnswer(inv -> inv.getArgument(0));
    }

    private void stubUsCompany() {
        when(nvda.getId()).thenReturn(7L);
        when(nvda.getCurrency()).thenReturn("USD");
    }

    /** 지갑 엔티티는 id를 DB가 주므로 테스트에서만 직접 심는다 — Position.open이 walletId를 unbox한다. */
    private static Wallet wallet(long id, long userId, long cashKrw) {
        Wallet wallet = new Wallet(userId, cashKrw);
        ReflectionTestUtils.setField(wallet, "id", id);
        return wallet;
    }

    private static ConfirmRequest buy(int qty) {
        return new ConfirmRequest(7L, "buy", qty, UUID.randomUUID(), new Saw(true, false, true, false), List.of(3L));
    }

    private static ConfirmRequest sell(int qty) {
        return new ConfirmRequest(7L, "sell", qty, UUID.randomUUID(), new Saw(false, true, false, true), List.of());
    }

    /** 주차 시점 값 셋 — 2020-03-13 종가 200달러 · 환율 1,250 · 그 주차 종료일. */
    private static OrderPlacement.Fill weekFill() {
        return OrderPlacement.Fill.replay(new BigDecimal("200.0000"),
                new FxQuote(new BigDecimal("1250.0000"), WEEK_END_2020.minusHours(5), false),
                WEEK_END_2020, new BigDecimal("31.2"), null, 3);
    }

    @Test
    @DisplayName("★ 코어는 가격·환율·시각을 Fill에서만 읽는다 — 현재가·게이트·시계를 부르지 않는다")
    void settle_reads_price_fx_and_time_only_from_the_fill() {
        stubUsCompany();
        Wallet wallet = wallet(11L, 1L, 10_000_000L);
        when(positionRepository.findByWalletIdAndCompanyId(any(), any())).thenReturn(Optional.empty());

        OrderPlacement.Placed placed = placement.settle(wallet, nvda, buy(3), weekFill());

        Order order = placed.order();
        assertThat(order.getExecutedAt()).as("체결 시각은 주차 종료일이다 — 오늘이 아니다").isEqualTo(WEEK_END_2020);
        assertThat(order.getPriceLocal()).isEqualByComparingTo("200.0000");
        assertThat(order.getFxRate()).as("환산은 그 주차 환율이다(SC-010)").isEqualByComparingTo("1250.0000");
        assertThat(order.getAmountKrw()).as("200 × 3 × 1,250").isEqualTo(750_000L);
        assertThat(order.getMetricPer()).as("체결 시점 지표도 인자다").isEqualByComparingTo("31.2");
        assertThat(order.getMetricPbr()).isNull();
        assertThat(order.isMetricRecorded()).isTrue();
        assertThat(order.getReplayWeek()).as("어느 주차의 매매인지 남는다(FR-047)").isEqualTo(3);
        assertThat(placed.fx()).as("응답에 실리는 환율은 Fill이 준 그 값이다").isNotNull();
        assertThat(placed.fx().rate()).isEqualByComparingTo("1250.0000");

        verifyNoInteractions(quoteService, fxGate, marketHours, walletRepository, companyRepository, metricRepository);
    }

    @Test
    @DisplayName("같은 Fill이면 같은 결과 — 실시간과 세션이 한 산식을 쓴다(헌법 IX)")
    void the_same_fill_yields_the_same_money() {
        stubUsCompany();
        when(positionRepository.findByWalletIdAndCompanyId(any(), any())).thenReturn(Optional.empty());

        OrderPlacement.Placed a = placement.settle(wallet(11L, 1L, 10_000_000L), nvda, buy(3), weekFill());
        OrderPlacement.Placed b = placement.settle(wallet(22L, 2L, 10_000_000L), nvda, buy(3), weekFill());

        assertThat(a.cost()).isEqualTo(b.cost());
        assertThat(a.cashAfterKrw()).isEqualTo(b.cashAfterKrw());
        assertThat(a.order().getAmountKrw()).isEqualTo(b.order().getAmountKrw());
        assertThat(a.order().getFeeKrw()).isEqualTo(b.order().getFeeKrw());
        assertThat(a.order().getExecutedAt()).isEqualTo(b.order().getExecutedAt());
    }

    @Test
    @DisplayName("매도도 같은 코어다 — 보유 재검사·세금·잔고 가산이 Fill의 값으로 돈다")
    void sell_goes_through_the_same_core() {
        stubUsCompany();
        Wallet wallet = wallet(11L, 1L, 1_000_000L);
        Position held = Position.open(0L, 7L, 5, new BigDecimal("180.5000"), new BigDecimal("1380.0000"));
        when(positionRepository.findByWalletIdAndCompanyId(any(), any())).thenReturn(Optional.of(held));

        OrderPlacement.Placed placed = placement.settle(wallet, nvda, sell(2), weekFill());

        assertThat(placed.qtyBefore()).isEqualTo(5);
        assertThat(placed.qtyAfter()).isEqualTo(3);
        assertThat(placed.avgPriceLocalBefore()).isEqualByComparingTo("180.5000");
        assertThat(placed.order().getAmountKrw()).as("200 × 2 × 1,250").isEqualTo(500_000L);
        assertThat(placed.order().getTaxKrw()).as("미국 매도는 SEC 수수료가 붙는다").isGreaterThan(0L);
        assertThat(wallet.getCashKrw()).isEqualTo(1_000_000L + placed.cost().settleKrw());
        assertThat(placed.order().getExecutedAt()).isEqualTo(WEEK_END_2020);
    }

    @Test
    @DisplayName("실시간 경로는 지금 값 셋을 모아 코어에 넘긴다 — 시각은 벽시계가 아니라 주입 시계다")
    void live_path_collects_now_values_from_the_injected_clock() {
        stubUsCompany();
        Wallet live = wallet(11L, 1L, 10_000_000L);
        when(walletRepository.findForUpdateByUserIdAndKind(1L, Wallet.KIND_LIVE)).thenReturn(Optional.of(live));
        when(companyRepository.findById(7L)).thenReturn(Optional.of(nvda));
        when(nvda.getMarket()).thenReturn("US");
        when(marketHours.isOpen("US")).thenReturn(true);
        when(quoteService.getQuote(nvda)).thenReturn(new QuoteService.Quote(7L, new BigDecimal("210.0000"), "USD",
                OffsetDateTime.now(), 15, null, null));
        FxQuote nowFx = new FxQuote(new BigDecimal("1380.0000"), OffsetDateTime.now(), false);
        when(fxGate.getUsdKrwRate()).thenReturn(nowFx);
        when(metricRepository.findSnapshot(anyLong())).thenReturn(null);
        when(positionRepository.findByWalletIdAndCompanyId(any(), any())).thenReturn(Optional.empty());

        OrderPlacement.Placed placed = placement.execute(buy(1), 1L);

        assertThat(placed.order().getExecutedAt().toInstant()).isEqualTo(SERVER_NOW);
        assertThat(placed.order().getPriceLocal()).isEqualByComparingTo("210.0000");
        assertThat(placed.order().getFxRate()).isEqualByComparingTo("1380.0000");
        assertThat(placed.fx()).isSameAs(nowFx);
        assertThat(placed.order().getMetricPer()).as("자료 없는 종목은 null — 0으로 채우지 않는다(헌법 II)").isNull();
        assertThat(placed.order().getReplayWeek()).as("실시간 주문에는 주차가 없다").isNull();
    }

    @Test
    @DisplayName("국내 종목은 환율 1이고 fx는 null이다 — 환율 게이트를 부를 일이 없다")
    void domestic_fill_has_no_fx() {
        Company samsung = org.mockito.Mockito.mock(Company.class);
        when(samsung.getId()).thenReturn(1L);
        when(samsung.getCurrency()).thenReturn("KRW");
        when(positionRepository.findByWalletIdAndCompanyId(any(), any())).thenReturn(Optional.empty());
        OrderPlacement.Fill fill = OrderPlacement.Fill.live(new BigDecimal("71000.0000"), null, WEEK_END_2020, null, null);

        OrderPlacement.Placed placed = placement.settle(wallet(11L, 1L, 10_000_000L), samsung,
                new ConfirmRequest(1L, "buy", 2, UUID.randomUUID(), new Saw(true, true, true, true), null), fill);

        assertThat(placed.fx()).isNull();
        assertThat(placed.order().getFxRate()).isEqualByComparingTo(BigDecimal.ONE);
        assertThat(placed.order().getAmountKrw()).isEqualTo(142_000L);
        verifyNoInteractions(fxGate);
    }
}
