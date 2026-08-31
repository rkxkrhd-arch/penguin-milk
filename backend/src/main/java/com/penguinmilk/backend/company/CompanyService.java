package com.penguinmilk.backend.company;

import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import com.penguinmilk.backend.fx.FxGate;
import com.penguinmilk.backend.fx.FxUnavailableException;
import com.penguinmilk.backend.quote.QuoteService;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Service;

/**
 * 스크리너 최소 구현(T036) — 002가 FR-001~007(거래량 비율·뉴스 칩·배지·per/revenueYoy 정렬)로 확장.
 * industry·market 생략 = 전체 — 골격 /stocks 목 목록이 한 호출로 48종목을 받는 용도(T035).
 * 정렬은 change만 구현(등락률 내림차순), 나머지 값은 검증만 하고 change 순서로 내린다(002 확장).
 * 원화 환산은 FxGate 한 번(헌법 III), 성공값 부재면 priceKrw = null(FR-019).
 */
@Service
public class CompanyService {

    private static final Set<String> INDUSTRIES =
            Set.of("semiconductor", "auto", "oil", "finance", "telecom", "renewable");
    private static final Set<String> MARKETS = Set.of("KR", "US");
    private static final Set<String> SORTS = Set.of("change", "volume", "per", "revenueYoy");

    private final CompanyRepository companyRepository;
    private final QuoteService quoteService;
    private final FxGate fxGate;

    public CompanyService(CompanyRepository companyRepository, QuoteService quoteService, FxGate fxGate) {
        this.companyRepository = companyRepository;
        this.quoteService = quoteService;
        this.fxGate = fxGate;
    }

    public record CompanyRef(long id, String market, String code, String name, String industry, String currency) {

        static CompanyRef from(Company company) {
            return new CompanyRef(company.getId(), company.getMarket(), company.getCode(), company.getName(),
                    company.getIndustry(), company.getCurrency());
        }
    }

    public record CompanyCard(CompanyRef company, BigDecimal price, Long priceKrw, BigDecimal changePct,
            BigDecimal volumeRatio, int newsCount, Object badge) {
    }

    public record Screener(String industry, String market, String sort, int count,
            BigDecimal industryAvgChangePct, List<CompanyCard> items) {
    }

    public Screener screen(String industry, String market, String sort) {
        validate(industry, INDUSTRIES, "industry");
        validate(market, MARKETS, "market");
        validate(sort, SORTS, "sort");

        List<Company> companies = companyRepository.findAll().stream()
                .filter(c -> industry == null || c.getIndustry().equals(industry))
                .filter(c -> market == null || c.getMarket().equals(market))
                .toList();

        BigDecimal rate = usdKrwOrNull(companies);

        List<CompanyCard> items = companies.stream()
                .map(company -> toCard(company, rate))
                .sorted(Comparator.comparing(CompanyCard::changePct).reversed()
                        .thenComparing(card -> card.company().code()))
                .toList();

        BigDecimal avgChangePct = items.isEmpty() ? BigDecimal.ZERO
                : items.stream().map(CompanyCard::changePct).reduce(BigDecimal.ZERO, BigDecimal::add)
                        .divide(BigDecimal.valueOf(items.size()), 2, RoundingMode.HALF_UP);

        return new Screener(industry, market, sort == null ? "change" : sort, items.size(), avgChangePct, items);
    }

    private CompanyCard toCard(Company company, BigDecimal usdKrw) {
        QuoteService.Quote quote = quoteService.getQuote(company);
        BigDecimal rate = "USD".equals(company.getCurrency()) ? usdKrw : BigDecimal.ONE;
        // 환율 성공값이 한 번도 없으면 priceKrw = null → 화면 `환율 정보 없음`(FR-019). 목록 자체는 내린다.
        Long priceKrw = rate == null ? null
                : quote.price().multiply(rate).setScale(0, RoundingMode.HALF_UP).longValueExact();
        return new CompanyCard(CompanyRef.from(company), quote.price(), priceKrw, quote.changePct(), null, 0, null);
    }

    private BigDecimal usdKrwOrNull(List<Company> companies) {
        if (companies.stream().noneMatch(c -> "USD".equals(c.getCurrency()))) {
            return null;   // 국내만이면 게이트를 부르지 않는다 — toCard가 통화별로 1 또는 환율을 쓴다
        }
        try {
            return fxGate.getUsdKrwRate().rate();
        } catch (FxUnavailableException e) {
            return null;
        }
    }

    private static void validate(String value, Set<String> allowed, String name) {
        if (value != null && !allowed.contains(value)) {
            throw new CustomError(ErrorCode.VALIDATION, "지원하지 않는 " + name + " 값입니다",
                    Map.of(name, "allowed: " + String.join(", ", allowed)));
        }
    }
}
