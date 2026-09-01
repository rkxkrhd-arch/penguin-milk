package com.penguinmilk.backend.fx;

import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;

/**
 * stale 판정 규칙(R-04) — 나이가 아니라 "직전 영업일 고시인가".
 *
 * <p>"36시간 지나면 stale" 같은 나이 기준은 연휴에 오탐한다: 금요일 고시를 월요일 아침에 쓰는 건
 * 정상인데 stale로 표시된다. 원천이 영업일 11시 1회 고시라 기대 시각을 계산할 수 있다.
 * 주말·공휴일에는 직전 영업일 고시가 기대값이므로 stale이 아니다(FR-020 "별도 안내 없음").
 *
 * <p>달력 조회는 호출자(RedisFxGate)가 하고 여기는 판정만 한다 — 날짜 경계 규칙을
 * 컨테이너 없이 결정론적으로 검사하기 위해서다(company/calc의 계산기들과 같은 결).
 */
public final class FxStaleRule {

    /** 원천 고시 시각 — 영업일 11:00 KST 1회. */
    public static final LocalTime QUOTATION_TIME = LocalTime.of(11, 0);

    public static final ZoneId KST = ZoneId.of("Asia/Seoul");

    /** 기준 시장 — 원화 고시라 KR 달력을 본다. */
    public static final String CALENDAR_MARKET = "KR";

    private FxStaleRule() {
    }

    /**
     * 오늘 고시가 이미 나왔어야 하는가 — 오늘이 거래일이고 11:00을 지났으면 그렇다.
     * 그렇지 않으면 기대값은 직전 거래일 고시다.
     */
    public static boolean quotedToday(ZonedDateTime nowKst, boolean todayIsTradingDay) {
        return todayIsTradingDay && !nowKst.toLocalTime().isBefore(QUOTATION_TIME);
    }

    /** 기대 고시 시각 = 기준 거래일의 11:00 KST. */
    public static OffsetDateTime expectedQuotation(LocalDate baseTradingDay) {
        return baseTradingDay.atTime(QUOTATION_TIME).atZone(KST).toOffsetDateTime();
    }

    /** 고시 시각이 기대보다 이르면 지연된 값이다. 같은 시각은 정상. */
    public static boolean isStale(OffsetDateTime asOf, OffsetDateTime expectedQuotation) {
        return asOf.isBefore(expectedQuotation);
    }
}
