package com.penguinmilk.backend.quote;

import static org.assertj.core.api.Assertions.assertThat;

import com.penguinmilk.backend.company.Company;
import com.penguinmilk.backend.company.CompanyRepository;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import java.util.List;
import java.util.Map;
import java.util.Properties;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.data.redis.core.RedisCallback;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.test.context.ActiveProfiles;

/**
 * 012 — 시세 일괄 조회가 Redis 왕복을 하나로 접는지.
 *
 * <p><b>시간을 재지 않는다.</b> {@code OrderThroughputIT}가 세워 둔 이유가 그대로 적용된다 —
 * "N초 안에"를 단언하면 CI 머신 사정에 따라 초록·빨강이 흔들리고, 정작 회귀는 못 잡는다.
 * 대신 Redis 서버가 스스로 세는 명령 호출 수를 본다. 결정적이고, 누가 나중에 {@code getQuotes}를
 * 루프로 되돌리는 회귀를 정확히 잡는다.
 *
 * <p>왕복 수는 {@code INFO commandstats}에서 읽는다. 그래서 각 테스트가 재기 직전에
 * {@code CONFIG RESETSTAT}으로 counters를 0으로 만든다 — 컨테이너가 싱글턴이라 앞선 테스트의
 * 호출이 그대로 쌓여 있다.
 */
@SpringBootTest
@ActiveProfiles("seed")
class QuoteBatchIT extends PostgresRedisContainers {

    @Autowired
    private QuoteService quoteService;

    @Autowired
    private CompanyRepository companyRepository;

    @Autowired
    private StringRedisTemplate redis;

    @Test
    void getQuotes_readsAllPricesInOneRoundTrip() {
        List<Company> companies =
                companyRepository.findByIndustryAndMarketOrderByCode("semiconductor", "KR");
        assertThat(companies).hasSize(4);

        resetStats();
        Map<Long, QuoteService.Quote> quotes = quoteService.getQuotes(companies);

        assertThat(quotes).hasSize(4);
        assertThat(callsOf("get")).as("종목마다 GET을 내면 안 된다").isZero();
        assertThat(callsOf("mget")).as("MGET 한 번이어야 한다").isEqualTo(1);
    }

    @Test
    void getQuotes_matchesSingleFetchValues() {
        List<Company> companies =
                companyRepository.findByIndustryAndMarketOrderByCode("semiconductor", "KR");

        Map<Long, QuoteService.Quote> batch = quoteService.getQuotes(companies);

        for (Company company : companies) {
            assertThat(batch.get(company.getId()))
                    .as("일괄과 단건이 같은 값을 줘야 화면이 갈리지 않는다: %s", company.getCode())
                    .isEqualTo(quoteService.getQuote(company));
        }
    }

    /**
     * 시세가 없는 종목은 <b>예외가 아니라 부재</b>다. 단건 경로는 503을 던지지만(종목 하나를
     * 보여 달라는 요청이라 답이 없으면 실패가 맞다), 목록 경로에서 한 종목 때문에 목록 전체가
     * 죽으면 안 된다(002 FR-028·029).
     */
    @Test
    void getQuotes_omitsCompaniesWithoutPrice() {
        List<Company> companies =
                companyRepository.findByIndustryAndMarketOrderByCode("semiconductor", "KR");
        Company missing = companies.get(0);
        String key = QuoteService.priceKey(missing.getMarket(), missing.getCode());
        String saved = redis.opsForValue().get(key);
        assertThat(saved).as("시드가 채워 둔 키가 있어야 이 테스트가 성립한다").isNotNull();

        try {
            redis.delete(key);

            Map<Long, QuoteService.Quote> quotes = quoteService.getQuotes(companies);

            assertThat(quotes).doesNotContainKey(missing.getId());
            assertThat(quotes).hasSize(3);
        } finally {
            // 컨테이너가 싱글턴이라 지운 채로 두면 다른 테스트가 시세를 못 읽는다.
            redis.opsForValue().set(key, saved);
        }
    }

    @Test
    void getQuotes_emptyInputDoesNotTouchRedis() {
        resetStats();

        assertThat(quoteService.getQuotes(List.of())).isEmpty();

        assertThat(callsOf("mget")).isZero();
        assertThat(callsOf("get")).isZero();
    }

    private void resetStats() {
        redis.execute((RedisCallback<Object>) connection -> {
            connection.serverCommands().resetConfigStats();
            return null;
        });
    }

    /** {@code cmdstat_get:calls=48,usec=…}에서 calls만 꺼낸다. 호출이 없으면 줄 자체가 없다. */
    private long callsOf(String command) {
        Properties info = redis.execute(
                (RedisCallback<Properties>) connection -> connection.serverCommands().info("commandstats"));
        String raw = info == null ? null : info.getProperty("cmdstat_" + command);
        if (raw == null) {
            return 0L;
        }
        for (String part : raw.split(",")) {
            if (part.startsWith("calls=")) {
                return Long.parseLong(part.substring("calls=".length()));
            }
        }
        return 0L;
    }
}
