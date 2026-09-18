package com.penguinmilk.backend.replay.dto;

import com.penguinmilk.backend.company.Countries;
import com.penguinmilk.backend.company.MetricHelp;
import com.penguinmilk.backend.order.dto.CompanyRef;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import org.springframework.lang.Nullable;

/**
 * 계약 {@code ReplayWeek} — 주차 화면 네 가지(009 FR-033). 모든 날짜 필드가 {@code asOf.weekEndOn} 이하다
 * (FR-035 · SC-001). <b>해설 필드가 없다</b>(FR-049-A).
 *
 * @param tradable 그 주차에 미국 거래일이 하루라도 있는가. 없으면 매매를 막고 평가만(FR-030)
 * @param metricHelp ③의 지표 설명 7종. 키는 계약 {@code Metric.metric} enum({@code revenue_yoy} 등)이고
 *        값은 1차 스트립과 <b>같은 {@code metric_help} 행</b>이다. 종목마다 같으므로 한 벌만 싣는다
 */
public record ReplayWeek(ReplaySessionView session, AsOfBadge asOf, boolean tradable, List<Price> prices,
        List<Topic> topics, List<Metric> metrics, Map<String, MetricHelp> metricHelp,
        ReplayPortfolio portfolio) {

    /**
     * ① 그 주의 주가 변화 — 보유 종목 + 그 주차 토픽에 연결된 종목.
     *
     * @param tradeDate      커서 이하의 마지막 거래일
     * @param prevCloseLocal 직전 주차 종료일 이하의 마지막 종가. 없으면 {@code null}
     * @param changePct      주간 등락률(%). 직전 종가가 없으면 {@code null}
     */
    public record Price(CompanyRef company, LocalDate tradeDate, BigDecimal closeLocal,
            @Nullable BigDecimal prevCloseLocal, @Nullable BigDecimal changePct, boolean held) {
    }

    /**
     * ② 그 주에 발생한 토픽 — 제목·테마·톤만, 본문 없음(FR-009-A).
     *
     * @param viewed 이 회차에서 이미 연 토픽인가(FR-047)
     */
    public record Topic(long id, LocalDate occurredOn, Countries.Country country, String industry, String direction,
            String impact, String title, boolean fallback, int articleCount, boolean viewed) {
    }

    /**
     * ③ 그 시점 최신 공시 재무 — 공시일 ≤ 커서(SC-013).
     *
     * @param prev     직전 주차의 같은 값 — 변화 표시. 첫 주차면 {@code null}
     * @param industry 같은 (업종, 시장)의 그 주차 값으로 낸 평균 — 업종 평균 없이 표시하지 않는다(헌법 II)
     */
    public record Metric(CompanyRef company, LocalDate asOfOn, ReplayMetricValues values,
            @Nullable ReplayMetricValues prev, IndustryAverages industry) {
    }

    /** 지표 7종의 업종 평균 — 1차 {@code IndustryMetricAverage} 그대로(S4·S53). */
    public record IndustryAverages(IndustryStat per, IndustryStat pbr, IndustryStat revenueYoy, IndustryStat opYoy,
            IndustryStat opMargin, IndustryStat debtRatio, IndustryStat ocfSign) {
    }
}
