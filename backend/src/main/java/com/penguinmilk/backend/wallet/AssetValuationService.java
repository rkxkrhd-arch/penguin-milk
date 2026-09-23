package com.penguinmilk.backend.wallet;

import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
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
 * 총 평가자산 = 현금 + Σ(수량 × 현재가 × 환율). 국내 종목의 환율은 1, 미국 종목은 게이트의 현재 값(FR-026).
 * 환율은 함수 안에서 FxGate 한 번(모든 포지션 같은 값), 합산 후 1회 반올림(Money 규약).
 *
 * <p><b>손익 분해와 반올림</b>(003 FR-013) — 정확한 값은
 * {@code 주가 효과 = Σ 수량 × (현재가 − 평단) × 평균 체결 환율},
 * {@code 환율 효과 = Σ 수량 × 현재가 × (현재 환율 − 평균 체결 환율)}이고
 * 둘의 합은 {@code 평가금액 − 취득원가}와 정확히 같다.
 *
 * <p>문제는 원 단위로 내릴 때다. 세 값을 각자 반올림하면 화면에서 두 효과의 합이 총 손익과
 * 1원 어긋날 수 있고, 총 손익만 정확히 내리면 이번엔 화면 덧셈이 안 맞는다. 셋 중 하나는 져야 한다.
 * 그래서 <b>총 손익을 먼저 정확히 내리고 환율 효과가 차액을 흡수</b>한다:
 * <pre>
 *   총 손익    = 반올림(주가 효과 + 환율 효과)   ← 합산 후 1회(Money 규약)
 *   주가 효과  = 반올림(주가 효과)
 *   환율 효과  = 총 손익 − 주가 효과              ← 잔차
 * </pre>
 * 이러면 항등식과 Money 규약이 동시에 성립하고, 환율 효과만 자기 참값에서 최대 1원 밀린다.
 * 회계에서 합계를 맞출 때 쓰는 방식이다.
 */
@Service
public class AssetValuationService {

    private static final String USD = "USD";
    private static final BigDecimal ZERO_PCT = BigDecimal.ZERO.setScale(2);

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
     * fx는 미국 종목을 보유해 실제로 환율을 쓴 경우에만 채워진다. 국내 종목만 보유하면 null —
     * 국내 평가는 환율과 무관해야 하고(T050), 환율 장애가 국내 지갑까지 막으면 안 된다(FR-019).
     */
    public record Valuation(long totalAssetKrw, long cashKrw, long stockKrw, long pnlKrw, BigDecimal pnlPct,
            long priceEffectKrw, long fxEffectKrw, BigDecimal cashRatioPct, FxQuote fx, OffsetDateTime asOf,
            List<PositionView> positions) {
    }

    /** openapi {@code Position}. 손익 분해는 지갑 전체와 같은 잔차 규칙을 쓴다. */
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

        // 포지션마다 GET을 내지 않는다 — MGET 한 번이다(012). 이 함수는 헤더·지갑 화면·랭킹
        // 갱신·체결이 모두 부르므로 여기서 줄이면 네 경로가 같이 빨라진다.
        Map<Long, QuoteService.Quote> quotes = quoteService.getQuotes(List.copyOf(companies.values()));

        BigDecimal marketSum = BigDecimal.ZERO;
        BigDecimal costSum = BigDecimal.ZERO;
        BigDecimal priceEffectSum = BigDecimal.ZERO;
        BigDecimal fxEffectSum = BigDecimal.ZERO;
        List<PositionRow> rows = new ArrayList<>();

        for (Position position : positions) {
            Company company = companies.get(position.getCompanyId());
            QuoteService.Quote quote = quotes.get(position.getCompanyId());
            if (quote == null) {
                // 한 종목이라도 시세가 없으면 총 평가자산을 낼 수 없다 — 부분 합은 틀린 값이고,
                // 그 값이 랭킹 점수까지 간다(NF-01). 단건 getQuote()가 던지던 것과 같은 예외다.
                throw new CustomError(ErrorCode.QUOTE_UNAVAILABLE);
            }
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
        Pnl pnl = Pnl.of(priceEffectSum, fxEffectSum);
        long cashKrw = wallet.getCashKrw();
        long totalAssetKrw = cashKrw + stockKrw;

        return new Valuation(totalAssetKrw, cashKrw, stockKrw, pnl.total(), pct(pnl.total(), krw(costSum)),
                pnl.priceEffect(), pnl.fxEffect(), pct(cashKrw, totalAssetKrw), fx, OffsetDateTime.now(),
                rows.stream().map(row -> row.toView(totalAssetKrw)).toList());
    }

    /**
     * 손익 세 값의 원 단위 표현. 총 손익을 먼저 정확히 내리고 환율 효과가 차액을 흡수한다 —
     * 이유는 클래스 주석 참고. 지갑 전체와 포지션 한 줄이 같은 규칙을 쓴다.
     */
    private record Pnl(long total, long priceEffect, long fxEffect) {

        static Pnl of(BigDecimal priceEffectSum, BigDecimal fxEffectSum) {
            long total = krw(priceEffectSum.add(fxEffectSum));
            long priceEffect = krw(priceEffectSum);
            return new Pnl(total, priceEffect, total - priceEffect);
        }
    }

    /** 합산이 끝난 뒤 한 번만 원 단위로 내린다(Money 규약). */
    private static long krw(BigDecimal amount) {
        return amount.setScale(0, RoundingMode.HALF_UP).longValueExact();
    }

    /** 분모가 0이면 0% — 포지션도 자산도 없는 새 계정이 여기로 온다. */
    private static BigDecimal pct(long part, long whole) {
        if (whole == 0) {
            return ZERO_PCT;
        }
        return BigDecimal.valueOf(part).multiply(BigDecimal.valueOf(100))
                .divide(BigDecimal.valueOf(whole), 2, RoundingMode.HALF_UP);
    }

    /** 포지션 한 줄의 중간 계산 — 비중은 총자산이 확정된 뒤에야 구할 수 있어 두 단계로 나눈다. */
    private record PositionRow(Company company, Position position, QuoteService.Quote quote,
            BigDecimal market, BigDecimal cost, BigDecimal priceEffect, BigDecimal fxEffect) {

        PositionView toView(long totalAssetKrw) {
            long valueKrw = krw(market);
            Pnl pnl = Pnl.of(priceEffect, fxEffect);
            return new PositionView(CompanyRef.of(company), position.getQty(), position.getAvgPriceLocal(),
                    position.getAvgFxRate(), quote.price(), valueKrw, pnl.total(),
                    pct(pnl.total(), krw(cost)), pnl.priceEffect(), pnl.fxEffect(),
                    pct(valueKrw, totalAssetKrw));
        }
    }
}
