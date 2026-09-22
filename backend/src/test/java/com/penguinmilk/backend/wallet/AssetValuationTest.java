package com.penguinmilk.backend.wallet;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.penguinmilk.backend.common.config.Constants;
import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import com.penguinmilk.backend.company.Company;
import com.penguinmilk.backend.company.CompanyRepository;
import com.penguinmilk.backend.fx.FxGate;
import com.penguinmilk.backend.fx.FxQuote;
import com.penguinmilk.backend.quote.QuoteService;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.junit.jupiter.api.Test;

/**
 * T044 · T051 (FR-026, R-05) — 총 평가자산 단일 함수의 돈 계산.
 * 헤더·지갑 화면·랭킹이 전부 이 함수를 부르므로 여기가 틀리면 세 곳이 같이 틀린다.
 * 돈 경로라 구현보다 테스트가 먼저다(헌법 IX).
 *
 * <p>못박는 것: 총 평가자산 = 현금 + Σ(수량 × 현재가 × 환율) · 국내 환율은 1 ·
 * <b>합산 후 1회 반올림</b>(포지션별 반올림 아님) · 환율은 valuation당 1회 · 국내만 보유하면 조회조차 안 함 ·
 * 총 손익 = 주가 효과 + 환율 효과(003 FR-013 항등식).
 */
class AssetValuationTest {

    private static final long WALLET_ID = 7L;

    private final WalletRepository walletRepository = mock(WalletRepository.class);
    private final PositionRepository positionRepository = mock(PositionRepository.class);
    private final CompanyRepository companyRepository = mock(CompanyRepository.class);
    private final QuoteService quoteService = mock(QuoteService.class);
    private final FxGate fxGate = mock(FxGate.class);

    private final AssetValuationService service = new AssetValuationService(
            walletRepository, positionRepository, companyRepository, quoteService, fxGate);

    private final List<Company> companies = new ArrayList<>();

    /**
     * 012 — 평가가 시세를 {@code getQuotes} 한 번으로 읽으므로 스텁도 맵 하나다.
     * {@link #quote}가 여기 담고 {@link #positions}가 통째로 돌려준다.
     * <b>키를 안 넣으면 그 종목은 시세가 없는 것</b>이고, 평가는 거기서 503을 던진다.
     */
    private final Map<Long, QuoteService.Quote> quotesByCompanyId = new LinkedHashMap<>();

    private void wallet(long cashKrw) {
        when(walletRepository.findById(WALLET_ID)).thenReturn(Optional.of(new Wallet(1L, cashKrw)));
    }

    /** 엔티티는 생성자가 없어 스텁으로 세운다 — 이 테스트가 보는 건 값 계산뿐이다. */
    private Company company(long id, String code, String currency) {
        Company company = mock(Company.class);
        when(company.getId()).thenReturn(id);
        when(company.getCode()).thenReturn(code);
        when(company.getCurrency()).thenReturn(currency);
        companies.add(company);
        return company;
    }

    private Position position(long companyId, int qty, String avgPrice, String avgFx) {
        return Position.open(WALLET_ID, companyId, qty, new BigDecimal(avgPrice), new BigDecimal(avgFx));
    }

    /** Quote를 먼저 다 만든 뒤 담는다 — when(...) 안에서 다른 목을 부르면 Mockito가 꼬인다. */
    private void quote(Company company, String price) {
        BigDecimal priceLocal = new BigDecimal(price);
        QuoteService.Quote quote = new QuoteService.Quote(company.getId(), priceLocal,
                company.getCurrency(), OffsetDateTime.now(), 0, BigDecimal.ZERO, priceLocal);
        quotesByCompanyId.put(company.getId(), quote);
    }

    private void positions(Position... rows) {
        when(positionRepository.findByWalletId(WALLET_ID)).thenReturn(Arrays.asList(rows));
        when(companyRepository.findAllById(any())).thenReturn(companies);
        when(quoteService.getQuotes(any())).thenReturn(quotesByCompanyId);
    }

