package com.penguinmilk.backend.replay;

import com.penguinmilk.backend.common.config.MarketInfoText;
import com.penguinmilk.backend.common.config.TradingCostRates;
import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import com.penguinmilk.backend.company.Company;
import com.penguinmilk.backend.company.CompanyRepository;
import com.penguinmilk.backend.fx.FxQuote;
import com.penguinmilk.backend.order.CapitalGains;
import com.penguinmilk.backend.order.Idempotency;
import com.penguinmilk.backend.order.MaxQuantity;
import com.penguinmilk.backend.order.OrderPlacement;
import com.penguinmilk.backend.order.OrderService;
import com.penguinmilk.backend.order.PriceBasis;
import com.penguinmilk.backend.order.TradingCost;
import com.penguinmilk.backend.order.dto.CapitalGainsView;
import com.penguinmilk.backend.order.dto.CompanyRef;
import com.penguinmilk.backend.order.dto.ConfirmRequest;
import com.penguinmilk.backend.order.dto.OrderPreviewResponse;
import com.penguinmilk.backend.order.dto.OrderResultResponse;
import com.penguinmilk.backend.order.dto.PreviewRequest;
import com.penguinmilk.backend.order.dto.Saw;
import com.penguinmilk.backend.replay.calc.WeekTime;
import com.penguinmilk.backend.replay.dto.AsOfBadge;
import com.penguinmilk.backend.replay.dto.ReplayOrderPanel;
import com.penguinmilk.backend.wallet.Order;
import com.penguinmilk.backend.wallet.OrderRepository;
import com.penguinmilk.backend.wallet.Position;
import com.penguinmilk.backend.wallet.PositionRepository;
import com.penguinmilk.backend.wallet.Wallet;
import com.penguinmilk.backend.wallet.WalletRepository;
import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;

/**
 * 세션 주문 — 패널·확인·확정(009 FR-030·FR-034·FR-039 · S57~S60).
 *
 * <p>1차 {@code OrderService}에 분기를 넣지 않고 경로를 나눈 이유(FR-036): 그 경로는 현재가·현재 환율·서버
 * 시각을 읽고 live 지갑을 잠근다. 인자 하나로 갈리는 분기를 넣으면 커서 없는 체결이 조용히 가능해진다.
 * 여기서는 <b>가격 = 커서 이하 마지막 종가, 환율 = 커서 시점 게이트 값, 시각 = 주차 종료일 16:00 뉴욕</b>을
 * {@code Fill}에 담아 같은 코어({@code OrderPlacement.settle})에 넘긴다 — 수수료·세금·평단은 한 산식이다
 * (헌법 IX). 랭킹 갱신·이벤트 발행은 없다(FR-048).
 */
@Service
public class ReplayOrderService {

    private final ReplaySessionService sessions;
    private final ReplayWeekService weeks;
    private final ReplayQueryRepository queries;
    private final ReplayValuationService valuation;
    private final ReplayOrderExecutor executor;
    private final CompanyRepository companies;
    private final WalletRepository wallets;
    private final PositionRepository positions;
    private final OrderRepository orders;
    private final Idempotency idempotency;

    public ReplayOrderService(ReplaySessionService sessions, ReplayWeekService weeks, ReplayQueryRepository queries,
            ReplayValuationService valuation, ReplayOrderExecutor executor, CompanyRepository companies,
            WalletRepository wallets, PositionRepository positions, OrderRepository orders, Idempotency idempotency) {
        this.sessions = sessions;
        this.weeks = weeks;
        this.queries = queries;
        this.valuation = valuation;
        this.executor = executor;
        this.companies = companies;
        this.wallets = wallets;
        this.positions = positions;
        this.orders = orders;
        this.idempotency = idempotency;
    }

    /** 체결 결과 + HTTP 상태 구분(신규 201 / 재도착 200) — 1차와 같은 모양. */
    public record PlacedResult(OrderResultResponse body, boolean created) {
    }

    // ── 패널 ──────────────────────────────────────────────────────

    public ReplayOrderPanel panel(long userId, long sessionId, long companyId) {
        ReplaySession session = sessions.requireActive(userId, sessionId);
        AsOfCursor cursor = session.cursor();
        Company company = requireCompany(companyId);
        boolean tradable = tradable(session, cursor);

        Wallet wallet = wallets.findById(cursor.walletId())
                .orElseThrow(() -> new IllegalStateException("회차 지갑이 없다: " + cursor.walletId()));
        int holding = positions.findByWalletIdAndCompanyId(cursor.walletId(), companyId)
                .map(Position::getQty).orElse(0);

        ReplayQueryRepository.CloseRow close = valuation.closesAt(cursor, cursor.weekEndOn(), List.of(companyId))
                .get(companyId);
        FxQuote fx = valuation.fxAt(cursor, cursor.weekEndOn());
        // 국내 종목은 원화 그대로라 환율을 곱하지 않는다 — 1차 OrderPanelService와 같은 분기다.
        boolean us = "USD".equals(company.getCurrency());
        BigDecimal commission = us ? TradingCostRates.US_COMMISSION : TradingCostRates.KR_COMMISSION;
        BigDecimal rate = us ? fx.rate() : BigDecimal.ONE;
        Integer maxBuy = close == null ? null : MaxQuantity.forBuy(wallet.getCashKrw(), close.getCloseLocal(), commission, rate);

        return new ReplayOrderPanel(AsOfBadge.of(cursor), tradable, CompanyRef.of(company),
                close == null ? null : close.getCloseLocal(), fx, wallet.getCashKrw(), holding, maxBuy);
    }

