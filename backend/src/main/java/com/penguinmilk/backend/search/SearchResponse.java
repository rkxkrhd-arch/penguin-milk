package com.penguinmilk.backend.search;

import com.penguinmilk.backend.company.CompanyDetailService;
import com.penguinmilk.backend.company.CompanyService;
import com.penguinmilk.backend.company.CompanyTopicService;
import com.penguinmilk.backend.company.Countries;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * 001 계약 {@code SearchResult} — 한 번의 호출로 결과·매칭 칩·공출현 칩·추이·제안·종목 바로가기.
 *
 * <p><b>계약을 다시 정의하지 않았다.</b> 필드 이름·필수 여부는 {@code openapi.yaml}에서 그대로
 * 베꼈고, 이미 있는 타입은 재사용한다 — {@link CompanyTopicService.KeywordChip}(002가 "006 검색 결과
 * 공통"이라고 못박아 둔 것), {@link Countries.Country}, {@link CompanyService.CompanyRef}.
 * 자기 것을 또 만들면 springdoc이 {@code KeywordChip_1}을 생성해 계약 스키마가 갈린다.
 *
 * @param total 필터 적용 후 합집합 건수. 공출현 제안은 포함하지 않는다
 * @param matchedKeywords 결과 상단 칩(FR-004). 최대 10
 * @param relatedKeywords `함께 언급된` 제안(FR-015). 3개 미만이면 <b>빈 배열</b> → 화면이 줄을 숨긴다
 * @param company 검색어가 종목 별칭일 때만(FR-016). 아니면 null
 * @param daily 집계가 있는 날만 담는다. 없는 날을 0으로 채우지 않는다
 * @param dailyWindow {@code daily}가 담고 있는 창. 화면이 시간축의 양 끝을 이 값으로 잡는다
 * @param suggestions 0건일 때만(FR-009). 필터 때문에 0건이면 빈 배열
 */
public record SearchResponse(String q, long total,
        List<CompanyTopicService.KeywordChip> matchedKeywords,
        List<CompanyTopicService.KeywordChip> relatedKeywords,
        CompanyShortcut company,
        List<Item> items,
        List<DailyPoint> daily,
        DailyWindow dailyWindow,
        List<CompanyTopicService.KeywordChip> suggestions,
        int page, boolean hasMore) {

    /**
     * 계약 {@code dailyWindow} — {@code daily[]}가 담고 있는 창(FR-007).
     *
     * <p><b>왜 응답에 실어야 하는가.</b> {@code daily[]}는 집계가 있는 날만 담는다. 화면이 시간축의
     * 양 끝을 그 배열의 첫·마지막 날짜로 잡으면 <b>창 앞뒤의 빈 구간이 사라진다</b> — 90일 중
     * 하루만 집계된 키워드가 막대 하나로 전체 너비를 채우고, 그것이 3개월 전인지 어제인지
     * 그래프만 보고는 알 수 없다({@code S15P21E103-128} ③).
     *
     * <p><b>클라이언트가 계산하면 안 된다.</b> {@code to}는 서버가 KST로 고정한 기준일이다
     * ({@link SearchFilters#today()}). 브라우저 시각으로 대신하면 결과 목록과 그래프의 기준일이
     * 갈려, KST 00~09시에 그래프만 어제까지 보인다. 존을 고정하는 곳은 컨트롤러 하나다.
     *
     * @param from 창의 첫날. {@code to} 기준 {@code days - 1}일 전이다 —
     *     조회 조건이 {@code obs_date > today - days}이므로 그날은 창에 들어오지 않는다
     * @param to 기준일
     */
    public record DailyWindow(LocalDate from, LocalDate to) {

        /** @param days 창 길이. 006 계약 §10의 90 */
        public static DailyWindow of(LocalDate today, int days) {
            return new DailyWindow(today.minusDays(days - 1L), today);
        }
    }

    /**
     * 계약 {@code items[]} = {@code allOf [TopicRow, { articleHighlight }]}.
     *
     * <p>{@link CompanyTopicService.TopicRow}를 감싸지 않고 필드를 펼친 이유: 감싸면 JSON이
     * 한 겹 중첩돼 계약과 달라진다. 대신 {@code KeywordChip}·{@code Country}는 그대로 재사용해
     * 스키마가 갈리지 않게 했다.
     *
     * @param articleHighlight 검색어를 포함한 근거 기사 제목 1줄(FR-011, SHOULD). 1차는 항상 null
     */
    public record Item(long id, LocalDate date, Countries.Country country, String industry,
            String title, String direction, String impact,
            List<CompanyTopicService.KeywordChip> keywords,
            String articleHighlight) {

        public static Item of(CompanyTopicService.TopicRow row, String articleHighlight) {
            return new Item(row.id(), row.date(), row.country(), row.industry(), row.title(),
                    row.direction(), row.impact(), row.keywords(), articleHighlight);
        }
    }

    /**
     * 계약 {@code company} — 종목 바로가기 1행(FR-016).
     *
     * <p>{@code priceKrw}는 <b>{@code company} 패키지가 만든 값을 그대로 싣는다.</b> 검색이 직접
     * 환산하지 않는다(006 R-08·헌법 III) — {@code -9}의 ArchUnit
     * {@code krwConversionHappensOnlyInKnownPlaces}가 {@code search}를 허용 목록에 넣지 않았으므로
     * 직접 만지면 빌드가 깨진다. 환율 성공값이 한 번도 없으면 null(001 FR-019).
     */
    public record CompanyShortcut(CompanyService.CompanyRef company, BigDecimal price,
            Long priceKrw, BigDecimal changePct) {

        /**
         * 종목 상세(002 {@link CompanyDetailService#detail})가 만든 값에서 넷만 꺼낸다.
         *
         * <p>{@code CompanyDetail}을 그대로 싣지 않는 이유: 계약 {@code CompanyShortcut}에는
         * 52주 범위·환율 메타가 없고, 검색 결과 옆의 한 줄이 그것까지 나를 이유도 없다.
         * <b>값을 만드는 곳은 하나여야 하지만 나르는 형태는 화면마다 다르다.</b>
         */
        public static CompanyShortcut of(CompanyDetailService.CompanyDetail detail) {
            return new CompanyShortcut(detail.company(), detail.quote().price(), detail.priceKrw(),
                    detail.quote().changePct());
        }
    }

    /**
     * 계약 {@code daily[]} — 매칭 키워드 일별 문서 수 합, 최근 90일(FR-007).
     *
     * @param spike 조회한 90일 창 평균의 2배 이상. {@code keyword_daily.spike_ratio}(007 계산값)를
     *     쓰지 않는 이유는 {@code data-model.md} 참고 — 007의 창과 006의 창이 다를 수 있다
     */
    public record DailyPoint(LocalDate date, long count, boolean spike) {
    }

    /** 검색을 실행하지 않은 경우는 없다 — 2자 미만은 컨트롤러가 400으로 막는다(FR-001). */
    /**
     * @param window 창은 검색어와 무관하게 정해지므로 빈 응답에도 싣는다. 계약이 필수로 두었고,
     *     화면이 그래프를 그리지 않는 경우에도 필드가 빠지면 클라이언트 파싱이 갈린다
     */
    public static SearchResponse empty(String q, int page, DailyWindow window) {
        return new SearchResponse(q, 0, List.of(), List.of(), null, List.of(), List.of(), window,
                List.of(), page, false);
    }
}
