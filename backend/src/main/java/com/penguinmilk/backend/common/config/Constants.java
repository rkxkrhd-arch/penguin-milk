package com.penguinmilk.backend.common.config;

/**
 * 확정 상수 — 값의 진실은 Cushion spec/plan.md §14 (헌법 추가 제약).
 * SEED_KRW·FX_CACHE_TTL 환경 변수는 개발용 오버라이드로만 읽는다.
 */
public final class Constants {

    public static final long SEED_KRW = envLong("SEED_KRW", 10_000_000L);
    public static final long FX_CACHE_TTL_SECONDS = envLong("FX_CACHE_TTL", 3600L);
    public static final String NICKNAME_PATTERN = "^[가-힣A-Za-z0-9]{2,12}$";
    public static final int SESSION_TTL_DAYS = 7;
    public static final int RIVAL_MAX = 20;

    private Constants() {
    }

    private static long envLong(String name, long defaultValue) {
        String v = System.getenv(name);
        if (v == null || v.isBlank()) {
            return defaultValue;
        }
        return Long.parseLong(v);
    }
}
