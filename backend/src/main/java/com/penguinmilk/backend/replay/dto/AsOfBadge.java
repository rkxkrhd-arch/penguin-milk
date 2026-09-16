package com.penguinmilk.backend.replay.dto;

import com.penguinmilk.backend.replay.AsOfCursor;
import java.time.LocalDate;

/**
 * 계약 {@code AsOfBadge} — {@code 3주차 · 2020-03-13 기준}(009 FR-040).
 *
 * <p>값은 서버가 싣고 화면은 계산하지 않는다. 배지 날짜와 본문의 최대 날짜가 같아야 하므로(SC-002)
 * 둘 다 같은 커서에서 나온다 — 이 record는 커서를 그대로 옮길 뿐이다.
 */
public record AsOfBadge(int weekNo, int totalWeeks, LocalDate weekEndOn) {

    public static AsOfBadge of(AsOfCursor cursor) {
        return new AsOfBadge(cursor.weekNo(), cursor.totalWeeks(), cursor.weekEndOn());
    }
}
