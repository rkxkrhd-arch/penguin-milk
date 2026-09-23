package com.penguinmilk.backend.quote;

import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import com.penguinmilk.backend.company.Company;
import com.penguinmilk.backend.company.CompanyRepository;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

/**
 * 공유 계약 ③ 현재가 — Redis price:{mkt}:{code}의 마지막 값을 읽는다(원천 수집은 007).
 * 값 형식: "price|prevClose|asOfEpochSeconds" (SeedRunner·007 수집기가 같은 형식으로 SET).
 */
@Service
public class QuoteService {

    private final StringRedisTemplate redis;
    private final CompanyRepository companyRepository;

    public QuoteService(StringRedisTemplate redis, CompanyRepository companyRepository) {
        this.redis = redis;
        this.companyRepository = companyRepository;
    }

    public record Quote(long companyId, BigDecimal price, String currency, OffsetDateTime asOf,
            int delayedMinutes, BigDecimal changePct, BigDecimal prevClose) {
    }

    public static String priceKey(String market, String code) {
        return "price:" + market + ":" + code;
    }

    public Quote getQuote(long companyId) {
        Company company = companyRepository.findById(companyId)
                .orElseThrow(() -> new CustomError(ErrorCode.NOT_FOUND, "종목을 찾을 수 없습니다"));
        return getQuote(company);
    }

    public Quote getQuote(Company company) {
        String raw = redis.opsForValue().get(priceKey(company.getMarket(), company.getCode()));
        if (raw == null) {
            throw new CustomError(ErrorCode.QUOTE_UNAVAILABLE);
        }
        return toQuote(company, raw);
    }

    /**
     * 여러 종목의 현재가를 <b>MGET 한 번</b>으로 읽는다 (012).
     *
     * <p><b>왜 복수형을 따로 두나.</b> {@link #getQuote(Company)}를 루프로 부르면 종목 수만큼
     * Redis 왕복이 난다. 스크리너는 한 화면에 48종목까지 가므로 왕복이 0.3ms여도 14ms가 순수
     * 대기다. 값은 그대로이고 왕복만 줄이므로 응답 계약은 바뀌지 않는다.
     *
     * <p><b>결측이 예외가 아니라 부재다.</b> 단건 경로는 키가 없으면 {@code QUOTE_UNAVAILABLE}을
     * 던진다 — 종목 하나를 보여 달라는 요청이라 답이 없으면 실패가 맞다. 그런데 목록 경로에서
     * 한 종목의 키가 없다고 목록 전체를 죽이면 안 된다(002 FR-028·029). 부르는 쪽 셋이 이미
     * "못 읽은 종목은 건너뛴다"로 동작하므로 맵에서 빠지는 것이 그대로 맞물린다.
     *
     * <p>지갑 평가처럼 <b>하나라도 빠지면 안 되는</b> 호출부는 맵에 없는 것을 보고 스스로 던진다.
     * 그 판단을 여기서 대신하지 않는 이유는, 같은 결측이 어떤 화면에서는 degrade이고 어떤
     * 화면에서는 실패이기 때문이다.
     *
     * @return companyId → Quote. 시세를 못 읽은 종목은 <b>키가 없다</b>
     */
    public Map<Long, Quote> getQuotes(List<Company> companies) {
        if (companies.isEmpty()) {
            return Map.of();
        }
        List<String> keys = companies.stream()
                .map(company -> priceKey(company.getMarket(), company.getCode()))
                .toList();
        List<String> values = redis.opsForValue().multiGet(keys);
        if (values == null) {
            return Map.of();
        }
        Map<Long, Quote> quotes = new LinkedHashMap<>();
        for (int i = 0; i < companies.size(); i++) {
            String raw = values.get(i);
            if (raw != null) {
                Company company = companies.get(i);
                quotes.put(company.getId(), toQuote(company, raw));
            }
        }
        return quotes;
    }

    /** 값 형식 "price|prevClose|asOfEpochSeconds" — 단건과 일괄이 같은 파서를 쓴다. */
    private static Quote toQuote(Company company, String raw) {
        String[] parts = raw.split("\\|");
        BigDecimal price = new BigDecimal(parts[0]);
        BigDecimal prevClose = new BigDecimal(parts[1]);
        OffsetDateTime asOf = Instant.ofEpochSecond(Long.parseLong(parts[2])).atOffset(ZoneOffset.UTC);
        // 011 시세 통로가 같은 두 값을 내보낸다. 산식을 여기 두면 두 벌이 되므로 QuoteMath 하나를 쓴다.
        BigDecimal changePct = QuoteMath.changePct(price, prevClose);
        int delayedMinutes = QuoteMath.delayedMinutes(company.getMarket());
        return new Quote(company.getId(), price, company.getCurrency(), asOf, delayedMinutes, changePct, prevClose);
    }
}
