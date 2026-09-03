package com.penguinmilk.backend.topic;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;

import com.penguinmilk.backend.company.Countries;
import com.penguinmilk.backend.topic.calc.ImpactedCompanies;
import com.penguinmilk.backend.topic.calc.IndustryChange;

/**
 * 토픽 레포트 조립 (T053 · FR-012~016).
 *
 * <p><b>서술을 만들지 않는다.</b> 발행국별 그룹핑과 톤 산술평균은 <b>데이터</b>이고,
 * 그것을 문장으로 바꾸는 것은 <b>서술</b>이다 — 후자는 하지 않는다(FR-014 · US3 Acceptance 3).
 * 제목·요약도 {@code topic.title}·{@code topic.summary}를 <b>읽기만</b> 한다(SC-005 · 헌법 IV).
 * {@code ConstitutionArchTest}가 이 패키지의 HTTP 클라이언트 의존을 빌드에서 막는다.
 */
@Service
public class TopicReportService {

    private static final int PRICE_LOOKBACK_DAYS = 21;
    private static final int SPARKLINE_SPAN = 5;
    private static final int FALLBACK_KEYWORDS = 3;

    private final TopicQueryRepository topics;

    public TopicReportService(TopicQueryRepository topics) {
        this.topics = topics;
    }

    /** 계약 {@code Article} — <b>본문 필드가 없다</b>(FR-013 · SC-004). 스키마에 컬럼조차 없다. */
    public record Article(String title, String source, Instant publishedAt, Double tone, String url) {
    }

    /** 계약 {@code TopicReport.articleGroups[]}. */
    public record ArticleGroup(String country, Double toneAvg, List<Article> articles) {
    }

    /** 계약 {@code CompanyRef}. */
    public record CompanyRef(Long id, String market, String code, String name, String industry, String currency) {
    }

    /** 계약 {@code TopicReport.companies[]}. */
    public record ImpactedCompany(CompanyRef company, Double changePct, boolean representative) {
    }

    /** 계약 {@code TopicReport}. */
    public record ReportView(
            Long id,
            LocalDate date,
            Countries.Country country,
            String industry,
            String direction,
            String impact,
            String title,
            boolean fallback,
            String summary,
            List<TopicCardService.KeywordChip> keywords,
            List<ArticleGroup> articleGroups,
            List<ImpactedCompany> companies) {
    }

    /** @return 없는 토픽이거나 <b>업종 라벨이 없으면</b> 비어 있다 — 컨트롤러가 404로 바꾼다 */
    public Optional<ReportView> find(long topicId) {
        Optional<TopicQueryRepository.TopicHead> found = topics.findReportHead(topicId);
        if (found.isEmpty()) {
            return Optional.empty();
        }
        TopicQueryRepository.TopicHead head = found.get();

        List<TopicCardService.KeywordChip> keywords = topics.findKeywords(List.of(topicId)).stream()
                .map(k -> new TopicCardService.KeywordChip(k.getKeywordId(), k.getTerm()))
                .toList();

        boolean fallback = head.getTitle() == null;

        return Optional.of(new ReportView(
                head.getId(),
                head.getOccurredOn(),
                Countries.of(head.getCountryCode()),
                head.getIndustry(),
                head.getDirection(),
                head.getImpact(),
                fallback ? fallbackTitle(keywords) : head.getTitle(),
                fallback,
                // 폴백이면 요약도 없다. 화면은 요약 영역을 통째로 생략한다 —
                // 자리표시 문구를 두면 오류처럼 보인다(FR-015 · T059).
                fallback ? null : head.getSummary(),
                keywords,
                groupArticles(topicId),
                impacted(topicId, head)));
    }

