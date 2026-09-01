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
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.Test;

/**
 * T044 (FR-026, R-05) — 총 평가자산 단일 함수의 돈 계산.
 * 헤더·지갑 화면·랭킹이 전부 이 함수를 부르므로 여기가 틀리면 세 곳이 같이 틀린다.
 * 돈 경로라 구현보다 테스트가 먼저다(헌법 IX).
 *
 * <p>이 단계에서 못박는 것: 총 평가자산 = 현금 + Σ(수량 × 현재가 × 환율) · 국내 환율은 1 ·
 * <b>합산 후 1회 반올림</b>(포지션별 반올림 아님) · 환율은 valuation당 1회 · 국내만 보유하면 조회조차 안 함.
 * 손익 분해(주가 효과·환율 효과)는 US2(T054)가 채우므로 여기서는 0이다.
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

    /** Quote를 먼저 다 만든 뒤 스텁한다 — when(...) 안에서 다른 목을 부르면 Mockito가 꼬인다. */
    private void quote(Company company, String price) {
        BigDecimal priceLocal = new BigDecimal(price);
        QuoteService.Quote quote = new QuoteService.Quote(company.getId(), priceLocal,
                company.getCurrency(), OffsetDateTime.now(), 0, BigDecimal.ZERO, priceLocal);
        when(quoteService.getQuote(company)).thenReturn(quote);
    }

    private void positions(Position... rows) {
        when(positionRepository.findByWalletId(WALLET_ID)).thenReturn(Arrays.asList(rows));
        when(companyRepository.findAllById(any())).thenReturn(companies);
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
        Company nvda = company(2L, "NVDA", "USD");
        when(quoteService.getQuote(nvda)).thenThrow(new CustomError(ErrorCode.QUOTE_UNAVAILABLE));
        positions(position(2L, 3, "180", "1300"));

        assertThatThrownBy(() -> service.valuate(WALLET_ID))
                .isInstanceOfSatisfying(CustomError.class,
                        error -> assertThat(error.code()).isEqualTo(ErrorCode.QUOTE_UNAVAILABLE));
    }

    /** 손익 분해는 아직 US2 몫 — 골격 단계에서는 0으로 나간다(형태만 계약에 맞춘다). */
    @Test
    void pnlIsNotComputedYetInThisPhase() {
        wallet(0L);
        Company nvda = company(2L, "NVDA", "USD");
        quote(nvda, "200");
        positions(position(2L, 3, "180", "1300"));
        fx("1400");

        AssetValuationService.Valuation result = service.valuate(WALLET_ID);

        assertThat(result.pnlKrw()).isZero();
        assertThat(result.priceEffectKrw()).isZero();
        assertThat(result.fxEffectKrw()).isZero();
    }
}
