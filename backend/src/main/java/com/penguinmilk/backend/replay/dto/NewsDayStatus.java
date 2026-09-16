package com.penguinmilk.backend.replay.dto;

import org.springframework.lang.Nullable;

/**
 * 계약 {@code NewsDayStatus} — 그 날의 뉴스 백필 상태(009 FR-008·FR-013).
 *
 * <p>토픽 존재 여부만으로는 <b>아직 채우지 않은 날</b>과 <b>채웠는데 뉴스가 없던 날</b>을 가를 수
 * 없어서 따로 있다. 앞은 {@code prepared=false}(화면 `이 시기는 아직 준비되지 않았습니다`), 뒤는
 * {@code prepared=true, topicCount=0}(1차의 빈 상태 문구 그대로, SC-005). 원천은
 * {@code news_day_status} 한 표다.
 *
 * @param prepared   {@code news_day_status}에 행이 있다. 국가별 경로는 그 나라의 행, 합산 경로는 아무 나라든
 * @param topicCount 기록된 토픽 수. {@code prepared=false}면 {@code null} — 모르는 값에 0을 쓰지 않는다(헌법 II)
 */
public record NewsDayStatus(boolean prepared, @Nullable Integer topicCount) {

    /** 행이 없는 날. */
    public static final NewsDayStatus NOT_PREPARED = new NewsDayStatus(false, null);

    public static NewsDayStatus prepared(int topicCount) {
        return new NewsDayStatus(true, topicCount);
    }
}
