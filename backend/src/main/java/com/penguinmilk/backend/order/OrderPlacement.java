package com.penguinmilk.backend.order;

import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import com.penguinmilk.backend.company.Company;
import com.penguinmilk.backend.company.CompanyRepository;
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
 * <p><b>US1 범위 = 매수만.</b> 매도({@code applySell}·{@code reduce}·증권거래세·{@code INSUFFICIENT_QTY})는
 * US4(T052·T053) — 그 경로 테스트(T049~T051) 선행 후.
 */
@Service
public class OrderPlacement {

    private final WalletRepository walletRepository;
    private final PositionRepository positionRepository;
    private final OrderRepository orderRepository;
    private final CompanyRepository companyRepository;
    private final QuoteService quoteService;
    private final FxGate fxGate;
    private final MarketHours marketHours;

    public OrderPlacement(WalletRepository walletRepository, PositionRepository positionRepository,
            OrderRepository orderRepository, CompanyRepository companyRepository, QuoteService quoteService,
            FxGate fxGate, MarketHours marketHours) {
        this.walletRepository = walletRepository;
        this.positionRepository = positionRepository;
        this.orderRepository = orderRepository;
        this.companyRepository = companyRepository;
        this.quoteService = quoteService;
        this.fxGate = fxGate;
        this.marketHours = marketHours;
    }

    /** 체결 1건의 결과 — 응답 조립에 필요한 값 모두. {@code fx}는 국내면 {@code null}. */
    public record Placed(Order order, Company company, int qtyBefore, int qtyAfter, long cashAfterKrw,
            FxQuote fx, TradingCost.Result cost) {
    }

    @Transactional
    public Placed execute(ConfirmRequest req, long userId) {
        if (!"buy".equals(req.side())) {
            throw new CustomError(ErrorCode.VALIDATION, "매도 체결은 아직 준비 중입니다");
        }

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

        TradingCost.Result cost = TradingCost.of("buy", company.getCurrency(), quote.price(), req.qty(), fxRate);

        // 잔고 차감 — settleKrw > 가용현금이면 Wallet.applyBuy가 INSUFFICIENT_CASH를 던진다(FR-006).
        wallet.applyBuy(cost.settleKrw());

        // 포지션 upsert (매수 위탁수수료 미포함 — Position.open/addBuy, FR-014).
        Position existing = positionRepository.findByWalletIdAndCompanyId(wallet.getId(), company.getId())
                .orElse(null);
        int qtyBefore = existing == null ? 0 : existing.getQty();
        if (existing == null) {
            positionRepository.save(
                    Position.open(wallet.getId(), company.getId(), req.qty(), quote.price(), fxRate));
        } else {
            existing.addBuy(req.qty(), quote.price(), fxRate);
        }
        int qtyAfter = qtyBefore + req.qty();

        // 주문 기록 — saw_* 4컬럼은 확정 시점 값(FR-007, T031). saveAndFlush로 UNIQUE 경합을 여기서 감지.
        Saw saw = req.saw();
        Order order = orderRepository.saveAndFlush(Order.record(
                userId, wallet.getId(), company.getId(), "buy", req.qty(),
                quote.price(), fxRate, cost.amountKrw(), cost.feeKrw(), cost.taxKrw(),
                saw.news(), saw.chart(), saw.volume(), saw.fin(), req.clientOrderId()));

        return new Placed(order, company, qtyBefore, qtyAfter, wallet.getCashKrw(), fx, cost);
    }
}
