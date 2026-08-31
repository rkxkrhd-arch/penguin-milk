package com.penguinmilk.backend.wallet;

import com.penguinmilk.backend.fx.FxGate;
import com.penguinmilk.backend.fx.FxQuote;
import com.penguinmilk.backend.quote.QuoteService;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.Map;
import org.springframework.stereotype.Service;

/**
 * 총 평가자산 단일 함수(R-05, NF-01) — 헤더·지갑 화면·랭킹이 전부 이 함수를 부른다.
 * 환율은 함수 안에서 FxGate 한 번(모든 포지션 같은 값), 합산 후 1회 반올림(Money 규약).
 * 골격(T029·T044): 손익 분해(priceEffect·fxEffect)는 US2(T054)에서 완성한다.
 */
@Service
public class AssetValuationService {

    private final WalletRepository walletRepository;
    private final PositionRepository positionRepository;
    private final QuoteService quoteService;
    private final FxGate fxGate;

    public AssetValuationService(WalletRepository walletRepository, PositionRepository positionRepository,
            QuoteService quoteService, FxGate fxGate) {
        this.walletRepository = walletRepository;
        this.positionRepository = positionRepository;
        this.quoteService = quoteService;
        this.fxGate = fxGate;
    }

    public record Valuation(long totalAssetKrw, long cashKrw, long stockKrw, FxQuote fx) {
    }

    public Valuation valuate(long walletId) {
        Wallet wallet = walletRepository.findById(walletId)
                .orElseThrow(() -> new IllegalArgumentException("wallet not found: " + walletId));
        var quotes = positionRepository.findByWalletId(walletId).stream()
                .map(position -> Map.entry(position, quoteService.getQuote(position.getCompanyId())))
                .toList();

        FxQuote fx = quotes.stream().anyMatch(entry -> "USD".equals(entry.getValue().currency()))
                ? fxGate.getUsdKrwRate()
                : null;

        BigDecimal stockSum = BigDecimal.ZERO;
        for (var entry : quotes) {
            QuoteService.Quote quote = entry.getValue();
            BigDecimal rate = "USD".equals(quote.currency()) ? fx.rate() : BigDecimal.ONE;
            stockSum = stockSum.add(
                    quote.price().multiply(BigDecimal.valueOf(entry.getKey().getQty())).multiply(rate));
        }
        long stockKrw = stockSum.setScale(0, RoundingMode.HALF_UP).longValueExact();
        return new Valuation(wallet.getCashKrw() + stockKrw, wallet.getCashKrw(), stockKrw, fx);
    }
}
