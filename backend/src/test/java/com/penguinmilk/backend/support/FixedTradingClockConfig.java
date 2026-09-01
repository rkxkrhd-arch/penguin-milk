package com.penguinmilk.backend.support;

import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;

/**
 * 003 주문 통합 테스트용 고정 시각 — 2026-08-31(월) 11:00 KST = 국내 거래일·장중
 * ({@code seed/R__002_calendar_fx.sql}의 {@code market_calendar}). 미국은 이 시각 휴장.
 * 테스트가 {@link MutableClock#set(String)}으로 마감 후·다음날 등으로 옮길 수 있다.
 */
@TestConfiguration
public class FixedTradingClockConfig {

    public static final String KR_TRADING_11AM = "2026-08-31T11:00:00+09:00";

    @Bean
    @Primary
    public MutableClock clock() {
        return MutableClock.at(KR_TRADING_11AM);
    }
}
