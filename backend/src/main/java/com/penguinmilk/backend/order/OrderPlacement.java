package com.penguinmilk.backend.order;

import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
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
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 체결의 원자 코어(FR-002·006·007·008, research.md R-03). 하나의 {@link Transactional}에서
 * 지갑 행 잠금 → 확정 시점 재검사 → 비용 계산 → {@code wallet}·{@code position}·{@code orders} 갱신.
 *
 * <p>멱등·이벤트 발행·응답 조립은 {@link OrderService}가 트랜잭션 <b>밖</b>에서 감싼다 —
 * {@code client_order_id} UNIQUE 경합({@code DataIntegrityViolationException})은 여기서 flush 시 나고
 * 트랜잭션이 롤백된 뒤 {@code OrderService}가 잡는다.
 *
 * <p>매수·매도 모두(US1·US4). 매도는 {@code wallet.applySell} · {@code position.reduce}(전량 매도 시 행 삭제 —
 * {@code reduce()}로 {@code qty=0}을 만들면 {@code CHECK (qty > 0)}에 걸리므로 삭제로 대신한다) ·
 * {@code orders.tax_krw}(증권거래세/SEC) 저장 · 보유 부족 시 {@code 409 INSUFFICIENT_QTY}.
 */
@Service
public class OrderPlacement {

    private final WalletRepository walletRepository;
    private final PositionRepository positionRepository;
    private final OrderRepository orderRepository;
    private final CompanyRepository companyRepository;
    private final MetricRepository metricRepository;
    private final QuoteService quoteService;
    private final FxGate fxGate;
    private final MarketHours marketHours;

    public OrderPlacement(WalletRepository walletRepository, PositionRepository positionRepository,
            OrderRepository orderRepository, CompanyRepository companyRepository,
            MetricRepository metricRepository, QuoteService quoteService,
            FxGate fxGate, MarketHours marketHours) {
        this.walletRepository = walletRepository;
        this.positionRepository = positionRepository;
        this.orderRepository = orderRepository;
        this.companyRepository = companyRepository;
        this.metricRepository = metricRepository;
        this.quoteService = quoteService;
        this.fxGate = fxGate;
        this.marketHours = marketHours;
    }

    /**
     * 체결 1건의 결과 — 응답 조립에 필요한 값 모두. {@code fx}는 국내면 {@code null}.
     *
     * @param avgPriceLocalBefore 체결 <b>직전</b> 포지션 평단(신규 매수면 {@code null}).
     *                            컷인 ④ 익절률 판정에 쓴다(T065) — 전량 매도로 행이 사라져도 값이 남게.
     */
    public record Placed(Order order, Company company, int qtyBefore, int qtyAfter, long cashAfterKrw,
            FxQuote fx, TradingCost.Result cost, BigDecimal avgPriceLocalBefore) {
    }

    @Transactional
    public Placed execute(ConfirmRequest req, long userId) {
        boolean sell = "sell".equals(req.side()); // side는 @Pattern(buy|sell)이 이미 검증

        Wallet wallet = walletRepository.findForUpdateByUserIdAndKind(userId, Wallet.KIND_LIVE)
                .orElseThrow(() -> new CustomError(ErrorCode.NOT_FOUND, "지갑을 찾을 수 없습니다"));
        Company company = companyRepository.findById(req.companyId())
                .orElseThrow(() -> new CustomError(ErrorCode.NOT_FOUND, "종목을 찾을 수 없습니다"));
        boolean us = "USD".equals(company.getCurrency());

        // 확정 시점 재검사 — 확인 다이얼로그 사이 값이 바뀌었을 수 있다(R-03).
        if (!marketHours.isOpen(company.getMarket())) {
            throw new CustomError(ErrorCode.MARKET_CLOSED);
        }
        QuoteService.Quote quote = quoteService.getQuote(company); // 실패 시 503 QUOTE_UNAVAILABLE
        FxQuote fx = null;
        BigDecimal fxRate = BigDecimal.ONE;
        if (us) {
            fx = fxGate.getUsdKrwRate(); // 성공값 전무면 503 FX_UNAVAILABLE
            fxRate = fx.rate();
        }

        TradingCost.Result cost = TradingCost.of(req.side(), company.getCurrency(), quote.price(), req.qty(), fxRate);

        Position position = positionRepository.findByWalletIdAndCompanyId(wallet.getId(), company.getId())
                .orElse(null);
        int qtyBefore = position == null ? 0 : position.getQty();
        // addBuy가 평단을 바꾸기 전에, 전량 매도로 행이 사라지기 전에 붙잡아 둔다(컷인 ④).
        BigDecimal avgPriceLocalBefore = position == null ? null : position.getAvgPriceLocal();
        int qtyAfter;

        if (sell) {
            // 확정 시점 보유 재검사(FR-014).
            if (position == null || position.getQty() < req.qty()) {
                throw new CustomError(ErrorCode.INSUFFICIENT_QTY);
            }
            wallet.applySell(cost.settleKrw()); // 총 입금액 = amount − fee − tax
            qtyAfter = qtyBefore - req.qty();
            if (qtyAfter == 0) {
                positionRepository.delete(position); // 전량 매도 — reduce()로 qty=0 만들면 CHECK 위반
            } else {
                position.reduce(req.qty()); // 평단·평균 환율 불변(R-08)
            }
        } else {
            // 잔고 차감 — settleKrw > 가용현금이면 Wallet.applyBuy가 INSUFFICIENT_CASH를 던진다(FR-006).
            wallet.applyBuy(cost.settleKrw());
            // 포지션 upsert (매수 위탁수수료 미포함 — Position.open/addBuy, FR-014).
            if (position == null) {
                positionRepository.save(
                        Position.open(wallet.getId(), company.getId(), req.qty(), quote.price(), fxRate));
            } else {
                position.addBuy(req.qty(), quote.price(), fxRate);
            }
            qtyAfter = qtyBefore + req.qty();
        }

        /*
         * 체결 시점 지표 (FR-030, V5). `financial_snapshot`은 `company_id`가 PK라 조회 한 번이고,
         * **같은 트랜잭션 안에서 읽는다** — 밖에서 읽으면 그 사이 새벽 정규화가 덮어써 체결에
         * 실린 수와 저장된 수가 갈릴 수 있다.
         *
         * 행이 없는 종목은 자료가 없는 것이다. 0으로 채우지 않는다(헌법 II).
         */
        MetricRepository.SnapshotRow metrics = metricRepository.findSnapshot(company.getId());

        // 주문 기록 — saw_* 4컬럼과 연 토픽 id는 FR-007, 지표는 FR-030. 모두 확정 시점 값이다(T031).
        // saveAndFlush로 UNIQUE 경합을 여기서 감지.
        Saw saw = req.saw();
        Order order = orderRepository.saveAndFlush(Order.record(
                userId, wallet.getId(), company.getId(), req.side(), req.qty(),
                quote.price(), fxRate, cost.amountKrw(), cost.feeKrw(), cost.taxKrw(),
                saw.news(), saw.chart(), saw.volume(), saw.fin(), req.sawNewsTopicIds(),
                metrics == null ? null : metrics.getPer(),
                metrics == null ? null : metrics.getPbr(),
                req.clientOrderId()));

        return new Placed(order, company, qtyBefore, qtyAfter, wallet.getCashKrw(), fx, cost,
                avgPriceLocalBefore);
    }
}