    private void fx(String rate) {
        when(fxGate.getUsdKrwRate()).thenReturn(
                new FxQuote(new BigDecimal(rate), OffsetDateTime.now(), false));
    }

    /** 가입 직후 지갑 — 포지션이 없으니 총자산은 시드 그대로다. 환율은 볼 일이 없다. */
    @Test
    void freshWalletIsWorthExactlyTheSeed() {
        wallet(Constants.SEED_KRW);
        positions();

        AssetValuationService.Valuation result = service.valuate(WALLET_ID);

        assertThat(result.totalAssetKrw()).isEqualTo(10_000_000L);
        assertThat(result.cashKrw()).isEqualTo(10_000_000L);
        assertThat(result.stockKrw()).isZero();
        assertThat(result.pnlKrw()).isZero();
        assertThat(result.fx()).isNull();
        assertThat(result.positions()).isEmpty();
        assertThat(result.cashRatioPct()).isEqualByComparingTo("100.00");
        verify(fxGate, never()).getUsdKrwRate();
    }

    /** 국내 종목의 환율은 1 — 환율이 움직여도 평가액이 흔들리면 안 된다(T050). */
    @Test
    void domesticPositionUsesRateOne_andSkipsFxGate() {
        wallet(1_000_000L);
        Company samsung = company(1L, "005930", "KRW");
        quote(samsung, "70000");
        positions(position(1L, 10, "60000", "1"));

        AssetValuationService.Valuation result = service.valuate(WALLET_ID);

        assertThat(result.stockKrw()).isEqualTo(700_000L);
        assertThat(result.totalAssetKrw()).isEqualTo(1_700_000L);
        assertThat(result.fx()).isNull();
        verify(fxGate, never()).getUsdKrwRate();
    }

    /** 미국 종목은 게이트의 현재 환율로 환산하고, 그 스냅샷을 응답에 함께 싣는다. */
    @Test
    void usPositionConvertsWithGateRate() {
        wallet(0L);
        Company nvda = company(2L, "NVDA", "USD");
        quote(nvda, "200");
        positions(position(2L, 3, "180", "1300"));
        fx("1400");

        AssetValuationService.Valuation result = service.valuate(WALLET_ID);

        assertThat(result.stockKrw()).isEqualTo(200L * 3 * 1400);
        assertThat(result.fx()).isNotNull();
        assertThat(result.fx().rate()).isEqualByComparingTo("1400");
    }

    /**
     * 합산 후 1회 반올림. 각 1234.5원짜리 두 포지션 —
     * 포지션별로 올리면 1235 + 1235 = 2470, 합산 후 올리면 2469.0 → 2469.
     * 랭킹 배치와 온라인 계산이 같은 식을 쓰려면 후자여야 한다(Money 규약).
     */
    @Test
    void roundsOnceAfterSummation_notPerPosition() {
        wallet(0L);
        Company a = company(1L, "000001", "KRW");
        Company b = company(2L, "000002", "KRW");
        quote(a, "1234.5");
        quote(b, "1234.5");
        positions(position(1L, 1, "1000", "1"), position(2L, 1, "1000", "1"));

        AssetValuationService.Valuation result = service.valuate(WALLET_ID);

        assertThat(result.stockKrw()).isEqualTo(2469L);
    }

    /** 국내·미국이 섞여도 총자산은 현금 + 주식 평가액이다. */
    @Test
    void mixedCurrencyWallet_sumsCashAndStock() {
        wallet(1_500_000L);
        Company samsung = company(1L, "005930", "KRW");
        Company nvda = company(2L, "NVDA", "USD");
        quote(samsung, "70000");
        quote(nvda, "180");
        positions(position(1L, 20, "68000", "1"), position(2L, 3, "150", "1300"));
        fx("1400");

        AssetValuationService.Valuation result = service.valuate(WALLET_ID);

        long expectedStock = 70_000L * 20 + 180L * 3 * 1400;
        assertThat(result.stockKrw()).isEqualTo(expectedStock);
        assertThat(result.totalAssetKrw()).isEqualTo(1_500_000L + expectedStock);
        assertThat(result.totalAssetKrw()).isEqualTo(result.cashKrw() + result.stockKrw());
        assertThat(result.positions()).hasSize(2);
    }

