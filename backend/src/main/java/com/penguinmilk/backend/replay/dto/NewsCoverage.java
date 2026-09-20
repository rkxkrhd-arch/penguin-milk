package com.penguinmilk.backend.replay.dto;

import java.time.LocalDate;
import java.util.List;

/**
 * 계약 {@code NewsCoverage} — 열람 가능한 날짜(009 FR-008·FR-010·FR-014).
 *
 * <p>최솟값·최댓값을 주지 않고 날짜를 나열한다. 확정 창이 셋이라 창 사이가 비어 있는 것이 정상이고,
 * "언제부터 볼 수 있는가"의 답도 하나가 아니다 — 그래서 {@code ranges}가 따로 있다.
 *
 * @param days   백필이 끝난 날짜 전부, 오름차순. 국가를 합쳐 날짜별 한 행
 * @param ranges {@code days}를 연속 구간으로 접은 것 — 창 셋이면 셋
 */
public record NewsCoverage(List<Day> days, List<Range> ranges) {

    /** @param topicCount 다섯 나라의 합 */
    public record Day(LocalDate date, int topicCount) {
    }

    /**
     * @param days 구간에서 <b>실제로 열람 가능한 날 수</b>. 달력 길이가 아니다 — 주말과 양국 동시
     *             휴장일에는 토픽이 귀속되지 않아(007 FR-004) 그 날은 세지 않는다. 구간을 끊는
     *             기준도 같다: 거래일이 비면 끊고, 주말은 넘긴다
     */
    public record Range(LocalDate from, LocalDate to, int days) {
    }
}
