package com.penguinmilk.backend.topic;

import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.springframework.stereotype.Service;

import com.penguinmilk.backend.company.Countries;
import com.penguinmilk.backend.company.Countries.Country;

/**
 * 지구본 5개국 + 오늘 토픽 건수 (T023 · FR-003·004·005).
 *
 * <p><b>자기 {@code Country} record를 새로 만들지 않는다.</b> 002가 만든
 * {@link Countries}를 그대로 쓴다 — 같은 모양의 record를 두 패키지에 두면 springdoc이
 * {@code Country_1}을 생성해 계약 스키마가 갈린다(research.md R-09).
 */
@Service
public class NewsGlobeService {

    /**
     * 지구본이 그리는 국가 5개. {@code plan.md §14}의 열람 국가이고
     * {@code schema.sql}의 {@code country_code} CHECK와 같은 집합이다.
     *
     * <p><b>순서가 표시 순서다</b> — 폴백 목록(T031)이 응답마다 뒤바뀌지 않도록 고정한다.
     * 기준 통화가 KRW라 국내가 먼저다.
     */
    private static final List<String> COUNTRY_ORDER = List.of("kr", "us", "cn", "jp", "de");

    private final NewsDateResolver dates;
    private final TopicQueryRepository topics;

    public NewsGlobeService(NewsDateResolver dates, TopicQueryRepository topics) {
        this.dates = dates;
        this.topics = topics;
    }

    /**
     * 계약 {@code CountryCount} — {@code Country} + {@code topicCount}.
     *
     * <p>{@code topicCount}가 {@code null}이면 <b>"모른다"</b>이고 툴팁은 {@code —}를 그린다.
     * {@code 0}은 <b>"오늘 뉴스가 없다"</b>로 다른 뜻이다 — 모르는 값에 숫자를 쓰지 않는다.
     */
    public record CountryCount(String code, String name, boolean viewOnly, Integer topicCount) {
        static CountryCount of(Country country, Integer topicCount) {
            return new CountryCount(country.code(), country.name(), country.viewOnly(), topicCount);
        }
    }

    /** 계약 {@code /api/news/globe} 200 응답. */
    public record GlobeView(LocalDate date, List<CountryCount> countries) {
    }

    /**
     * <b>항상 5행을 돌려준다</b> — 계약이 {@code minItems/maxItems: 5}다.
     * 토픽이 0건인 국가는 SQL에 행이 없으므로 여기서 0으로 채운다.
     *
     * <p>토픽이 하나도 없으면 날짜가 없다. 그때는 <b>오늘 날짜에 전부 0건</b>으로 그린다 —
     * 지구본은 돌아야 하고, "오늘 뉴스가 없습니다"는 화면이 0건을 보고 판단한다.
     */
    public GlobeView view() {
        Optional<LocalDate> resolved = dates.resolve();
        LocalDate date = resolved.orElseGet(LocalDate::now);

        Map<String, Integer> counts = new HashMap<>();
        if (resolved.isPresent()) {
            for (TopicQueryRepository.CountryTopicCount row : topics.countByCountry(date)) {
                counts.put(row.getCountryCode(), row.getTopicCount());
            }
        }

        List<CountryCount> countries = COUNTRY_ORDER.stream()
                .map(code -> CountryCount.of(Countries.of(code), counts.getOrDefault(code, 0)))
                .toList();

        return new GlobeView(date, countries);
    }
}
