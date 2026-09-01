package com.penguinmilk.backend.common.config;

import com.penguinmilk.backend.company.Company;
import com.penguinmilk.backend.company.CompanyRepository;
import com.penguinmilk.backend.company.DailyPrice;
import com.penguinmilk.backend.company.DailyPriceRepository;
import com.penguinmilk.backend.fx.FxCacheWarmer;
import com.penguinmilk.backend.quote.QuoteService;
import com.penguinmilk.backend.ranking.RankingBoard;
import com.penguinmilk.backend.wallet.AssetValuationService;
import com.penguinmilk.backend.wallet.Wallet;
import com.penguinmilk.backend.wallet.WalletRepository;
import java.time.ZoneOffset;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Profile;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

/**
 * seed 프로파일 전용(R-10) — Flyway(V1 + R__ seed) 적용 뒤 Redis를 채운다. 멱등.
 * 1) price:{mkt}:{code} — daily_price 최근 2일 종가로 현재가 목을 만든다(QuoteService 형식).
 * 2) 환율 캐시 — FxCacheWarmer.warmFromDb() 호출. SeedRunner가 fx: 키를 직접 쓰지 않는다(헌법 III, T031).
 * 3) ranking:live ZSET — 지갑마다 AssetValuationService.valuate() 값을 RankingBoard로 올린다
 *    (별도 계산 금지 — NF-01·R-05. 키를 직접 만지지 않는 이유는 RankingBoard 주석 참고).
 */
@Component
@Profile("seed")
public class SeedRunner implements ApplicationRunner {



    private static final Logger log = LoggerFactory.getLogger(SeedRunner.class);

    private final CompanyRepository companyRepository;
    private final DailyPriceRepository dailyPriceRepository;
    private final WalletRepository walletRepository;
    private final AssetValuationService assetValuationService;
    private final FxCacheWarmer fxCacheWarmer;
    private final StringRedisTemplate redis;
    private final RankingBoard rankingBoard;

    public SeedRunner(CompanyRepository companyRepository, DailyPriceRepository dailyPriceRepository,
            WalletRepository walletRepository, AssetValuationService assetValuationService,
            FxCacheWarmer fxCacheWarmer, StringRedisTemplate redis, RankingBoard rankingBoard) {
        this.companyRepository = companyRepository;
        this.dailyPriceRepository = dailyPriceRepository;
        this.walletRepository = walletRepository;
        this.assetValuationService = assetValuationService;
        this.fxCacheWarmer = fxCacheWarmer;
        this.redis = redis;
        this.rankingBoard = rankingBoard;
    }

    @Override
    public void run(ApplicationArguments args) {
        seedPrices();
        fxCacheWarmer.warmFromDb();
        seedRanking();
        log.info("seed runner done");
    }

    private void seedPrices() {
        int seeded = 0;
        for (Company company : companyRepository.findAll()) {
            List<DailyPrice> recent = dailyPriceRepository.findRecent(company.getId(), PageRequest.of(0, 2));
            if (recent.isEmpty()) {
                continue;
            }
            DailyPrice last = recent.get(0);
            DailyPrice prev = recent.size() > 1 ? recent.get(1) : last;
            long asOfEpoch = last.getTradeDate().atTime(7, 0).toEpochSecond(ZoneOffset.UTC);
            String value = last.getCloseLocal().toPlainString() + "|" + prev.getCloseLocal().toPlainString()
                    + "|" + asOfEpoch;
            redis.opsForValue().set(QuoteService.priceKey(company.getMarket(), company.getCode()), value);
            seeded++;
        }
        log.info("seeded {} price keys", seeded);
    }

    private void seedRanking() {
        for (Wallet wallet : walletRepository.findByKind(Wallet.KIND_LIVE)) {
            var valuation = assetValuationService.valuate(wallet.getId());
            rankingBoard.put(wallet.getUserId(), valuation.totalAssetKrw());
        }
        log.info("seeded ranking:live");
    }
}
