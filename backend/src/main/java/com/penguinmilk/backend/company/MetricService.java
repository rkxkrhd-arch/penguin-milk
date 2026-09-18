package com.penguinmilk.backend.company;

import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import com.penguinmilk.backend.company.calc.IndustryMetricAverage;
import com.penguinmilk.backend.company.calc.Verdict;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 참고 지표 7종 — 002 FR-019~023 (T051 · 계약 {@code Metric}).
 *
 * <h2>항상 일곱 개를 내린다</h2>
 *
 * 값이 없어도, 업종 평균이 없어도 항목은 온다. <b>감추는 것은 화면의 일이다</b>(FR-023a) —
 * 서버가 골라 내리면 그 판단이 두 곳으로 갈리고, 계약 설명이
 * <i>"업종 평균이 없으면 화면은 그 지표를 렌더하지 않는다"</i>로 화면 쪽에 두었다.
 *
 * <p>순서도 고정이다 — {@code screens.md S5}의 3열 배치가 이 순서를 전제한다. 화면이 다시
 * 정렬하면 지표가 종목마다 다른 칸에 앉는다.
 *
 * <h2>업종 평균은 (업종, 시장) 기준이다</h2>
 *
 * §2-5가 그렇게 정했다. 001 DB 뷰 {@code industry_metric_avg}는 업종만으로 묶고 분모도 없어
 * 계약 {@code industryCount}를 만들 수 없다 — 왜 뷰를 쓰지 않는지는
 * {@link IndustryMetricAverage} docblock에 있다.
 *
 * <h2>지표마다 평균 규칙이 다르다</h2>
 *
 * <ul>
 *   <li>PER — <b>적자를 평균에서 뺀다</b>(음수가 평균을 끌어내려 업종이 싸 보인다)</li>
 *   <li>ocf_sign — <b>양수 비율</b>(부호의 산술평균은 없는 개념이다)</li>
 *   <li>나머지 — 결손만 뺀다</li>
 * </ul>
 *
 * 규칙을 지표 정의 옆에 붙여 둔다({@link Metric#average}) — 서비스 본문에 {@code switch}로
 * 두면 지표를 늘릴 때 잊는다.
 */
@Service
public class MetricService {

    /**
     * 계약 {@code Metric.metric} enum 7종 — <b>이 순서로 내린다</b>.
     *
     * <p>각 상수가 "스냅샷에서 어느 값을 읽는가"와 "평균을 어떻게 내는가"를 함께 갖는다.
     * 새 지표는 상수를 추가해야 하고, 추가하면 둘을 정하지 않을 수 없다.
     */
    private enum Metric {
        PER("per", MetricRepository.SnapshotRow::getPer, IndustryMetricAverage::ofPositiveOnly),
        PBR("pbr", MetricRepository.SnapshotRow::getPbr, IndustryMetricAverage::of),
        REVENUE_YOY("revenue_yoy", MetricRepository.SnapshotRow::getRevenueYoy, IndustryMetricAverage::of),
        OP_YOY("op_yoy", MetricRepository.SnapshotRow::getOpYoy, IndustryMetricAverage::of),
        OP_MARGIN("op_margin", MetricRepository.SnapshotRow::getOpMargin, IndustryMetricAverage::of),
        DEBT_RATIO("debt_ratio", MetricRepository.SnapshotRow::getDebtRatio, IndustryMetricAverage::of),
        OCF_SIGN("ocf_sign", MetricRepository.SnapshotRow::getOcfSign, IndustryMetricAverage::ofSign);

        private final String wire;
        private final Function<MetricRepository.SnapshotRow, BigDecimal> reader;
        private final Function<List<BigDecimal>, IndustryMetricAverage.Stat> average;

        Metric(String wire, Function<MetricRepository.SnapshotRow, BigDecimal> reader,
                Function<List<BigDecimal>, IndustryMetricAverage.Stat> average) {
            this.wire = wire;
            this.reader = reader;
            this.average = average;
        }
    }

    /** 계약 {@code Metric}과 1:1. */
    public record MetricItem(String metric, BigDecimal value, BigDecimal industryAvg,
            int industryCount, String verdict, MetricHelp help) {
    }

    /** 계약 {@code /metrics} 응답 — {@code {items: [...]}}. */
    public record Metrics(List<MetricItem> items) {
    }

    private final CompanyRepository companyRepository;
    private final MetricRepository metricRepository;

    public MetricService(CompanyRepository companyRepository, MetricRepository metricRepository) {
        this.companyRepository = companyRepository;
        this.metricRepository = metricRepository;
    }

    @Transactional(readOnly = true)
    public Metrics metrics(long companyId) {
        Company company = companyRepository.findById(companyId)
                .orElseThrow(() -> new CustomError(ErrorCode.NOT_FOUND, "종목을 찾을 수 없습니다"));

        MetricRepository.SnapshotRow own = metricRepository.findSnapshot(companyId);
        List<MetricRepository.SnapshotRow> peers =
                metricRepository.findIndustryPeers(company.getIndustry(), company.getMarket());
        Map<String, MetricHelp> helps = helpByMetric();

        List<MetricItem> items = new ArrayList<>(Metric.values().length);
        for (Metric metric : Metric.values()) {
            // 스냅샷 행 자체가 없는 종목도 있다(재무 수집 전) — 그때는 모든 값이 결손이다.
            BigDecimal value = own == null ? null : metric.reader.apply(own);
            IndustryMetricAverage.Stat stat =
                    metric.average.apply(peers.stream().map(metric.reader).toList());

            /*
             * `help`는 계약상 non-null이다. `metric_help`는 7행 고정 테이블이라 행이 비는 것은
             * **배포 오류**다 — 조용히 `null`을 내리면 화면이 `help.whatIs`에서 터지고,
             * 에러 경계가 없어 **상세 화면 전체가 사라진다**(FR-028·029 무력화, 코드리뷰 2026-09-02).
             *
             * 그래서 여기서 크게 실패시킨다. 그러면 `/metrics`만 500이 되고 참고 지표 영역에
             * `RetryCard`가 뜬다 — 헤더·차트·뉴스는 산다. 그게 FR-028이 요구하는 모양이다.
             */
            MetricHelp help = helps.get(metric.wire);
            if (help == null) {
                throw new CustomError(ErrorCode.INTERNAL,
                        "지표 도움말이 없습니다",
                        Map.of("metric", metric.wire, "hint", "metric_help 시드 7행을 확인한다"));
            }

            items.add(new MetricItem(
                    metric.wire,
                    value,
                    stat.average(),
                    stat.count(),
                    Verdict.of(metric.wire, value, stat.average(), stat.count()).wire(),
                    help));
        }
        return new Metrics(items);
    }

    /**
     * {@code metric_help} 7행을 지표별로. <b>과거 모의투자 주차 화면도 이것을 부른다</b>
     * ({@code ReplayWeekService} — 계약 {@code ReplayWeek.metricHelp}). 같은 행을 쓰라고 공개했다.
     *
     * <p>⚠️ <b>{@code caveat}에서 `다만 ` 접두사를 벗긴다.</b> 화면은 `다만`을 <b>라벨</b>로
     * 쓰는데(`screens.md S5` 툴팁 3줄) 시드 문구 7행이 전부 `"다만 …"`으로 시작해
     * <b>`다만  다만 이익이 …`</b>이 된다. screens.md의 툴팁 예시는 라벨 뒤에 그 말이 없으므로
     * <b>시드가 틀렸다</b> — 001에 정정을 요청했다({@code contracts/README.md §2-7} 요청 ⑱).
     *
     * <p>왜 화면이 아니라 여기서 벗기나 — 문구의 출처가 여기다. 화면에서 문자열을 자르면
     * 시드가 고쳐진 뒤에도 그 코드가 남아 다음 사람이 왜 있는지 모른다. 서버에서 정규화하면
     * 계약이 약속한 모양(<i>"`다만` 줄"</i>)으로 내려가고, 시드가 고쳐지면 이 함수가
     * 아무것도 하지 않게 된다.
     */
    public Map<String, MetricHelp> helpByMetric() {
        Map<String, MetricHelp> out = new HashMap<>();
        for (MetricRepository.HelpRow row : metricRepository.findAllHelp()) {
            out.put(row.getMetric(),
                    new MetricHelp(row.getWhatIs(), row.getWhatToLook(), stripCaveatPrefix(row.getCaveat())));
        }
        return out;
    }

    /** `다만 ` 으로 시작하면 그만큼 벗긴다. 아니면 그대로. */
    static String stripCaveatPrefix(String caveat) {
        if (caveat == null) {
            return null;
        }
        String trimmed = caveat.stripLeading();
        return trimmed.startsWith("다만 ") ? trimmed.substring("다만 ".length()).stripLeading() : caveat;
    }
}
