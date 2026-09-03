package com.penguinmilk.backend.company;

import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import com.penguinmilk.backend.company.calc.Week52Position;
import com.penguinmilk.backend.fx.FxGate;
import com.penguinmilk.backend.fx.FxQuote;
import com.penguinmilk.backend.fx.FxUnavailableException;
import com.penguinmilk.backend.quote.QuoteService;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.Map;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 종목 상세 헤더 — 002 FR-008·FR-012·FR-013 (ST-11·ST-18·GL-06·GL-07).
 *
 * <p>현재가는 화면에서 가장 큰 숫자다. 미국 종목만 달러 현재가·기준환율·{@code 15분 지연} 배지가
 * 붙고 국내는 원화만이다(SC-007).
 *
 * <p><b>원화 환산은 {@link FxGate} 하나만 거친다</b>(헌법 III). {@code CompanyArchTest}가
 * {@code company} 패키지의 {@code fx_rate} 직접 접근을 막는다.
 *
 * <p><b>⚠️ 화면이 환율 상태 셋을 구분하는 방법</b> — 계약 {@code fx}가 {@code FxRate | null}이고
 * description이 "국내는 null"이라, 미국인데 환율 성공값이 없는 경우도 {@code fx: null}이 되어
 * 국내 종목과 구별되지 않는다. <b>구분은 {@code company.currency}와 {@code priceKrw}로 한다</b> —
 * <table>
 *   <tr><th>상태</th><th>currency</th><th>priceKrw</th><th>fx</th><th>화면</th></tr>
 *   <tr><td>국내</td><td>KRW</td><td>값</td><td>null</td><td>원화만</td></tr>
 *   <tr><td>미국 정상</td><td>USD</td><td>값</td><td>값</td><td>달러+원, 기준환율</td></tr>
 *   <tr><td>미국 stale</td><td>USD</td><td>값</td><td>stale=true</td><td>기준환율 옆 ⚠</td></tr>
 *   <tr><td>미국 환율 없음</td><td>USD</td><td><b>null</b></td><td>null</td><td>{@code 환율 정보 없음}</td></tr>
 * </table>
 * {@code currency == USD && priceKrw == null}이 유일한 판별식이다. 계약 description에 이 문장을
 * 넣어 달라고 001에 요청한다(002 contracts/README.md).
 */
@Service
public class CompanyDetailService {

    /** 52주 = 364일. 종가 기준 최고·최저를 이 구간에서 낸다. */
    private static final int WEEK52_DAYS = 364;

    private final CompanyRepository companyRepository;
    private final CompanyPriceStatsRepository priceStatsRepository;
    private final QuoteService quoteService;
    private final FxGate fxGate;

    public CompanyDetailService(CompanyRepository companyRepository,
                                CompanyPriceStatsRepository priceStatsRepository,
                                QuoteService quoteService,
                                FxGate fxGate) {
        this.companyRepository = companyRepository;
        this.priceStatsRepository = priceStatsRepository;
        this.quoteService = quoteService;
        this.fxGate = fxGate;
    }

    /**
     * 001 계약 {@code CompanyDetail} 스키마.
     * {@code company}는 001 {@link CompanyService.CompanyRef}를 그대로 쓴다 — 같은 이름의 record를
     * 또 만들면 springdoc이 {@code CompanyRef_1}을 만들어 계약 스키마가 둘로 갈린다.
     */
    public record CompanyDetail(CompanyService.CompanyRef company, QuoteService.Quote quote,
                                Long priceKrw, Week52 week52, Fx fx) {
    }

    /** 001 계약 {@code CompanyDetail.week52} — 거래일이 모자라면 null. */
    public record Week52(BigDecimal high, BigDecimal low, double fromHighPct) {
    }

    /** 001 계약 공유 ② {@code FxRate} — 국내 종목이면 null(기준환율·지연 배지 없음). */
    public record Fx(BigDecimal rate, OffsetDateTime asOf, boolean stale) {
    }

    /**
     * @throws CustomError 종목이 없으면 {@code NOT_FOUND}
     */
    @Transactional(readOnly = true)
    public CompanyDetail detail(long companyId) {
        Company company = companyRepository.findById(companyId)
                .orElseThrow(() -> new CustomError(ErrorCode.NOT_FOUND, "종목을 찾을 수 없습니다",
                        Map.of("companyId", String.valueOf(companyId))));

        QuoteService.Quote quote = quoteService.getQuote(company);
        boolean usd = "USD".equals(company.getCurrency());

        // 국내 종목이면 게이트를 부르지 않는다 — 환산이 없다(001 CompanyService와 같은 규칙).
        FxQuote fx = usd ? usdKrwOrNull() : null;
        BigDecimal rate = usd ? (fx == null ? null : fx.rate()) : BigDecimal.ONE;

        return new CompanyDetail(
                CompanyService.CompanyRef.from(company),
                quote,
                toKrw(quote.price(), rate),
                week52(companyId, quote.price()),
                fx == null ? null : new Fx(fx.rate(), fx.asOf(), fx.stale()));
    }

    /**
     * 원 단위 사사오입. 001 {@code CompanyService.toCard}와 같은 규칙이어야 한다 —
     * 스크리너 카드와 상세 헤더가 같은 종목에 다른 원화를 보이면 안 된다.
     * ⚠️ 지금 두 곳에 같은 식이 있다. 한 곳으로 모으려면 001 파일을 고쳐야 하므로 001에 제안한다.
     *
     * @return 환율 성공값이 한 번도 없으면 {@code null} → 화면 {@code 환율 정보 없음}(001 FR-019)
     */
    private static Long toKrw(BigDecimal price, BigDecimal rate) {
        return rate == null ? null
                : price.multiply(rate).setScale(0, RoundingMode.HALF_UP).longValueExact();
    }

    /** 환율 성공값이 한 번도 없으면 null — 조회를 막지 않는다(FR-019). */
    private FxQuote usdKrwOrNull() {
        try {
            return fxGate.getUsdKrwRate();
        } catch (FxUnavailableException e) {
            // 단일 출구 예외 — FxUnavailableException은 "값이 없음"이라는 정상 상태를 뜻하고
            // 계약이 priceKrw = null로 표현하도록 정해져 있다(001 FR-019). 500이 아니다.
            return null;
        }
    }

    /**
     * 52주 위치. 엔티티를 끌어오지 않고 집계 한 줄을 받는다({@code data-model.md §2-3}).
     * 거래일이 모자라면(신규 상장) null이고 화면은 표시하지 않는다(FR-012 · Edge Case).
     */
    private Week52 week52(long companyId, BigDecimal currentPrice) {
        CompanyPriceStatsRepository.Week52Stats s =
                priceStatsRepository.findWeek52Stats(companyId, LocalDate.now().minusDays(WEEK52_DAYS));

        Week52Position.Result r = s == null ? null
                : Week52Position.of(s.getHigh(), s.getLow(), s.getDays(), currentPrice);
        return r == null ? null : new Week52(r.high(), r.low(), r.fromHighPct());
    }
}
