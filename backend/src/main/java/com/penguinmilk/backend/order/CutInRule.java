package com.penguinmilk.backend.order;

import java.util.Arrays;
import java.util.List;

/**
 * 컷인 조건 8개 → 이미지 키 상수 맵 + 우선순위(FR-016·017, research.md R-11, contracts/constants.md §4).
 *
 * <p>이 파일(T004)은 <b>상수·enum만</b> — 실제 판정 로직(체결 컨텍스트 → 키)은 T064가
 * {@code decide(...)} 메서드로 채운다. 조건→키 매핑은 상수다: DB 테이블·Kafka 토픽·이벤트를
 * 만들지 않는다(헌법 V). 이미지 파일이 하나도 없어도 매매는 정상(FR-018) — 클라이언트가
 * 키에 해당하는 에셋이 없으면 조용히 무시한다.
 *
 * <p>동시 충족 시 우선순위 ①→⑧ 순서로 1개만. 같은 조건은 하루 1회.
 */
public enum CutInRule {

    /** ① 계정의 첫 매수 체결. 판정: 체결 응답(003). */
    FIRST_BUY(1, "welcome", JudgedAt.PLACEMENT),

    /** ② 직전 5거래일 −5% 이하인 종목을 매수. 판정: 체결 응답(003). */
    AVERAGING_DOWN(2, "averaging_down", JudgedAt.PLACEMENT),

    /** ③ 매도한 종목이 매도가 대비 +10% 이상 급등(매도 후 7일 내, 1회). 판정: 포트폴리오 열람(004). */
    SOLD_TOO_EARLY(3, "sold_too_early", JudgedAt.PORTFOLIO_VIEW),

    /** ④ +10% 이상 익절 매도. 판정: 체결 응답(003). */
    TAKE_PROFIT(4, "take_profit", JudgedAt.PLACEMENT),

    /** ⑤ 포트폴리오 누적 수익률 +20% 이상. 판정: 포트폴리오 열람(004). */
    GENIUS(5, "genius", JudgedAt.PORTFOLIO_VIEW),

    /** ⑥ 포트폴리오 누적 수익률 −20% 이하. 판정: 포트폴리오 열람(004). */
    HODL(6, "hodl", JudgedAt.PORTFOLIO_VIEW),

    /** ⑦ 전액 현금인데 그 시장 6업종 평균 등락률 +3% 이상. 판정: 포트폴리오 열람(004). */
    WATCHING(7, "watching", JudgedAt.PORTFOLIO_VIEW),

    /** ⑧ 한 종목 비중 80% 이상. 판정: 체결 응답(003). */
    ALL_IN(8, "all_in", JudgedAt.PLACEMENT);

    /** 판정 시점 — 003이 체결 응답에 담는 것과 004가 열람 시 판정하는 것. */
    public enum JudgedAt {
        PLACEMENT,
        PORTFOLIO_VIEW
    }

    private final int priority;
    private final String imageKey;
    private final JudgedAt judgedAt;

    CutInRule(int priority, String imageKey, JudgedAt judgedAt) {
        this.priority = priority;
        this.imageKey = imageKey;
        this.judgedAt = judgedAt;
    }

    /** 우선순위(①=1 … ⑧=8). 낮을수록 먼저. */
    public int priority() {
        return priority;
    }

    /** 프론트가 해석하는 이미지 키(가칭). 파일이 없어도 매매는 정상. */
    public String imageKey() {
        return imageKey;
    }

    public JudgedAt judgedAt() {
        return judgedAt;
    }

    /** 003(체결 응답)이 판정하는 조건 ①②④⑧, 우선순위 오름차순. */
    public static final List<CutInRule> AT_PLACEMENT = Arrays.stream(values())
            .filter(r -> r.judgedAt == JudgedAt.PLACEMENT)
            .sorted((a, b) -> Integer.compare(a.priority, b.priority))
            .toList();
}
