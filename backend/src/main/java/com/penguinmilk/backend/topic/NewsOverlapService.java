package com.penguinmilk.backend.topic;

import java.math.BigDecimal;
import java.math.MathContext;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.springframework.lang.Nullable;
import org.springframework.stereotype.Service;

import com.penguinmilk.backend.company.calc.VolumeRatio;
import com.penguinmilk.backend.replay.NewsDayStatusReader;
import com.penguinmilk.backend.replay.dto.NewsDayStatus;

/**
 * 오늘의 겹침 — 뉴스와 거래량이 같이 튄 종목 (T069 · FR-024).
 *
 * <p>이 카드가 <i>"뉴스가 종목으로 이어진다"</i>는 이 서비스의 명제를 <b>진입 즉시</b> 증명한다.
 * 그전에는 종목 상세까지 들어가야 만났다.
 *
 * <p>⚠️ <b>판정을 005가 다시 정의하지 않는다.</b> 거래량 배수와 급증 기준(2배)은
 * 002 {@link VolumeRatio}가 소유한다 — 여기서 상수를 다시 쓰면 같은 날 첫 화면과
 * 종목 상세가 <b>다른 종목을 지목한다</b>(SC-010).
 */
@Service
public class NewsOverlapService {

    /** 계약 {@code maxItems: 3}. 카드 한 장에 두어 줄이라 그 이상은 지구본과 경쟁한다. */
    private static final int MAX_ITEMS = 3;

    /** {@link VolumeRatio#WINDOW}(20)에 당일을 더한 21거래일. 휴장을 감안해 달력일로 넉넉히. */
    private static final int LOOKBACK_DAYS = 45;

    private static final MathContext MC = new MathContext(12, RoundingMode.HALF_UP);

    private final NewsDateResolver dates;
    private final TopicQueryRepository topics;
    private final NewsDayStatusReader dayStatus;

    public NewsOverlapService(NewsDateResolver dates, TopicQueryRepository topics, NewsDayStatusReader dayStatus) {
        this.dates = dates;
        this.topics = topics;
        this.dayStatus = dayStatus;
    }

    /** 계약 {@code CompanyRef}. */
    public record CompanyRef(Long id, String market, String code, String name, String industry, String currency) {
    }

    /** 계약 {@code /api/news/overlaps} items[]. */
    public record Overlap(CompanyRef company, double changePct, double volumeRatio, int topicCount) {
    }

    /** 계약 {@code /api/news/overlaps} 200 응답. {@code dayStatus}는 다섯 나라 합산(009 FR-013). */
    public record OverlapView(LocalDate date, List<Overlap> items, NewsDayStatus dayStatus) {
    }

    /**
     * <b>겹침이 없으면 빈 배열이다</b> — 화면이 카드를 통째로 숨긴다(FR-026).
     * {@code 0건} 카드를 그리지 않는 것이 규칙이라 여기서 자리표시를 만들지 않는다.
     */
    public OverlapView view() {
        return view(null);
    }

    /** @param requested 009 FR-009 열람 날짜. {@code null}이면 종전과 같이 적재된 최신 날짜 */
    public OverlapView view(@Nullable LocalDate requested) {
        Optional<LocalDate> resolved = dates.resolve(requested);
        LocalDate date = resolved.orElseGet(LocalDate::now);
        NewsDayStatus status = dayStatus.forDate(date);
        if (resolved.isEmpty()) {
            return new OverlapView(date, List.of(), status);
        }

        Map<Long, Integer> topicCounts = new LinkedHashMap<>();
        topics.countTopicsByCompany(date).forEach(r -> topicCounts.put(r.getCompanyId(), r.getTopicCount()));
        if (topicCounts.isEmpty()) {
            return new OverlapView(date, List.of(), status);
        }

        // 종목별 거래 이력을 모은다. 쿼리가 (company_id, trade_date) 오름차순이라
        // VolumeRatio.compute가 요구하는 "거래일 오름차순"이 그대로 만족된다.
        Map<Long, List<TopicQueryRepository.OverlapBar>> byCompany = new LinkedHashMap<>();
        for (TopicQueryRepository.OverlapBar bar : topics.findOverlapBars(date, date.minusDays(LOOKBACK_DAYS))) {
            byCompany.computeIfAbsent(bar.getCompanyId(), k -> new ArrayList<>()).add(bar);
        }

        List<Overlap> found = new ArrayList<>();
        byCompany.forEach((companyId, bars) -> {
            TopicQueryRepository.OverlapBar last = bars.get(bars.size() - 1);
            // 당일 행이 없으면 겹침을 판정할 수 없다 — 거래가 없던 날을 급증으로 볼 수는 없다.
            if (!last.getTradeDate().equals(date) || bars.size() < 2) {
                return;
            }

            long[] volumes = bars.stream().mapToLong(TopicQueryRepository.OverlapBar::getVolume).toArray();
            VolumeRatio.Stat stat = VolumeRatio.compute(volumes).get(volumes.length - 1);
            // spike 판정도 VolumeRatio가 소유한다 — 여기서 `ratio >= 2`를 다시 쓰지 않는다.
            if (!stat.spike() || stat.ratio() == null) {
                return;
            }

            Double changePct = changeOf(bars);
            if (changePct == null) {
                return;
            }

            found.add(new Overlap(
                    new CompanyRef(companyId, last.getMarket(), last.getCode(), last.getName(),
                            last.getIndustry(), last.getCurrency()),
                    changePct,
                    stat.ratio(),
                    topicCounts.getOrDefault(companyId, 0)));
        });

        // 거래량 배수가 큰 순 — "얼마나 튀었나"가 이 카드의 관심사다. 동점이면 종목 id로 고정해
        // 새로고침마다 순서가 바뀌지 않게 한다.
        found.sort(Comparator.comparingDouble(Overlap::volumeRatio).reversed()
                .thenComparing(o -> o.company().id()));

        return new OverlapView(date, found.size() > MAX_ITEMS ? found.subList(0, MAX_ITEMS) : found, status);
    }

    /** 마지막 두 거래일 종가로 당일 등락률(%). {@code daily_price}에 컬럼이 없다. */
    private static Double changeOf(List<TopicQueryRepository.OverlapBar> bars) {
        BigDecimal close = bars.get(bars.size() - 1).getCloseLocal();
        BigDecimal before = bars.get(bars.size() - 2).getCloseLocal();
        if (before.signum() == 0) {
            return null;
        }
        return close.subtract(before).divide(before, MC).movePointRight(2).doubleValue();
    }
}
