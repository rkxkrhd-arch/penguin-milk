package com.penguinmilk.backend.wallet;

import com.penguinmilk.backend.company.Company;
import com.penguinmilk.backend.company.CompanyRepository;
import com.penguinmilk.backend.fx.FxGate;
import com.penguinmilk.backend.fx.FxQuote;
import com.penguinmilk.backend.order.dto.CompanyRef;
import com.penguinmilk.backend.quote.QuoteService;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Service;

/**
 * 총 평가자산 단일 함수(R-05, NF-01) — 헤더·지갑 화면·랭킹이 전부 이 함수를 부른다.
 * 환율은 함수 안에서 FxGate 한 번(모든 포지션 같은 값), 합산 후 1회 반올림(Money 규약).
 *
 * <p>손익 분해는 항등식 {@code 총 손익 = 주가 효과 + 환율 효과}를 만족한다(003 FR-013):
 * <pre>
 *   주가 효과 = 수량 × (현재가 − 평단) × 평균 체결 환율
 *   환율 효과 = 수량 × 현재가 × (현재 환율 − 평균 체결 환율)
 *   합        = 수량 × (현재가 × 현재 환율 − 평단 × 평균 체결 환율) = 평가금액 − 취득원가
 * </pre>
 * 반올림한 두 효과를 더해 손익을 만든다 — 표시값끼리도 항등식이 깨지지 않게.
 * 매매 비용은 현금에서만 빠지므로 이 식에 없다. NF-01 확정·엣지는 US2(T050·T054)가 마무리한다.
 */
@Service
public class AssetValuationService {

    private static final String USD = "USD";

    private final WalletRepository walletRepository;
    private final PositionRepository positionRepository;
    private final CompanyRepository companyRepository;
    private final QuoteService quoteService;
    private final FxGate fxGate;

    public AssetValuationService(WalletRepository walletRepository, PositionRepository positionRepository,
            CompanyRepository companyRepository, QuoteService quoteService, FxGate fxGate) {
        this.walletRepository = walletRepository;
        this.positionRepository = positionRepository;
        this.companyRepository = companyRepository;
        this.quoteService = quoteService;
        this.fxGate = fxGate;
    }

    /**
     * openapi {@code Wallet} — 헤더와 지갑 화면이 같은 응답을 쓴다.
     * fx는 미국 종목을 보유해 실제로 환율을 쓴 경우에만 채워진다(국내만 보유하면 null) — 계약은
     * 이 필드를 필수로 적고 있어 US2(T053·T055)에서 "쓴 환율"과 "오늘의 고시 환율"을 가를 때 함께 정리한다.
     */
    public record Valuation(long totalAssetKrw, long cashKrw, long stockKrw, long pnlKrw, BigDecimal pnlPct,
            long priceEffectKrw, long fxEffectKrw, BigDecimal cashRatioPct, FxQuote fx, OffsetDateTime asOf,
            List<PositionView> positions) {
    }

    /** openapi {@code Position}. */
    public record PositionView(CompanyRef company, int qty, BigDecimal avgPriceLocal, BigDecimal avgFxRate,
            BigDecimal priceLocal, long valueKrw, long pnlKrw, BigDecimal pnlPct, long priceEffectKrw,
            long fxEffectKrw, BigDecimal weightPct) {
    }

