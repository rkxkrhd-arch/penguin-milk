package com.penguinmilk.backend.order;

import com.penguinmilk.backend.auth.PenguinPrincipal;
import com.penguinmilk.backend.common.config.TradingCostRates;
import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import com.penguinmilk.backend.company.Company;
import com.penguinmilk.backend.company.CompanyRepository;
import com.penguinmilk.backend.fx.FxGate;
import com.penguinmilk.backend.fx.FxQuote;
import com.penguinmilk.backend.fx.FxUnavailableException;
import com.penguinmilk.backend.order.dto.MarketState;
import com.penguinmilk.backend.order.dto.OrderPanelResponse;
import com.penguinmilk.backend.quote.QuoteService;
import com.penguinmilk.backend.wallet.Position;
import com.penguinmilk.backend.wallet.PositionRepository;
import com.penguinmilk.backend.wallet.Wallet;
import com.penguinmilk.backend.wallet.WalletRepository;
import java.math.BigDecimal;
import org.springframework.stereotype.Service;

/**
 * {@code GET /api/companies/{companyId}/order-panel} 조립(FR-001·003·004, T028).
 *
 * <p>비로그인도 호출한다({@code security: []}) — {@code market}·{@code quote}·{@code fx}만 채우고
 * {@code cashKrw}·{@code holdingQty}·{@code maxBuyQty}는 {@code null}(화면이 로그인 유도, C2).
 * 컨트롤러는 리포지토리를 직접 주입받지 않는다(헌법 VI).
 */
@Service
public class OrderPanelService {

    private final CompanyRepository companyRepository;
    private final QuoteService quoteService;
    private final FxGate fxGate;
    private final MarketHours marketHours;
    private final WalletRepository walletRepository;
    private final PositionRepository positionRepository;

    public OrderPanelService(CompanyRepository companyRepository, QuoteService quoteService, FxGate fxGate,
            MarketHours marketHours, WalletRepository walletRepository, PositionRepository positionRepository) {
        this.companyRepository = companyRepository;
        this.quoteService = quoteService;
        this.fxGate = fxGate;
        this.marketHours = marketHours;
        this.walletRepository = walletRepository;
        this.positionRepository = positionRepository;
    }

    public OrderPanelResponse panel(long companyId, PenguinPrincipal principal) {
        Company company = companyRepository.findById(companyId)
                .orElseThrow(() -> new CustomError(ErrorCode.NOT_FOUND, "종목을 찾을 수 없습니다"));
        boolean us = "USD".equals(company.getCurrency());

        QuoteService.Quote quote = quoteOrNull(company);
        FxQuote fx = us ? usdKrwOrNull() : null;
        MarketState market = marketState(company.getMarket());

        Long cashKrw = null;
        Integer holdingQty = null;
        Integer maxBuyQty = null;
        if (principal != null && principal.nicknameConfirmed()) {
            Wallet wallet = walletRepository.findByUserIdAndKind(principal.userId(), Wallet.KIND_LIVE).orElse(null);
            if (wallet != null) {
                cashKrw = wallet.getCashKrw();
                holdingQty = positionRepository.findByWalletIdAndCompanyId(wallet.getId(), companyId)
                        .map(Position::getQty)
                        .orElse(0);
                if (quote != null && (!us || fx != null)) {
                    BigDecimal rate = us ? fx.rate() : BigDecimal.ONE;
                    BigDecimal commission = us ? TradingCostRates.US_COMMISSION : TradingCostRates.KR_COMMISSION;
                    maxBuyQty = MaxQuantity.forBuy(cashKrw, quote.price(), commission, rate);
                }
            }
        }
        // `maxBuyQty`는 개폐와 무관하게 채워진다 — 마감 중에도 매매하므로(FR-004) 여기서 막으면
        // 종가 체결 화면의 `MAX`가 빈다. 조건은 예나 지금이나 "현재가와 (미국이면) 환율이 있는가"다.
        return new OrderPanelResponse(market, quote, fx, cashKrw, holdingQty, maxBuyQty,
                PriceBasis.of(market.open()));
    }

    /** 현재가 조회 실패는 {@code quote: null} → 주문 버튼 비활성(계약). 폴링 엔드포인트라 매번 503을 내지 않는다. */
    private QuoteService.Quote quoteOrNull(Company company) {
        try {
            return quoteService.getQuote(company);
        } catch (CustomError e) {
            if (e.code() == ErrorCode.QUOTE_UNAVAILABLE) {
                return null;
            }
            throw e;
        }
    }

    private FxQuote usdKrwOrNull() {
        try {
            return fxGate.getUsdKrwRate();
        } catch (FxUnavailableException e) {
            return null;
        }
    }

    private MarketState marketState(String market) {
        boolean open = marketHours.isOpen(market);
        return new MarketState(
                open,
                open ? null : marketHours.nextOpenAt(market),
                open ? marketHours.closesAt(market) : null);
    }
}
