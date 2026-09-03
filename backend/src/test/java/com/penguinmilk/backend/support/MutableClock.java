package com.penguinmilk.backend.support;

import java.time.Clock;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;

/**
 * 테스트에서 "서버 시각"을 고정·이동하기 위한 {@link Clock}(003 quickstart §0 "시각을 core에서 목 주입").
 * {@code ClockConfig.systemClock()}은 {@code @ConditionalOnMissingBean}이라 {@code @TestConfiguration}이
 * 이 빈을 주면 그쪽이 이긴다. {@link com.penguinmilk.backend.order.MarketHours}가 이 값으로 개폐를 판정한다.
 */
public final class MutableClock extends Clock {

    private volatile Instant instant;
    private final ZoneId zone;

    private MutableClock(Instant instant, ZoneId zone) {
        this.instant = instant;
        this.zone = zone;
    }

    /** ISO-8601 offset 문자열(예: {@code 2026-08-31T11:00:00+09:00})로 초기화, 존은 UTC. */
    public static MutableClock at(String isoOffsetDateTime) {
        return new MutableClock(OffsetDateTime.parse(isoOffsetDateTime).toInstant(), ZoneOffset.UTC);
    }

    public void set(String isoOffsetDateTime) {
        this.instant = OffsetDateTime.parse(isoOffsetDateTime).toInstant();
    }

    public void set(Instant instant) {
        this.instant = instant;
    }

    @Override
    public Instant instant() {
        return instant;
    }

    @Override
    public ZoneId getZone() {
        return zone;
    }

    @Override
    public Clock withZone(ZoneId zone) {
        return new MutableClock(instant, zone);
    }
}
