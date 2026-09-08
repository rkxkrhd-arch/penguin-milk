package com.penguinmilk.backend.common.config;

/**
 * 확정 상수 — 값의 진실은 Cushion spec/plan.md §14 (헌법 추가 제약).
 * SEED_KRW·FX_CACHE_TTL 환경 변수는 개발용 오버라이드로만 읽는다.
 */
public final class Constants {

    public static final long SEED_KRW = envLong("SEED_KRW", 10_000_000L);
    public static final long FX_CACHE_TTL_SECONDS = envLong("FX_CACHE_TTL", 3600L);
    /**
     * 닉네임 형식 — 2~16자 한글·영문·숫자·밑줄.
     *
     * <p><b>밑줄과 16자는 MVP 경품 이벤트가 요구한 것이다</b>(2026-09-08 오너 결정). 참가자는
     * {@code 부울경_4반_우재현}처럼 {@code [지역]_[반]_[이름]}으로 짓는데, 종전 규칙
     * ({@code ^[가-힣A-Za-z0-9]{2,12}$})은 구분자 {@code _}를 아예 받지 않았다. 16자인 것은
     * {@code 부울경_18반_남궁민수}가 정확히 12자라 종전 상한에 딱 걸렸기 때문이다 —
     * 성이 두 글자인 참가자가 상한 하나 때문에 이벤트에서 빠지는 일을 막는다.
     *
     * <p>이벤트 형식 자체는 여기서 강제하지 않는다. 그 판정은 프론트가 확정 직전에 한 번
     * 경고하는 데만 쓰고(프론트 {@code lib/nickname.ts}의 {@code EVENT_NICKNAME_PATTERN}),
     * 서버는 형식을 좁히지 않는다 — 이벤트에 참여하지 않는 사용자도 가입해야 한다.
     *
     * <p>DB CHECK({@code users_nickname_check})·계약 {@code Nickname} 스키마와 같은 값이다.
     */
    public static final String NICKNAME_PATTERN = "^[가-힣A-Za-z0-9_]{2,16}$";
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
