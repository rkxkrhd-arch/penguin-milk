package com.penguinmilk.backend.order;

import java.math.BigDecimal;
import java.util.Arrays;
import java.util.List;

/**
 * 컷인 조건 8개 → 이미지 키 상수 맵 + 우선순위 + <b>체결 시점 판정</b>(FR-016·017,
 * research.md R-11, contracts/constants.md §4, T004·T064).
 *
 * <p>조건→키 매핑은 상수다: DB 테이블·Kafka 토픽·이벤트를 만들지 않는다(헌법 V). 이미지 파일이
 * 하나도 없어도 매매는 정상(FR-018) — 클라이언트가 키에 해당하는 에셋이 없으면 조용히 무시한다.
 *
 * <p>{@link #decide(Context)}는 <b>순수 함수</b>다 — 조회는 {@code OrderService}(T065)가 하고
 * 여기서는 값만 본다. 동시 충족 시 우선순위 ①→⑧ 순서로 1개만. 판정 데이터가 없으면(해당 필드
 * {@code null}) 그 조건은 불충족으로 본다 → 컷인 생략, 체결은 정상(Edge Case).
 *
 * <p><b>"같은 조건 하루 1회"는 서버가 아니라 화면이 기억한다</b>(004 R-10). 컷인 전용 테이블·이벤트는
 * 헌법 V로 기각됐고 {@code backend.order}는 Redis 직접 접근이 막혀 있다(헌법 VI). 남은 자리는
 * 클라이언트였다 — 프론트 {@code useCutInOnce}가 {@code localStorage}에 `키:KST 날짜`를 적는다.
 * 표시 이력은 잃어도 손해가 컷인 한 번 더 뜨는 것뿐이라 이 정도 보장이 맞다.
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

    /** 004(포트폴리오 열람)가 판정하는 조건 ③⑤⑥⑦, 우선순위 오름차순. */
    public static final List<CutInRule> AT_PORTFOLIO_VIEW = Arrays.stream(values())
            .filter(r -> r.judgedAt == JudgedAt.PORTFOLIO_VIEW)
            .sorted((a, b) -> Integer.compare(a.priority, b.priority))
            .toList();

    // ── 판정 임계값 (constants.md §4) ──────────────────────────────

    /** ② 직전 5거래일 등락률이 이 값 이하인 종목을 매수. */
    private static final BigDecimal AVERAGING_DOWN_PCT = new BigDecimal("-5");

    /** ④ 매도 익절률이 이 값 이상. */
    private static final BigDecimal TAKE_PROFIT_PCT = new BigDecimal("10");

    /** ⑧ 체결 후 한 종목 비중이 이 값 이상. */
    private static final BigDecimal ALL_IN_WEIGHT_PCT = new BigDecimal("80");

    /**
     * ③ 매도한 종목이 매도가 대비 이 값 이상 급등.
     *
     * <p>④ {@code TAKE_PROFIT_PCT}와 숫자가 같지만 <b>다른 것을 재는 값</b>이다 — ④는 내가 실현한
     * 익절률이고 ③은 팔고 난 뒤 시장이 더 간 폭이다. 하나로 합치면 한쪽 기준이 바뀔 때
     * 다른 쪽이 조용히 따라간다.
     */
    private static final BigDecimal SOLD_TOO_EARLY_SURGE_PCT = new BigDecimal("10");

    /** ⑤ 누적 수익률이 이 값 이상. */
    private static final BigDecimal GENIUS_RETURN_PCT = new BigDecimal("20");

    /** ⑥ 누적 수익률이 이 값 이하. */
    private static final BigDecimal HODL_RETURN_PCT = new BigDecimal("-20");

    /** ⑦ 전액 현금인데 그 시장 평균 등락률이 이 값 이상. */
    private static final BigDecimal WATCHING_MARKET_PCT = new BigDecimal("3");

    /**
     * 체결 1건의 판정 입력. 조회·계산은 호출부(T065)가 하고 여기서는 값만 본다.
     * {@code null}은 "판정 데이터 없음" — 그 조건은 불충족으로 본다.
     *
     * @param sell              매도면 {@code true}
     * @param firstBuy          ① 계정의 첫 매수 체결인가({@code OrderRepository.countLiveByUserId} — live 지갑만, 009 FR-024)
     * @param fiveDayChangePct  ② 직전 5거래일 등락률(%). 일봉 6개 미만이면 {@code null}
     * @param realizedGainPct   ④ 매도 익절률(%) = (체결가 − 평단) / 평단 × 100. 매수면 {@code null}
     * @param holdingWeightPct  ⑧ 체결 후 그 종목 비중(%). 총 평가자산 0이면 {@code null}
     */
    public record Context(
            boolean sell,
            boolean firstBuy,
            BigDecimal fiveDayChangePct,
            BigDecimal realizedGainPct,
            BigDecimal holdingWeightPct) {
    }

    /**
     * 체결 직후 판정 — 충족하는 조건 중 <b>우선순위 최상 1개</b>, 없으면 {@code null}(FR-016·017).
     */
    public static CutInRule decide(Context ctx) {
        for (CutInRule rule : AT_PLACEMENT) {
            if (rule.matches(ctx)) {
                return rule;
            }
        }
        return null;
    }

    /**
     * 포트폴리오 열람 1건의 판정 입력 (004 FR-016). 조회는 {@code PortfolioService}가 하고
     * 여기서는 값만 본다. {@code null}은 "판정 데이터 없음" — 그 조건은 불충족으로 본다.
     *
     * @param cumulativeReturnPct ⑤⑥ 누적 수익률(%) = (총 평가자산 − 시드) ÷ 시드 × 100
     * @param bestSoldSurgePct    ③ 최근 7일 매도 중 <b>매도가 대비 현재가 상승률이 가장 큰</b> 값(%).
     *                            해당 매도가 없거나 시세를 못 읽으면 {@code null}
     * @param holdsNothing        ⑦ 보유 종목이 하나도 없는가(전액 현금)
     * @param marketAveragePct    ⑦ 그 시장 종목 평균 등락률(%). 못 읽으면 {@code null}
     */
    public record PortfolioContext(
            BigDecimal cumulativeReturnPct,
            BigDecimal bestSoldSurgePct,
            boolean holdsNothing,
            BigDecimal marketAveragePct) {
    }

    /**
     * 포트폴리오 열람 시 판정 — 충족하는 조건 중 <b>우선순위 최상 1개</b>, 없으면 {@code null}
     * (FR-016·017).
     *
     * <p>③이 ⑤⑥보다 먼저인 것은 우선순위 표 그대로다 — "너무 일찍 팔았다"는 그 종목 하나에
     * 대한 구체적인 말이고, "천재/버티기"는 계정 전체에 대한 일반적인 말이다. 구체적인 쪽이 이긴다.
     */
    public static CutInRule decideAtPortfolioView(PortfolioContext ctx) {
        for (CutInRule rule : AT_PORTFOLIO_VIEW) {
            if (rule.matches(ctx)) {
                return rule;
            }
        }
        return null;
    }

    private boolean matches(PortfolioContext ctx) {
        return switch (this) {
            case SOLD_TOO_EARLY -> ctx.bestSoldSurgePct() != null
                    && ctx.bestSoldSurgePct().compareTo(SOLD_TOO_EARLY_SURGE_PCT) >= 0;
            case GENIUS -> ctx.cumulativeReturnPct() != null
                    && ctx.cumulativeReturnPct().compareTo(GENIUS_RETURN_PCT) >= 0;
            case HODL -> ctx.cumulativeReturnPct() != null
                    && ctx.cumulativeReturnPct().compareTo(HODL_RETURN_PCT) <= 0;
            case WATCHING -> ctx.holdsNothing()
                    && ctx.marketAveragePct() != null
                    && ctx.marketAveragePct().compareTo(WATCHING_MARKET_PCT) >= 0;
            default -> false; // ①②④⑧ — 체결 시점(003 소관)
        };
    }

    private boolean matches(Context ctx) {
        return switch (this) {
            case FIRST_BUY -> !ctx.sell() && ctx.firstBuy();
            case AVERAGING_DOWN -> !ctx.sell()
                    && ctx.fiveDayChangePct() != null
                    && ctx.fiveDayChangePct().compareTo(AVERAGING_DOWN_PCT) <= 0;
            case TAKE_PROFIT -> ctx.sell()
                    && ctx.realizedGainPct() != null
                    && ctx.realizedGainPct().compareTo(TAKE_PROFIT_PCT) >= 0;
            case ALL_IN -> ctx.holdingWeightPct() != null
                    && ctx.holdingWeightPct().compareTo(ALL_IN_WEIGHT_PCT) >= 0;
            default -> false; // ③⑤⑥⑦ — 포트폴리오 열람 시(decideAtPortfolioView)
        };
    }
}
