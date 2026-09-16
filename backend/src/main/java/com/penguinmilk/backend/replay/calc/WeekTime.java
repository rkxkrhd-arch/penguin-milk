package com.penguinmilk.backend.replay.calc;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;

/**
 * 주차 종료일을 <b>시각</b>으로 바꾸는 규칙 둘(009 FR-030·FR-039 · S5).
 *
 * <p>세션은 시계를 읽지 않으므로 필요한 시각은 전부 커서 날짜에서 만든다. 만드는 곳이 둘 이상이면
 * 체결 시각과 환율 기준 시각이 서로 다른 날로 갈릴 수 있어 여기 한 곳에 둔다.
 */
public final class WeekTime {

    /** 미국 장 마감 — 세션 체결은 그 주차 마지막 날 마감에 이뤄진 것으로 적는다. */
    static final ZoneId NEW_YORK = ZoneId.of("America/New_York");
    static final LocalTime US_CLOSE = LocalTime.of(16, 0);

    /** 환율 기준 — 그 날의 마지막 순간(KST). 종료일 당일 11:00 고시를 포함해야 한다. */
    static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");
    static final LocalTime FX_CUTOFF = LocalTime.of(23, 59);

    private WeekTime() {
    }

    /** {@code orders.executed_at}에 박히는 체결 시각 — 종료일 16:00 뉴욕. */
    public static OffsetDateTime executedAt(LocalDate weekEndOn) {
        return weekEndOn.atTime(US_CLOSE).atZone(NEW_YORK).toOffsetDateTime();
    }

    /** {@code FxGate.getUsdKrwRate(at)}에 넘기는 시점 — 종료일 23:59 KST 이하의 최신 고시. */
    public static Instant fxAsOf(LocalDate weekEndOn) {
        return weekEndOn.atTime(FX_CUTOFF).atZone(SEOUL).toInstant();
    }

    /**
     * 체결 시각에서 주차 종료일을 되찾는다 — 재도착한 주문의 환율을 다시 조회할 때 쓴다.
     * {@link #executedAt}의 역함수다(뉴욕 날짜).
     */
    public static LocalDate weekEndOf(OffsetDateTime executedAt) {
        return executedAt.atZoneSameInstant(NEW_YORK).toLocalDate();
    }
}
