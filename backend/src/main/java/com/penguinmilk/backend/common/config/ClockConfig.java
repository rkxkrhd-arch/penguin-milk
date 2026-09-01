package com.penguinmilk.backend.common.config;

import java.time.Clock;
import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * 서버 시각 단일 주입점(003 research.md R-06 — "서버 시각 기준", quickstart §0 "시각을 core에서 목 주입").
 * {@link com.penguinmilk.backend.order.MarketHours}·{@code OrderService}가 이 {@link Clock}으로 "지금"을 읽어
 * 장 개폐·확정 시점 재검사를 한다. 테스트는 {@code @TestConfiguration}/{@code @MockBean}으로 고정 시각을 준다
 * ({@code @ConditionalOnMissingBean}).
 */
@Configuration
public class ClockConfig {

    @Bean
    @ConditionalOnMissingBean
    public Clock systemClock() {
        return Clock.systemUTC();
    }
}
