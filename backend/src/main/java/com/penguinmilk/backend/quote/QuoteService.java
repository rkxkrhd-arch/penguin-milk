package com.penguinmilk.backend.quote;

import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import com.penguinmilk.backend.company.Company;
import com.penguinmilk.backend.company.CompanyRepository;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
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
        String[] parts = raw.split("\\|");
        BigDecimal price = new BigDecimal(parts[0]);
        BigDecimal prevClose = new BigDecimal(parts[1]);
        OffsetDateTime asOf = Instant.ofEpochSecond(Long.parseLong(parts[2])).atOffset(ZoneOffset.UTC);
        BigDecimal changePct = prevClose.signum() == 0 ? BigDecimal.ZERO
                : price.subtract(prevClose)
                        .multiply(BigDecimal.valueOf(100))
                        .divide(prevClose, 2, RoundingMode.HALF_UP);
        int delayedMinutes = "US".equals(company.getMarket()) ? 15 : 0;
        return new Quote(company.getId(), price, company.getCurrency(), asOf, delayedMinutes, changePct, prevClose);
    }
}