    // ── 확인(preview) ─────────────────────────────────────────────

    public OrderPreviewResponse preview(long userId, long sessionId, PreviewRequest req) {
        ReplaySession session = sessions.requireActive(userId, sessionId);
        AsOfCursor cursor = session.cursor();
        Company company = requireCompany(req.companyId());
        requireTradable(session, cursor);
        boolean sell = "sell".equals(req.side());

        Quote quote = quoteAt(cursor, company);
        Wallet wallet = wallets.findById(cursor.walletId())
                .orElseThrow(() -> new IllegalStateException("회차 지갑이 없다: " + cursor.walletId()));
        Position position = sell ? requireHoldingAtLeast(cursor.walletId(), company.getId(), req.qty()) : null;

        TradingCost.Result cost = TradingCost.of(req.side(), company.getCurrency(), quote.priceLocal(), req.qty(),
                quote.fx().rate());
        long cashAfter;
        if (sell) {
            cashAfter = wallet.getCashKrw() + cost.settleKrw();
        } else {
            if (cost.settleKrw() > wallet.getCashKrw()) {
                throw new CustomError(ErrorCode.INSUFFICIENT_CASH);
            }
            cashAfter = wallet.getCashKrw() - cost.settleKrw();
        }
        // 양도소득세 표시는 미국 매도만(FR-026) — 1차 OrderService와 같은 분기다.
        CapitalGainsView capitalGains = sell && "USD".equals(company.getCurrency())
                ? CapitalGains.of(cost.settleKrw(), req.qty(), position.getAvgPriceLocal(), position.getAvgFxRate())
                : null;

        return new OrderPreviewResponse(idempotency.issue(), CompanyRef.of(company), req.side(), req.qty(),
                quote.priceLocal(), cost.amountKrw(),
                OrderService.feeLines(req.side(), true, cost.feeKrw(), cost.taxKrw()), cost.feeKrw(), cost.taxKrw(),
                cost.settleKrw(), cashAfter, quote.fx(),
                sell ? List.<String>of() : MarketInfoText.buyInfo(company.getMarket()), capitalGains,
                // 세션의 가격은 언제나 그 주차의 종가다(FR-039) — 실시간 개폐와 무관하게 `close`다.
                // 주차 표기(`weekLabel`)가 이미 "언제의 값인가"를 말하므로 화면은 이 값으로 문구를
                // 또 띄우지 않는다(`TradeConfirmDialog`).
                PriceBasis.CLOSE);
    }

    // ── 확정(place) ───────────────────────────────────────────────

    public PlacedResult place(long userId, long sessionId, ConfirmRequest req) {
        ReplaySession session = sessions.requireActive(userId, sessionId);
        AsOfCursor cursor = session.cursor();

        Order completed = idempotency.completedOrder(req.clientOrderId()).orElse(null);
        if (completed != null) {
            return new PlacedResult(replayOf(cursor, completed), false);
        }

        Company company = requireCompany(req.companyId());
        requireTradable(session, cursor);
        Quote quote = quoteAt(cursor, company);
        BigDecimal[] metric = weekMetric(cursor, session.getPresetId(), company.getId());
        OrderPlacement.Fill fill = OrderPlacement.Fill.replay(quote.priceLocal(), quote.fx(),
                WeekTime.executedAt(cursor.weekEndOn()), metric[0], metric[1], cursor.weekNo());

        OrderPlacement.Placed placed;
        try {
            placed = executor.execute(cursor, company, req, fill);
        } catch (DataIntegrityViolationException race) {
            // client_order_id UNIQUE 경합 — 상대 요청이 먼저 체결했다. 재조회해 원래 결과를 200으로.
            Order raced = orders.findByClientOrderId(req.clientOrderId()).orElseThrow(() -> race);
            return new PlacedResult(replayOf(cursor, raced), false);
        }
        return new PlacedResult(built(placed), true);
    }

    // ── 값의 출처 ─────────────────────────────────────────────────

    /** 그 주차의 체결 기준값 — 종가와 환율. 둘 다 커서 종료일 이하다. */
    private record Quote(BigDecimal priceLocal, FxQuote fx) {
    }

    private Quote quoteAt(AsOfCursor cursor, Company company) {
        ReplayQueryRepository.CloseRow close = valuation.closesAt(cursor, cursor.weekEndOn(), List.of(company.getId()))
                .get(company.getId());
        if (close == null) {
            throw ReplaySessionService.conflict("이 종목은 그 주차에 거래 자료가 없습니다",
                    Map.of("companyId", company.getId(), "weekEndOn", cursor.weekEndOn().toString()));
        }
        return new Quote(close.getCloseLocal(), valuation.fxAt(cursor, cursor.weekEndOn()));
    }

