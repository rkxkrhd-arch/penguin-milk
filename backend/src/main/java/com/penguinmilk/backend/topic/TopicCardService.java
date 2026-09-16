package com.penguinmilk.backend.topic;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.springframework.lang.Nullable;
import org.springframework.stereotype.Service;

import com.penguinmilk.backend.company.Countries;
import com.penguinmilk.backend.replay.NewsDayStatusReader;
import com.penguinmilk.backend.replay.dto.NewsDayStatus;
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

    /** 계약 `limit`의 하한·상한. 화면이 이상한 값을 보내도 SQL에 그대로 흘리지 않는다. */
    private static final int MIN_HEADLINES = 1;
    private static final int MAX_HEADLINES = 10;

    /** 스파크라인 5거래일 + 전일 종가. 휴장·연휴를 넉넉히 넘기려고 달력일로 더 잡는다. */
    private static final int PRICE_LOOKBACK_DAYS = 21;

    private static final int SPARKLINE_SPAN = 5;

    /** 폴백 제목에 잇는 키워드 수 — FR-015 예시가 3개다(`반도체 · 수출규제 · 상무부`). */
    private static final int FALLBACK_KEYWORDS = 3;

    private final NewsDateResolver dates;
    private final TopicQueryRepository topics;
    private final NewsDayStatusReader dayStatus;

    public TopicCardService(NewsDateResolver dates, TopicQueryRepository topics, NewsDayStatusReader dayStatus) {
        this.dates = dates;
        this.topics = topics;
        this.dayStatus = dayStatus;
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

    /**
     * 계약 {@code /api/news/topics} 200 응답. {@code dayStatus}는 <b>그 나라</b>의 그 날 상태다(009 FR-013) —
     * 계약이 "국가별 경로는 그 나라의 행"으로 정했다.
     */
    public record CountryTopicsView(LocalDate date, Countries.Country country, List<TopicCard> items,
            NewsDayStatus dayStatus) {
    }

    /**
     * 계약 {@code Headline} — {@code TopicCard} + 발생 국가 + 기사 수.
     *
     * <p><b>{@code TopicCard}를 품지 않고 필드를 펼친 것은 계약이 {@code allOf}이기 때문이다.</b>
     * 중첩 레코드로 두면 JSON이 {@code {"card": {…}, "country": …}}가 되어 계약과 갈린다.
     * {@code @JsonUnwrapped}는 레코드에서 쓰지 않는다 — 직렬화만 되고 springdoc이 만드는 스키마는
     * 여전히 중첩이라 {@code NewsContractTest}가 무엇을 보는지 알 수 없게 된다.
     *
     * <p>⚠️ <b>{@code TopicCard}에 필드가 늘면 여기도 늘어야 한다.</b> 값을 채우는 것은
     * {@link #card} 하나뿐이라 조립 규칙은 갈리지 않지만, <b>목록 자체</b>는 두 곳에 있다.
     */
    public record Headline(
            Long id,
            String industry,
            String direction,
            String impact,
            String title,
            boolean fallback,
            String summaryFirstLine,
            Double changePct,
            List<Double> sparkline,
            List<KeywordChip> keywords,
            Countries.Country country,
            int articleCount) {

        static Headline of(TopicCard card, Countries.Country country, int articleCount) {
            return new Headline(card.id(), card.industry(), card.direction(), card.impact(),
                    card.title(), card.fallback(), card.summaryFirstLine(), card.changePct(),
                    card.sparkline(), card.keywords(), country, articleCount);
        }
    }

    /** 계약 {@code /api/news/headlines} 200 응답. {@code dayStatus}는 다섯 나라 합산(009 FR-013). */
    public record HeadlinesView(LocalDate date, List<Headline> items, NewsDayStatus dayStatus) {
    }

    public CountryTopicsView view(String countryCode) {
        return view(countryCode, null);
    }

    /** @param requested 009 FR-009 열람 날짜. {@code null}이면 종전과 같이 적재된 최신 날짜 */
    public CountryTopicsView view(String countryCode, @Nullable LocalDate requested) {
        Optional<LocalDate> resolved = dates.resolve(requested);
        LocalDate date = resolved.orElseGet(LocalDate::now);
        Countries.Country country = Countries.of(countryCode);
        NewsDayStatus status = dayStatus.forCountry(country.code(), date);

        if (resolved.isEmpty()) {
            return new CountryTopicsView(date, country, List.of(), status);
        }

        List<TopicQueryRepository.TopicCardRow> rows = topics.findCards(date, countryCode, MAX_CARDS);
        if (rows.isEmpty()) {
            // 토픽 0건은 정상 상태다 — 빈 배열을 주고 화면이 "오늘 확인된 뉴스가 없습니다"를 그린다.
            // 미준비(백필 전)와 0건은 dayStatus가 가른다(009 FR-013).
            return new CountryTopicsView(date, country, List.of(), status);
        }

        Map<Long, List<KeywordChip>> keywords = keywordsByTopic(rows);
        Set<String> markets = marketsFor(countryCode);

        List<TopicCard> cards = new ArrayList<>(rows.size());
        for (TopicQueryRepository.TopicCardRow row : rows) {
            cards.add(card(row, keywords.getOrDefault(row.getId(), List.of()), markets, date));
        }
        return new CountryTopicsView(date, country, cards, status);
    }

    /**
     * 오늘의 헤드라인 — 기사가 가장 많이 붙은 토픽 (`/api/news/headlines` · FR-037).
     *
     * <p><b>{@link #view}와 카드 조립을 공유한다</b>({@link #card}). 두 경로가 같은 모양의 행을
     * 내보내야 화면이 같은 컴포넌트로 그리고, 폴백 제목·요약 첫 줄·업종 등락률 규칙이 두 벌이
     * 되지 않는다. 다른 것은 <b>어떤 행을 고르느냐</b>뿐이고 그 판단은 SQL에 있다.
     *
     * <p><b>업종 등락률은 행마다 그 나라 기준으로 낸다</b>({@link #marketsFor}) — 국가를 넘나드는
     * 목록이라 한 번 계산해 돌려쓸 수 없다. 상위 몇 건짜리 목록이므로 조회가 몇 번 더 도는 것을
     * 감수한다.
     */
    public HeadlinesView headlines(int limit) {
        return headlines(limit, null);
    }

    /** @param requested 009 FR-009 열람 날짜. {@code null}이면 종전과 같이 적재된 최신 날짜 */
    public HeadlinesView headlines(int limit, @Nullable LocalDate requested) {
        Optional<LocalDate> resolved = dates.resolve(requested);
        LocalDate date = resolved.orElseGet(LocalDate::now);
        NewsDayStatus status = dayStatus.forDate(date);
        if (resolved.isEmpty()) {
            return new HeadlinesView(date, List.of(), status);
        }

        List<TopicQueryRepository.HeadlineRow> rows =
                topics.findHeadlines(date, Math.max(MIN_HEADLINES, Math.min(MAX_HEADLINES, limit)));
        if (rows.isEmpty()) {
            // 0건은 정상 상태다 — 화면이 카드를 통째로 숨긴다(005 FR-026).
            return new HeadlinesView(date, List.of(), status);
        }

        Map<Long, List<KeywordChip>> keywords = keywordsByTopic(rows);

        List<Headline> items = new ArrayList<>(rows.size());
        for (TopicQueryRepository.HeadlineRow row : rows) {
            Countries.Country country = Countries.of(row.getCountryCode());
            TopicCard card = card(row, keywords.getOrDefault(row.getId(), List.of()),
                    marketsFor(row.getCountryCode()), date);
            items.add(Headline.of(card, country, row.getArticleCount()));
        }
        return new HeadlinesView(date, items, status);
    }

    /** 카드 한 장. <b>두 경로의 단일 조립 지점이다</b> — 여기 밖에서 {@code TopicCard}를 만들지 않는다. */
    private TopicCard card(TopicQueryRepository.TopicCardRow row, List<KeywordChip> chips,
            Set<String> markets, LocalDate date) {
        IndustryChange.Result change = changeFor(row.getIndustry(), markets, date);
        boolean fallback = row.getTitle() == null;

        return new TopicCard(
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
                chips);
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
    private Map<Long, List<KeywordChip>> keywordsByTopic(
            List<? extends TopicQueryRepository.TopicCardRow> rows) {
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
