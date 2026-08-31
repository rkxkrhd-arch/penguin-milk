package com.penguinmilk.backend.company;

import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import com.penguinmilk.backend.company.calc.OverlapCaption;
import com.penguinmilk.backend.company.calc.PriceWindow;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 이 종목 관련 토픽 — 002 FR-014·FR-015·FR-016·FR-017 (ST-15·ST-16·ST-17).
 *
 * <p><b>핀·관련 뉴스·캡션의 단일 원천이다.</b> 계약 description도 그렇게 적혀 있다 —
 * 세 화면 요소가 같은 집합에서 나와야 "차트의 핀을 눌렀는데 아래 목록에 없다" 같은 일이 없다.
 *
 * <p>관련 = <b>직접 영향 토픽 ∪ 이 종목 업종에 매핑된 토픽</b>(FR-017).
 *
 * <p><b>구간은 차트가 정한다.</b> 표시 봉의 첫날~마지막날을 그대로 쓴다 — 토픽을 달력으로 따로
 * 자르면 핀이 차트 밖에 찍히거나 차트 안 토픽이 목록에서 빠진다(FR-015 "기간 탭에 연동된다").
 * 시세가 아예 없으면 달력 구간으로 폴백한다 — 시세 결손이 관련 뉴스까지 지우면
 * 화면이 "뉴스가 없다"고 거짓말하게 된다.
 */
@Service
public class CompanyTopicService {

    private final CompanyRepository companyRepository;
    private final CandleLoader candleLoader;
    private final CompanyTopicRepository topicRepository;

    public CompanyTopicService(CompanyRepository companyRepository,
                               CandleLoader candleLoader,
                               CompanyTopicRepository topicRepository) {
        this.companyRepository = companyRepository;
        this.candleLoader = candleLoader;
        this.topicRepository = topicRepository;
    }

    /** 001 계약 {@code /topics} 응답. {@code caption}은 겹침이 없으면 null(SC-005). */
    public record Topics(String range, List<TopicRow> items, Caption caption) {
    }

    /**
     * 001 계약 {@code TopicRow} — <b>002 관련 뉴스 행 · 006 검색 결과 행 공통</b> 스키마다.
     * 006이 자기 것을 또 만들면 springdoc이 {@code TopicRow_1}을 생성해 계약이 갈린다.
     * 자리 옮기기는 005가 {@code topic} 패키지를 만들 때 팀이 정한다({@link Countries} javadoc).
     */
    public record TopicRow(long id, LocalDate date, Countries.Country country, String industry,
                           String title, String direction, String impact,
                           List<KeywordChip> keywords) {
    }

    /** 001 계약 {@code KeywordChip} — 002 관련 뉴스 · 006 검색 결과 공통. */
    public record KeywordChip(long id, String term) {
    }

    /** 001 계약 {@code Caption} — {@code ★ M/D 제목 · 거래량 N.N× · 주가 ±x.x%}. */
    public record Caption(long topicId, LocalDate date, String title,
                          double volumeRatio, double changePct) {
    }

    /**
     * @throws CustomError 종목이 없으면 {@code NOT_FOUND}, 기간이 계약 밖이면 {@code VALIDATION}
     */
    @Transactional(readOnly = true)
    public Topics topics(long companyId, String rangeCode) {
        if (!companyRepository.existsById(companyId)) {
            throw new CustomError(ErrorCode.NOT_FOUND, "종목을 찾을 수 없습니다",
                    Map.of("companyId", String.valueOf(companyId)));
        }
        PriceWindow.Range range = ChartRangeParam.parse(rangeCode);

        List<PriceWindow.Candle> candles = candleLoader.load(companyId, range);
        List<PriceWindow.Bar> bars = PriceWindow.build(candles, range);

        LocalDate from;
        LocalDate to;
        if (bars.isEmpty()) {
            // 시세가 없어도 관련 뉴스는 있을 수 있다(신규 상장·시세 백필 실패).
            // 목록을 비우면 화면이 "이 기간에 관련된 뉴스가 없습니다"라고 거짓말한다.
            to = LocalDate.now();
            from = to.minusDays(range.calendarDays());
        } else {
            from = bars.get(0).date();
            to = bars.get(bars.size() - 1).date();
        }

        List<CompanyTopicRepository.RelatedTopic> rows = topicRepository.findRelated(
                companyId, from, to, CompanyTopicRepository.MAX_ROWS);

        return new Topics(range.code(), toRows(rows), caption(rows, bars, candles));
    }