    /** 체결 시점 지표 — 주차 재무에서. 없으면 {@code {null, null}}(자료 없음, 0 금지). */
    private BigDecimal[] weekMetric(AsOfCursor cursor, long presetId, long companyId) {
        return queries.findWeekMetrics(cursor, presetId, cursor.weekNo()).stream()
                .filter(r -> r.getCompanyId().equals(companyId))
                .findFirst()
                .map(r -> new BigDecimal[] {r.getPer(), r.getPbr()})
                .orElse(new BigDecimal[] {null, null});
    }

    /** 거래 시장은 한국·미국 둘 다(2026-09-17, FR-022 개정 — 예전엔 미국만이었다). */
    private Company requireCompany(long companyId) {
        return companies.findById(companyId)
                .orElseThrow(() -> new CustomError(ErrorCode.NOT_FOUND, "종목을 찾을 수 없습니다"));
    }

    private boolean tradable(ReplaySession session, AsOfCursor cursor) {
        return weeks.tradable(cursor, sessions.presetOf(session).weekStartOn(cursor.weekNo()));
    }

    /** 거래일이 하루도 없는 주차는 409 {@code MARKET_CLOSED}(FR-030 · 계약이 이 코드를 명시한다). */
    private void requireTradable(ReplaySession session, AsOfCursor cursor) {
        if (!tradable(session, cursor)) {
            throw new CustomError(ErrorCode.MARKET_CLOSED, "이 주차에는 거래일이 없어 매매할 수 없습니다",
                    Map.of("weekNo", cursor.weekNo(), "weekEndOn", cursor.weekEndOn().toString()));
        }
    }

    private Position requireHoldingAtLeast(long walletId, long companyId, int qty) {
        Position position = positions.findByWalletIdAndCompanyId(walletId, companyId)
                .orElseThrow(() -> new CustomError(ErrorCode.INSUFFICIENT_QTY));
        if (position.getQty() < qty) {
            throw new CustomError(ErrorCode.INSUFFICIENT_QTY);
        }
        return position;
    }

    // ── 응답 조립 (1차 OrderService.built/replay와 같은 모양, 컷인 없음) ──

    private static OrderResultResponse built(OrderPlacement.Placed p) {
        Order o = p.order();
        return new OrderResultResponse(o.getId(), o.getExecutedAt(), CompanyRef.of(p.company()), o.getSide(),
                o.getQty(), o.getPriceLocal(), p.cost().amountKrw(),
                OrderService.feeLines(o.getSide(), true, p.cost().feeKrw(), p.cost().taxKrw()), p.cost().feeKrw(),
                p.cost().taxKrw(), p.cost().settleKrw(), p.cashAfterKrw(), p.fx(), p.qtyBefore(), p.qtyAfter(),
                Saw.of(o), null);
    }

    /**
     * 재도착(200) — 이미 체결된 주문에서 결과를 되짚는다. 환율은 게이트에 <b>그 주문의 주차 종료일</b>로
     * 다시 묻는다: 체결 당시와 같은 as-of 조회라 같은 값이 나오고, {@code FxQuote}를 여기서 직접 만들지
     * 않아도 된다(SC-004 — 게이트만 환율 값을 만든다).
     */
    private OrderResultResponse replayOf(AsOfCursor cursor, Order o) {
        Company company = companies.findById(o.getCompanyId())
                .orElseThrow(() -> new CustomError(ErrorCode.NOT_FOUND, "종목을 찾을 수 없습니다"));
        Wallet wallet = wallets.findById(o.getWalletId())
                .orElseThrow(() -> new CustomError(ErrorCode.NOT_FOUND, "지갑을 찾을 수 없습니다"));
        boolean sell = "sell".equals(o.getSide());
        int qtyAfter = positions.findByWalletIdAndCompanyId(o.getWalletId(), o.getCompanyId())
                .map(Position::getQty).orElse(0);
        int qtyBefore = sell ? qtyAfter + o.getQty() : qtyAfter - o.getQty();
        long settleKrw = sell ? o.getAmountKrw() - o.getFeeKrw() - o.getTaxKrw() : o.getAmountKrw() + o.getFeeKrw();
        FxQuote fx = valuation.fxAt(cursor, WeekTime.weekEndOf(o.getExecutedAt()));

        return new OrderResultResponse(o.getId(), o.getExecutedAt(), CompanyRef.of(company), o.getSide(), o.getQty(),
                o.getPriceLocal(), o.getAmountKrw(),
                OrderService.feeLines(o.getSide(), true, o.getFeeKrw(), o.getTaxKrw()), o.getFeeKrw(), o.getTaxKrw(),
                settleKrw, wallet.getCashKrw(), fx, qtyBefore, qtyAfter, Saw.of(o), null);
    }
}
