package com.penguinmilk.backend.topic;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.springframework.stereotype.Service;

import com.penguinmilk.backend.company.Countries;
import com.penguinmilk.backend.topic.calc.IndustryChange;

/**
 * 브리핑 패널 카드 조립 (T040 · FR-008·009·010·015).
 *
 * <p><b>생성하지 않는다.</b> 제목·요약은 배치(report-generate)가 미리 만든 것을 읽고,
 * 없으면 대표 키워드를 잇는 것뿐이다 — 서빙 경로에 LLM 호출이 없다(헌법 IV · SC-005).
 * {@code ConstitutionArchTest}가 이 패키지의 HTTP 클라이언트 의존을 빌드에서 막는다.
 */
@Service
public class TopicCardService {

    /** 업종이 6개라 카드도 최대 6장이다(FR-008). 계약의 {@code maxItems: 6}과 같은 수. */
    private static final int MAX_CARDS = 6;

    /** 스파크라인 5거래일 + 전일 종가. 휴장·연휴를 넉넉히 넘기려고 달력일로 더 잡는다. */
    private static final int PRICE_LOOKBACK_DAYS = 21;

    private static final int SPARKLINE_SPAN = 5;

    /** 폴백 제목에 잇는 키워드 수 — FR-015 예시가 3개다(`반도체 · 수출규제 · 상무부`). */
    private static final int FALLBACK_KEYWORDS = 3;

    private final NewsDateResolver dates;
    private final TopicQueryRepository topics;

    public TopicCardService(NewsDateResolver dates, TopicQueryRepository topics) {
        this.dates = dates;
        this.topics = topics;
    }

    /** 계약 {@code KeywordChip}. */
    public record KeywordChip(Long id, String term) {
    }

    /** 계약 {@code TopicCard}. */
    public record TopicCard(
            Long id,
            String industry,
            String direction,
            String impact,
            String title,
            boolean fallback,
            String summaryFirstLine,
            Double changePct,
            List<Double> sparkline,
            List<KeywordChip> keywords) {
    }

    /** 계약 {@code /api/news/topics} 200 응답. */
    public record CountryTopicsView(LocalDate date, Countries.Country country, List<TopicCard> items) {
    }

    public CountryTopicsView view(String countryCode) {
        Optional<LocalDate> resolved = dates.resolve();
        LocalDate date = resolved.orElseGet(LocalDate::now);
        Countries.Country country = Countries.of(countryCode);

        if (resolved.isEmpty()) {
            return new CountryTopicsView(date, country, List.of());
        }

        List<TopicQueryRepository.TopicCardRow> rows = topics.findCards(date, countryCode, MAX_CARDS);
        if (rows.isEmpty()) {
            // 토픽 0건은 정상 상태다 — 빈 배열을 주고 화면이 "오늘 확인된 뉴스가 없습니다"를 그린다.
            return new CountryTopicsView(date, country, List.of());
        }

        Map<Long, List<KeywordChip>> keywords = keywordsByTopic(rows);
        Set<String> markets = marketsFor(countryCode);

        List<TopicCard> cards = new ArrayList<>(rows.size());
        for (TopicQueryRepository.TopicCardRow row : rows) {
            List<KeywordChip> chips = keywords.getOrDefault(row.getId(), List.of());
            IndustryChange.Result change = changeFor(row.getIndustry(), markets, date);
            boolean fallback = row.getTitle() == null;

            cards.add(new TopicCard(
                    row.getId(),
                    row.getIndustry(),
                    row.getDirection(),
                    row.getImpact(),
                    fallback ? fallbackTitle(chips) : row.getTitle(),
                    fallback,
                    // 폴백이면 요약도 없다 — 제목과 요약은 같은 배치 산출물이라 함께 온다.
                    fallback ? null : firstLine(row.getSummary()),
                    change.changePct(),
                    change.sparkline(),
                    chips));
        }
        return new CountryTopicsView(date, country, cards);
    }

    /**
     * 업종 평균을 낼 종목의 시장 범위 (data-model.md §2).
     *
     * <p><b>열람 전용국은 US+KR 합산이다</b> — 그 나라 종목을 우리가 갖고 있지 않기 때문이다.
     * 등락률은 비율이라 통화가 약분돼 환산 없이 섞인다(헌법 III).
     */
    private static Set<String> marketsFor(String countryCode) {
        return switch (countryCode) {
            case "us" -> Set.of("US");
            case "kr" -> Set.of("KR");
            default -> Set.of("US", "KR");
        };
    }

    private IndustryChange.Result changeFor(String industry, Set<String> markets, LocalDate date) {
        List<IndustryChange.Close> closes = topics
                .findIndustryCloses(industry, markets, date.minusDays(PRICE_LOOKBACK_DAYS), date)
                .stream()
                .map(r -> new IndustryChange.Close(r.getTicker(), r.getTradeDate(), r.getCloseLocal()))
                .toList();
        return IndustryChange.of(closes, date, SPARKLINE_SPAN);
    }

    /** 키워드를 토픽별로 묶는다. 쿼리가 이미 가중치 내림차순으로 정렬해 준다. */
    private Map<Long, List<KeywordChip>> keywordsByTopic(List<TopicQueryRepository.TopicCardRow> rows) {
        List<Long> ids = rows.stream().map(TopicQueryRepository.TopicCardRow::getId).toList();
        Map<Long, List<KeywordChip>> byTopic = new LinkedHashMap<>();
        for (TopicQueryRepository.TopicKeyword k : topics.findKeywords(ids)) {
            byTopic.computeIfAbsent(k.getTopicId(), x -> new ArrayList<>())
                    .add(new KeywordChip(k.getKeywordId(), k.getTerm()));
        }
        return byTopic;
    }

    /**
     * 폴백 제목 — 대표 키워드 상위 3개를 {@code ` · `}로 잇는다 (FR-015).
     * 키워드조차 없으면 {@code null}을 주지 않는다. 계약이 {@code title}을 필수로 요구하므로
     * 화면이 빈 칸을 그리지 않도록 업종 이름이라도 남긴다.
     */
    private static String fallbackTitle(List<KeywordChip> chips) {
        if (chips.isEmpty()) return "오늘의 토픽";
        return String.join(" · ", chips.stream().limit(FALLBACK_KEYWORDS).map(KeywordChip::term).toList());
    }

    /**
     * 요약의 첫 문장. 마침표가 없으면 통째로 준다 — 잘라내려다 문장을 반 토막 내지 않는다.
     */
    private static String firstLine(String summary) {
        if (summary == null || summary.isBlank()) return null;
        String trimmed = summary.strip();
        int end = trimmed.indexOf('.');
        return end < 0 ? trimmed : trimmed.substring(0, end + 1);
    }
}