    /** 총 손익 = 주가 효과 + 환율 효과, 그리고 = 평가금액 − 취득원가(003 FR-013). */
    @Test
    void pnlDecompositionSatisfiesTheIdentity() {
        wallet(24_000L);
        Company nvda = company(2L, "NVDA", "USD");
        quote(nvda, "120");
        positions(position(2L, 2, "100", "1300"));
        fx("1400");

        AssetValuationService.Valuation result = service.valuate(WALLET_ID);

        long market = 120L * 2 * 1400;         // 336,000
        long cost = 100L * 2 * 1300;           // 260,000
        assertThat(result.stockKrw()).isEqualTo(market);
        assertThat(result.priceEffectKrw()).isEqualTo((120L - 100) * 2 * 1300);   // 52,000
        assertThat(result.fxEffectKrw()).isEqualTo(120L * 2 * (1400 - 1300));     // 24,000
        assertThat(result.pnlKrw()).isEqualTo(result.priceEffectKrw() + result.fxEffectKrw());
        assertThat(result.pnlKrw()).isEqualTo(market - cost);
    }

    /**
     * 두 반올림 방식이 실제로 갈라지는 자리 — 이 반례가 없으면 규약 위반을 못 잡는다.
     *
     * <p>주가 효과 0.5원, 환율 효과 0.5원, 정확한 총 손익 1.0원인 지갑이다.
     * 각자 반올림해서 더하면 1 + 1 = <b>2</b>가 되어 "합산 후 1회 반올림"을 어기고
     * {@code 평가금액 − 취득원가}(= 1)와도 어긋난다.
     * 잔차 방식은 총 손익을 먼저 1로 내리고 환율 효과가 차액을 흡수해 0이 된다.
     */
    @Test
    void roundsTotalPnlOnce_lettingFxEffectAbsorbTheRemainder() {
        wallet(0L);
        Company nvda = company(2L, "NVDA", "USD");
        quote(nvda, "100");
        positions(position(2L, 1, "99.9995", "1000"));
        fx("1000.005");

        AssetValuationService.Valuation result = service.valuate(WALLET_ID);

        // 평가금액 100,000.5 · 취득원가 99,999.5 → 정확한 손익 1.0원
        assertThat(result.pnlKrw()).as("합산 후 1회 반올림").isEqualTo(1L);
        assertThat(result.priceEffectKrw()).isEqualTo(1L);
        assertThat(result.fxEffectKrw()).as("차액을 흡수한다").isEqualTo(0L);
        assertThat(result.pnlKrw()).as("화면 덧셈이 맞아야 한다")
                .isEqualTo(result.priceEffectKrw() + result.fxEffectKrw());
    }

    /** 항등식은 어떤 지갑에서도 깨지지 않는다 — 포지션 여러 개, 국내·미국 섞임. */
    @Test
    void pnlAlwaysEqualsSumOfItsTwoEffects() {
        wallet(1_234_567L);
        Company nvda = company(2L, "NVDA", "USD");
        Company samsung = company(1L, "005930", "KRW");
        quote(nvda, "180.55");
        quote(samsung, "71234.5");
        positions(position(2L, 3, "150.25", "1301.5"), position(1L, 7, "68000.5", "1"));
        fx("1384.25");

        AssetValuationService.Valuation result = service.valuate(WALLET_ID);

        assertThat(result.pnlKrw()).isEqualTo(result.priceEffectKrw() + result.fxEffectKrw());
        result.positions().forEach(position ->
                assertThat(position.pnlKrw())
                        .as("%s 포지션도 같은 규칙", position.company().code())
                        .isEqualTo(position.priceEffectKrw() + position.fxEffectKrw()));
    }

