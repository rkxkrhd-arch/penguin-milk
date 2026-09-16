package com.penguinmilk.backend.replay.dto;

import com.penguinmilk.backend.order.dto.CompanyRef;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import org.springframework.lang.Nullable;

/**
 * 계약 {@code ReplayScorecard} — 회차 채점표(009 FR-043~FR-049-A). <b>순위·등수 필드가 없다</b>(FR-048).
 *
 * @param weeksPlayed     실제로 진행한 주차 수. {@code skip}이면 총 주 수보다 작다
 * @param finalAssetKrw   구간 끝 종가·환율로 평가한 총 평가자산
 * @param returnPct       1차 {@code Scorecard.cumulativeReturnPct}와 같은 산식
 * @param excessReturnPct {@code returnPct − spxReturnPct}. 벤치마크가 없으면 {@code null}
 * @param mddPct          주차 종가 평가값 시계열의 최대 낙폭 — 1차 {@code Scorecard.mddPct} 그대로
 * @param fxEffectKrw     Σ 수량 × 종가 × (구간 끝 환율 − 평균 체결 환율)
 * @param checkRatePct    이 회차 주문의 확인율 — 1차 {@code CheckRate} 그대로. 주문 0건이면 {@code null}
 * @param commentary      사람이 쓴 해설(FR-049-A). 채점 화면에서만
 */
public record ReplayScorecard(String runId, ScenarioPresetView preset, OffsetDateTime startedAt,
        OffsetDateTime endedAt, int weeksPlayed, int totalWeeks, long seedKrw, long finalAssetKrw,
        BigDecimal returnPct, Benchmark benchmark, @Nullable BigDecimal excessReturnPct, BigDecimal mddPct,
        List<Contribution> contributions, long fxEffectKrw, @Nullable BigDecimal checkRatePct,
        List<TimelineWeek> timeline, String commentary) {

    /**
     * 같은 기간 S&P500 매수 후 보유와 전액 현금(FR-044). 지수에 구멍이 있으면 값이 {@code null}이고
     * 사유가 실린다 — 보간하지 않는다.
     *
     * @param cashReturnPct 항상 0
     */
    public record Benchmark(@Nullable BigDecimal spxReturnPct, BigDecimal cashReturnPct,
            @Nullable String unavailableReason) {
    }

    /** 종목별 기여도(%p) — 1차 {@code Scorecard.contributions} 그대로. */
    public record Contribution(CompanyRef company, BigDecimal pctPoints) {
    }

    /**
     * 주차별 판단 이력(FR-047) — 무엇을 열어 보고 무엇을 사고팔았는지.
     *
     * @param sawButDidNotTrade 토픽을 열어 봤는데 매매가 없다 — 두 자료의 차집합
     */
    public record TimelineWeek(int weekNo, LocalDate weekEndOn, List<ViewedTopic> viewedTopics,
            List<TimelineOrder> orders, boolean sawButDidNotTrade) {
    }

    public record ViewedTopic(long id, @Nullable String title, LocalDate occurredOn) {
    }

    public record TimelineOrder(long orderId, CompanyRef company, String side, int qty, BigDecimal priceLocal,
            long amountKrw) {
    }
}
