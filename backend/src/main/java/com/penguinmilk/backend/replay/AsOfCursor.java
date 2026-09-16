package com.penguinmilk.backend.replay;

import java.time.LocalDate;
import java.util.Objects;

/**
 * 커서 값 — 세션이 "지금"이라고 부르는 시점 (FR-035 · FR-042 · plan-serving S1·S2).
 *
 * <p><b>이 패키지의 모든 조회 메서드가 첫 인자로 필수로 받는다.</b> 인자를 필수로 두면 "커서 없는
 * 조회 금지"(FR-036)가 리뷰의 일이 아니라 컴파일러의 일이 된다. 기존 조회에 {@code Optional<LocalDate>}를
 * 더하는 방식을 기각한 이유가 이것이다 — 인자를 안 넘긴 호출부가 조용히 오늘을 본다.
 *
 * <p>게이트가 거르는 기준은 {@link #weekEndOn()} <b>하나</b>다(FR-035 표). 가격·거래량·토픽·공시일·환율
 * 전부 이 날짜 이하만 본다. 매번 달력에서 다시 계산하지 않고 {@code replay_session.week_end_on}에
 * 저장된 값을 그대로 나른다 — 계산하는 곳마다 규칙이 갈리면 배지와 본문이 어긋난다(SC-002).
 *
 * <p>값 객체다. 세션 엔티티({@code ReplaySession})에서 {@code ReplaySession#cursor()}로 뜯어내며,
 * 커서를 손으로 만드는 곳은 테스트뿐이어야 한다.
 *
 * @param sessionId 세션(회차) id
 * @param runId     회차 식별자 — 플레이 지갑의 {@code wallet.run_id}와 같은 값
 * @param walletId  그 회차의 플레이 지갑
 * @param weekNo    현재 주차(1부터)
 * @param totalWeeks 프리셋의 총 주 수
 * @param weekEndOn 현재 주차 종료일 — <b>as-of 게이트의 유일한 기준</b>
 */
public record AsOfCursor(long sessionId, String runId, long walletId, int weekNo, int totalWeeks,
        LocalDate weekEndOn) {

    public AsOfCursor {
        Objects.requireNonNull(runId, "runId");
        Objects.requireNonNull(weekEndOn, "weekEndOn");
        if (weekNo < 1 || weekNo > totalWeeks) {
            throw new IllegalArgumentException("주차가 범위 밖이다: " + weekNo + "/" + totalWeeks);
        }
    }

    /**
     * 커서 이후 날짜인가 — 응답에 실을 값을 한 번 더 확인하는 자리에서 쓴다.
     *
     * <p>조회가 이미 {@code <= week_end_on}으로 거르므로 정상 경로에서는 언제나 거짓이다. 참이 나오면
     * 조회 조건이 빠진 것이고, 그때 빈 결과로 대체하지 않고 실패해야 한다(FR-036).
     */
    public boolean leaks(LocalDate date) {
        return date != null && date.isAfter(weekEndOn);
    }

    /** 마지막 주차인가 — 여기서 전진하면 세션이 끝나고 채점으로 간다(FR-043). */
    public boolean isLastWeek() {
        return weekNo >= totalWeeks;
    }
}