    public Valuation valuate(long walletId) {
        Wallet wallet = walletRepository.findById(walletId)
                .orElseThrow(() -> new IllegalArgumentException("wallet not found: " + walletId));
        List<Position> positions = positionRepository.findByWalletId(walletId);

        Map<Long, Company> companies = new HashMap<>();
        companyRepository.findAllById(positions.stream().map(Position::getCompanyId).toList())
                .forEach(company -> companies.put(company.getId(), company));

        // 환율은 미국 종목을 실제로 들고 있을 때만 조회한다 — 국내만 보유한 지갑은 환율과 무관해야 한다(T050).
        boolean holdsUsd = positions.stream().anyMatch(position -> {
            Company company = companies.get(position.getCompanyId());
            return company != null && USD.equals(company.getCurrency());
        });
        FxQuote fx = holdsUsd ? fxGate.getUsdKrwRate() : null;

        BigDecimal marketSum = BigDecimal.ZERO;
        BigDecimal costSum = BigDecimal.ZERO;
        BigDecimal priceEffectSum = BigDecimal.ZERO;
        BigDecimal fxEffectSum = BigDecimal.ZERO;
        List<PositionRow> rows = new ArrayList<>();

        for (Position position : positions) {
            Company company = companies.get(position.getCompanyId());
            QuoteService.Quote quote = quoteService.getQuote(company);
            BigDecimal qty = BigDecimal.valueOf(position.getQty());
            BigDecimal rate = USD.equals(quote.currency()) ? fx.rate() : BigDecimal.ONE;
            BigDecimal avgFx = position.getAvgFxRate();

            BigDecimal market = quote.price().multiply(qty).multiply(rate);
            BigDecimal cost = position.getAvgPriceLocal().multiply(qty).multiply(avgFx);
            BigDecimal priceEffect = quote.price().subtract(position.getAvgPriceLocal())
                    .multiply(qty).multiply(avgFx);
            BigDecimal fxEffect = quote.price().multiply(qty).multiply(rate.subtract(avgFx));

            marketSum = marketSum.add(market);
            costSum = costSum.add(cost);
            priceEffectSum = priceEffectSum.add(priceEffect);
            fxEffectSum = fxEffectSum.add(fxEffect);
            rows.add(new PositionRow(company, position, quote, market, cost, priceEffect, fxEffect));
        }

        long stockKrw = krw(marketSum);
        long priceEffectKrw = krw(priceEffectSum);
        long fxEffectKrw = krw(fxEffectSum);
        long pnlKrw = priceEffectKrw + fxEffectKrw;
        long cashKrw = wallet.getCashKrw();
        long totalAssetKrw = cashKrw + stockKrw;

        return new Valuation(totalAssetKrw, cashKrw, stockKrw, pnlKrw, pct(pnlKrw, krw(costSum)),
                priceEffectKrw, fxEffectKrw, pct(cashKrw, totalAssetKrw), fx, OffsetDateTime.now(),
                rows.stream().map(row -> row.toView(totalAssetKrw)).toList());
    }

    /** 합산이 끝난 뒤 한 번만 원 단위로 내린다(Money 규약). */
    private static long krw(BigDecimal amount) {
        return amount.setScale(0, RoundingMode.HALF_UP).longValueExact();
    }

    /** 분모가 0이면 0% — 포지션도 자산도 없는 새 계정이 여기로 온다. */
    private static BigDecimal pct(long part, long whole) {
        if (whole == 0) {
            return BigDecimal.ZERO.setScale(2);
        }
        return BigDecimal.valueOf(part).multiply(BigDecimal.valueOf(100))
                .divide(BigDecimal.valueOf(whole), 2, RoundingMode.HALF_UP);
    }

    /** 포지션 한 줄의 중간 계산 — 비중은 총자산이 확정된 뒤에야 구할 수 있어 두 단계로 나눈다. */
    private record PositionRow(Company company, Position position, QuoteService.Quote quote,
            BigDecimal market, BigDecimal cost, BigDecimal priceEffect, BigDecimal fxEffect) {

        PositionView toView(long totalAssetKrw) {
            long valueKrw = krw(market);
            long positionPriceEffect = krw(priceEffect);
            long positionFxEffect = krw(fxEffect);
            long positionPnl = positionPriceEffect + positionFxEffect;
            return new PositionView(CompanyRef.of(company), position.getQty(), position.getAvgPriceLocal(),
                    position.getAvgFxRate(), quote.price(), valueKrw, positionPnl,
                    pct(positionPnl, krw(cost)), positionPriceEffect, positionFxEffect,
                    pct(valueKrw, totalAssetKrw));
        }
    }
}