    /** 매매 비용은 현금에서만 빠지므로 현금 비중은 총자산 대비다. */
    @Test
    void cashRatioIsAgainstTotalAsset() {
        wallet(24_000L);
        Company nvda = company(2L, "NVDA", "USD");
        quote(nvda, "120");
        positions(position(2L, 2, "100", "1300"));
        fx("1400");

        AssetValuationService.Valuation result = service.valuate(WALLET_ID);

        assertThat(result.totalAssetKrw()).isEqualTo(360_000L);
        assertThat(result.cashRatioPct()).isEqualByComparingTo("6.67");
    }

    /**
     * 003 T050 — 포지션 비중은 <b>총자산</b> 대비이고, 국내 포지션의 환율 효과는 0이다(FR-013).
     *
     * <p>비중의 분모가 주식 평가액이 아니라 총자산인 것이 중요하다: 003 US6 ⑧ 컷인("한 종목 80% 이상")이
     * 같은 정의를 쓰고(T065), 현금을 분모에서 빼면 현금 부자가 항상 집중 투자자로 보인다.
     * 모든 비중과 현금 비중의 합이 100이 되는 것도 그래서다.
     */
    @Test
    void positionWeightIsAgainstTotalAsset_andDomesticHasNoFxEffect() {
        wallet(24_000L);
        Company nvda = company(2L, "NVDA", "USD");
        Company samsung = company(1L, "005930", "KRW");
        quote(nvda, "120");
        quote(samsung, "70000");
        positions(position(2L, 2, "100", "1300"), position(1L, 1, "68000", "1"));
        fx("1400");

        AssetValuationService.Valuation result = service.valuate(WALLET_ID);

        // 총자산 = 현금 24,000 + NVDA 336,000 + 삼성 70,000 = 430,000
        assertThat(result.totalAssetKrw()).isEqualTo(430_000L);

        AssetValuationService.PositionView us = result.positions().get(0);
        assertThat(us.valueKrw()).isEqualTo(336_000L);
        assertThat(us.weightPct()).isEqualByComparingTo("78.14");   // 336,000 / 430,000
        assertThat(us.fxEffectKrw()).isEqualTo(24_000L);

        AssetValuationService.PositionView domestic = result.positions().get(1);
        assertThat(domestic.valueKrw()).isEqualTo(70_000L);
        assertThat(domestic.weightPct()).isEqualByComparingTo("16.28");   // 70,000 / 430,000
        assertThat(domestic.fxEffectKrw()).as("국내는 환율에 노출되지 않는다").isZero();
        assertThat(domestic.pnlKrw()).isEqualTo(2_000L);                 // (70,000 − 68,000) × 1주

        assertThat(us.weightPct().add(domestic.weightPct()).add(result.cashRatioPct()))
                .as("비중의 합 = 100%")
                .isEqualByComparingTo("100.00");
    }

    /** 포지션마다 환율을 다시 묻지 않는다 — 한 응답 안에서는 모든 포지션이 같은 값을 본다(헌법 III). */
    @Test
    void fxGateIsCalledOncePerValuation() {
        wallet(0L);
        Company nvda = company(2L, "NVDA", "USD");
        Company aapl = company(3L, "AAPL", "USD");
        quote(nvda, "200");
        quote(aapl, "150");
        positions(position(2L, 1, "180", "1300"), position(3L, 1, "140", "1300"));
        fx("1400");

        service.valuate(WALLET_ID);

        verify(fxGate).getUsdKrwRate();
    }

    /** 현재가를 못 읽으면 그대로 전파한다 — 틀린 자산을 보여 주느니 카드를 비운다(FR-029). */
    @Test
    void quoteFailurePropagatesAsQuoteUnavailable() {
        wallet(0L);
        company(2L, "NVDA", "USD");
        // quote()를 부르지 않는다 — 일괄 조회가 결측을 부재로 주므로 맵에 키가 없는 것이
        // 곧 "시세를 못 읽었다"다(012). 예전에는 getQuote가 던지도록 스텁했다.
        positions(position(2L, 3, "180", "1300"));

        assertThatThrownBy(() -> service.valuate(WALLET_ID))
                .isInstanceOfSatisfying(CustomError.class,
                        error -> assertThat(error.code()).isEqualTo(ErrorCode.QUOTE_UNAVAILABLE));
    }
}