    /** 최신순 그대로. 키워드는 토픽 여럿을 한 번에 조회해 붙인다(N+1 방지). */
    private List<TopicRow> toRows(List<CompanyTopicRepository.RelatedTopic> rows) {
        if (rows.isEmpty()) {
            return List.of();
        }
        List<Long> ids = rows.stream().map(CompanyTopicRepository.RelatedTopic::getId).toList();

        Map<Long, List<KeywordChip>> byTopic = new HashMap<>();
        for (CompanyTopicRepository.TopicKeyword k : topicRepository.findKeywords(ids)) {
            byTopic.computeIfAbsent(k.getTopicId(), x -> new ArrayList<>())
                    .add(new KeywordChip(k.getKeywordId(), k.getTerm()));
        }

        return rows.stream()
                .map(r -> new TopicRow(
                        r.getId(),
                        r.getOccurredOn(),
                        Countries.of(r.getCountryCode()),
                        r.getIndustry(),
                        r.getTitle(),
                        r.getDirection(),
                        r.getImpact(),
                        byTopic.getOrDefault(r.getId(), List.of())))
                .toList();
    }

    /**
     * 토픽 발생일 ∩ 거래량 급증일 — 겹치면 1건(FR-016). {@link OverlapCaption}이 고른다.
     *
     * <p><b>같은 날 우선순위는 {@code topic.impact}가 정한다</b>({@code data-model.md §2-8}
     * "2순위 같은 날이면 {@code impact == 'direct'} 우선"). {@code topic_company} 멤버십이 아니다 —
     * 둘은 다른 것이고 화면에 배지로 나오는 쪽은 {@code impact}다(FR-015).
     *
     * <p>{@code changePct}는 <b>그날 종가의 전 거래일 대비</b>다 — 현재가 기준이 아니다.
     * 표시 구간 첫 봉의 직전 종가는 잘려 나간 선행 구간에 있으므로 {@code candles} 전체에서 낸다.
     * 급증일이 없으면 계산 자체를 하지 않는다.
     */
    private Caption caption(List<CompanyTopicRepository.RelatedTopic> rows,
                            List<PriceWindow.Bar> bars,
                            List<PriceWindow.Candle> candles) {
        if (rows.isEmpty()) {
            return null;
        }
        List<PriceWindow.Bar> spikeBars = bars.stream().filter(PriceWindow.Bar::spike).toList();
        if (spikeBars.isEmpty()) {
            return null;
        }

        Set<LocalDate> spikeDates = new HashSet<>();
        spikeBars.forEach(b -> spikeDates.add(b.date()));
        Map<LocalDate, Double> changeByDate = dailyChangePct(candles, spikeDates);

        List<OverlapCaption.SpikeDay> spikes = spikeBars.stream()
                // spike == true면 volumeRatio·직전 종가가 반드시 있다(VolumeRatio 불변식) —
                // 없는 값을 0으로 채우지 않는다(FR-023). 어긋나면 그 날을 후보에서 뺀다.
                .filter(b -> b.volumeRatio() != null && changeByDate.containsKey(b.date()))
                .map(b -> new OverlapCaption.SpikeDay(
                        b.date(), b.volumeRatio(), changeByDate.get(b.date())))
                .toList();

        List<OverlapCaption.TopicDay> topicDays = rows.stream()
                .map(r -> new OverlapCaption.TopicDay(
                        r.getId(), r.getOccurredOn(), r.getTitle(),
                        "direct".equals(r.getImpact())))
                .toList();

        OverlapCaption.Result r = OverlapCaption.of(topicDays, spikes);
        return r == null ? null
                : new Caption(r.topicId(), r.date(), r.title(), r.volumeRatio(), r.changePct());
    }

    /**
     * 필요한 날짜의 전일 종가 대비 등락률(%)만 낸다.
     *
     * @param wanted 급증일 — 이 날짜들만 계산한다. 전 구간을 돌면 캡션이 없는 흔한 경우에
     *     310개 나눗셈이 버려진다
     */
    private static Map<LocalDate, Double> dailyChangePct(List<PriceWindow.Candle> candles,
                                                         Set<LocalDate> wanted) {
        List<PriceWindow.Candle> asc = new ArrayList<>(candles);
        asc.sort(Comparator.comparing(PriceWindow.Candle::date));

        Map<LocalDate, Double> out = new HashMap<>();
        for (int i = 1; i < asc.size(); i++) {
            LocalDate date = asc.get(i).date();
            if (!wanted.contains(date)) {
                continue;
            }
            BigDecimal prev = asc.get(i - 1).close();
            if (prev.signum() == 0) {
                continue;
            }
            out.put(date, asc.get(i).close().subtract(prev)
                    .multiply(BigDecimal.valueOf(100))
                    .divide(prev, 4, RoundingMode.HALF_UP)
                    .doubleValue());
        }
        return out;
    }
}