    /**
     * 발행국별 그룹 + 톤 산술평균 (FR-014).
     *
     * <p>{@code source_country}가 {@code NULL}인 기사는 <b>{@code country: null} 그룹</b>으로 간다 —
     * 다른 그룹에 끼워 넣으면 없는 사실을 만든다.
     *
     * <p>그룹의 톤이 전부 {@code NULL}이면 {@code toneAvg}도 {@code null}이다.
     * <b>0으로 채우지 않는다</b> — 톤 0은 "중립"이라는 값이고 {@code null}은 "모른다"라서 다르다.
     */
    private List<ArticleGroup> groupArticles(long topicId) {
        Map<String, List<TopicQueryRepository.ArticleRow>> byCountry = new LinkedHashMap<>();
        for (TopicQueryRepository.ArticleRow row : topics.findArticles(topicId)) {
            byCountry.computeIfAbsent(row.getSourceCountry(), k -> new ArrayList<>()).add(row);
        }

        List<ArticleGroup> groups = new ArrayList<>(byCountry.size());
        byCountry.forEach((country, rows) -> {
            List<Double> tones = rows.stream()
                    .map(TopicQueryRepository.ArticleRow::getTone)
                    .filter(t -> t != null)
                    .map(BigDecimal::doubleValue)
                    .toList();
            Double toneAvg = tones.isEmpty()
                    ? null
                    : tones.stream().mapToDouble(Double::doubleValue).average().orElseThrow();

            List<Article> articles = rows.stream()
                    .map(r -> new Article(
                            r.getTitle(),
                            r.getSource(),
                            r.getPublishedAt(),
                            r.getTone() == null ? null : r.getTone().doubleValue(),
                            r.getUrl()))
                    .toList();
            groups.add(new ArticleGroup(country, toneAvg, articles));
        });
        return groups;
    }

    private List<ImpactedCompany> impacted(long topicId, TopicQueryRepository.TopicHead head) {
        List<TopicQueryRepository.CompanyCandidate> rows =
                topics.findCompanyCandidates(topicId, head.getIndustry());
        if (rows.isEmpty()) {
            return List.of();
        }

        Map<Long, TopicQueryRepository.CompanyCandidate> byId = new LinkedHashMap<>();
        rows.forEach(r -> byId.put(r.getId(), r));

        Map<Long, Double> changes = changeByCompany(rows, head.getOccurredOn());

        List<ImpactedCompanies.Candidate> candidates = rows.stream()
                .map(r -> new ImpactedCompanies.Candidate(
                        r.getId(), r.getMarket(), r.getName(), changes.get(r.getId()), r.getDirect()))
                .toList();

        return ImpactedCompanies.of(candidates).stream()
                .map(i -> {
                    TopicQueryRepository.CompanyCandidate c = byId.get(i.id());
                    return new ImpactedCompany(
                            new CompanyRef(c.getId(), c.getMarket(), c.getCode(), c.getName(),
                                    c.getIndustry(), c.getCurrency()),
                            i.changePct(),
                            i.representative());
                })
                .toList();
    }

    /**
     * 종목별 당일 등락률. {@link IndustryChange}를 <b>종목 하나에</b> 적용한 것이다
     * (data-model.md §3) — 업종 평균과 같은 산식을 써야 카드와 레포트가 어긋나지 않는다.
     */
    private Map<Long, Double> changeByCompany(
            List<TopicQueryRepository.CompanyCandidate> rows, LocalDate date) {
        Set<String> markets = rows.stream()
                .map(TopicQueryRepository.CompanyCandidate::getMarket)
                .collect(Collectors.toSet());
        String industry = rows.get(0).getIndustry();

        Map<String, Long> idByTicker = new LinkedHashMap<>();
        rows.forEach(r -> idByTicker.put(r.getMarket() + ":" + r.getCode(), r.getId()));

        Map<Long, List<IndustryChange.Close>> byCompany = new LinkedHashMap<>();
        for (TopicQueryRepository.IndustryClose c : topics.findIndustryCloses(
                industry, markets, date.minusDays(PRICE_LOOKBACK_DAYS), date)) {
            Long id = idByTicker.get(c.getTicker());
            if (id == null) {
                continue;
            }
            byCompany.computeIfAbsent(id, k -> new ArrayList<>())
                    .add(new IndustryChange.Close(c.getTicker(), c.getTradeDate(), c.getCloseLocal()));
        }

        Map<Long, Double> out = new LinkedHashMap<>();
        byCompany.forEach((id, closes) ->
                out.put(id, IndustryChange.of(closes, date, SPARKLINE_SPAN).changePct()));
        return out;
    }

    private static String fallbackTitle(List<TopicCardService.KeywordChip> chips) {
        if (chips.isEmpty()) {
            return "오늘의 토픽";
        }
        return String.join(" · ",
                chips.stream().limit(FALLBACK_KEYWORDS).map(TopicCardService.KeywordChip::term).toList());
    }
}
