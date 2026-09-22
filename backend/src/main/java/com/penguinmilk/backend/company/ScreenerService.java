package com.penguinmilk.backend.company;

import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import com.penguinmilk.backend.company.calc.IndustryChangeAverage;
import com.penguinmilk.backend.company.calc.IndustryMetricAverage;
import com.penguinmilk.backend.company.calc.VolumeRatio;
import com.penguinmilk.backend.fx.FxGate;
import com.penguinmilk.backend.fx.FxStaleRule;
import com.penguinmilk.backend.fx.FxUnavailableException;
import com.penguinmilk.backend.quote.QuoteService;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 스크리너 — 업종 × 시장 × 정렬 (T042 · 002 FR-001~007 · 계약 {@code Screener}/{@code CompanyCard}).
 *
 * <p>001 {@code CompanyService.screen()}의 최소 구현(T036, 등락률 정렬만)을 이 서비스가 대체한다.
 * 그 파일 docblock이 <i>"002가 FR-001~007로 확장"</i>으로 넘겨 놓았고 T043이 컨트롤러 위임까지
 * 지정했다. {@code CompanyService}에는 공유 record {@link CompanyService.CompanyRef}만 남는다 —
 * {@code CompanyDetailService}가 그걸 쓰고 있어 옮기면 002 파일 둘이 함께 흔들린다.
 *
 * <h2>카드에 재무 지표를 넣지 않는다 (FR-004)</h2>
 *
 * 3급 정보는 상세 화면에만 둔다(헌법 II). 예외는 <b>정렬 뱃지</b> 하나다(FR-005) — `이익 대비 싼 순`
 * 이면 PER, `잘 크고 있는 순`이면 매출 YoY <b>값 하나</b>가 붙고 <b>업종 평균을 병기</b>한다
 * (절대값 단독 금지). 다른 두 정렬에서는 {@code badge = null}이고 <b>조회 자체를 건너뛴다</b>.
 *
 * <p>그래서 {@link CompanyCard}에 {@code per} 필드가 없다. 있으면 언젠가 화면에 그려진다.
 *
 * <h2>파생 값을 다시 정의하지 않는다</h2>
 *
 * <ul>
 *   <li>거래량 배수 — {@link VolumeRatio}(T007). 차트 급증 강조(FR-011)·겹침 판정(SC-005)과
 *       같은 함수여야 한다. SQL로 다시 쓰면 경계값과 거래일 부족 구간에서 갈린다</li>
 *   <li>업종 지표 평균 — DB 뷰 {@code industry_metric_avg}. 결손 제외·PER 흑자만 필터를 뷰가 한다</li>
 *   <li>업종 평균 등락률 — {@link IndustryChangeAverage}(T041). 단순평균, (업종, 시장) 기준</li>
 * </ul>
 *
 * <h2>한 종목이 죽어도 목록은 산다 (FR-028·029)</h2>
 *
 * 환율과 시세 <b>둘 다</b> degrade한다. 예전에는 환율만 그랬고 시세 예외는 그대로 올라가
 * <b>48종목 중 하나의 Redis 키가 없으면 화면이 통째로 오류 카드</b>가 됐다(코드리뷰 2026-09-02).
 *
 * <h2>읽기를 한 트랜잭션으로 묶는다</h2>
 *
 * {@code @Transactional(readOnly = true)} — 리포지터리 호출 넷이 <b>같은 MVCC 스냅샷</b>을 본다.
 * 없으면 007 파이프라인이 중간에 쓴 값이 섞여 뱃지 값과 업종 평균이 다른 시점에서 올 수 있다.
 * 커넥션 획득도 한 번이다(SC-006 예산). 형제 서비스 셋이 이미 같은 애너테이션을 달고 있다.
 */
@Service
public class ScreenerService {

    private static final Logger log = LoggerFactory.getLogger(ScreenerService.class);

    private static final Set<String> INDUSTRIES =
            Set.of("semiconductor", "auto", "oil", "finance", "telecom", "renewable");
    private static final Set<String> MARKETS = Set.of("KR", "US");

    /** 카드 칩 `토픽 N건`의 구간 — 계약 {@code CompanyCard.newsCount} 설명이 "최근 30일". */
    static final int NEWS_WINDOW_DAYS = 30;

    /**
     * 종목당 가져올 거래일 수.
     *
     * <p>배수 하나를 얻으려면 <b>기준선 20일 + 당일</b>이 필요하다 — {@code VolumeRatio}가
     * 자기 이전 {@code WINDOW}일로 평균을 내므로(자기 제외) 당일 값에 배수가 붙으려면 앞에
     * 그만큼이 있어야 한다.
     *
     * <p>⚠️ 그래서 <b>거래일이 정확히 20일인 종목은 배수가 없다.</b> 계약 설명이
     * <i>"거래일 20일 미만이면 null"</i>이라 21일 미만인 실제 동작과 한 칸 어긋난다 —
     * 계약 문구 정정을 요청했다({@code contracts/README.md §2-6} 요청 ⑯).
     */
    static final int VOLUME_FETCH = VolumeRatio.WINDOW + 1;

    private final CompanyRepository companyRepository;
    private final ScreenerStatsRepository statsRepository;
    private final QuoteService quoteService;
    private final FxGate fxGate;

    public ScreenerService(CompanyRepository companyRepository, ScreenerStatsRepository statsRepository,
            QuoteService quoteService, FxGate fxGate) {
        this.companyRepository = companyRepository;
        this.statsRepository = statsRepository;
        this.quoteService = quoteService;
        this.fxGate = fxGate;
    }

    /** 정렬 뱃지 — 계약 {@code CompanyCard.badge}. */
    public record Badge(String metric, BigDecimal value, BigDecimal industryAvg) {
    }

    /** 계약 {@code CompanyCard}와 1:1. <b>재무 지표 필드가 없는 것이 의도다</b>(FR-004). */
    public record CompanyCard(CompanyService.CompanyRef company, BigDecimal price, Long priceKrw,
            BigDecimal changePct, BigDecimal volumeRatio, int newsCount, Badge badge) {
    }

    /** 계약 {@code Screener}와 1:1. */
    public record Screener(String industry, String market, String sort, int count,
            BigDecimal industryAvgChangePct, List<CompanyCard> items) {
    }

    @Transactional(readOnly = true)
    public Screener screen(String industry, String market, String sort) {
        validate(industry, INDUSTRIES, "industry");
        validate(market, MARKETS, "market");
        // 검증·기본값·비교자·뱃지 여부가 이 한 값에 붙어 있다(ScreenerSort).
        ScreenerSort sortKey = ScreenerSort.of(sort);

        List<Company> companies = findCompanies(industry, market);
        if (companies.isEmpty()) {
            return empty(industry, market, sortKey);
        }

        List<Long> ids = companies.stream().map(Company::getId).toList();
        BigDecimal usdKrw = usdKrwOrNull(companies);
        Map<Long, BigDecimal> volumeRatios = volumeRatios(ids);
        Map<Long, Integer> newsCounts = newsCounts(ids);

        // 뱃지가 없는 정렬에서는 두 조회를 건너뛴다 — `industry_metric_avg`는 전체 집계 뷰이고
        // 기본 화면(sort=change)이 가장 많이 열린다(코드리뷰 2026-09-02).
        Map<Long, ScreenerStatsRepository.SnapshotRow> snapshots =
                sortKey.hasBadge() ? snapshots(ids) : Map.of();
        Map<String, IndustryMetricAverage.Stat> industryAvgs =
                sortKey.hasBadge() ? industryAverages(sortKey) : Map.of();
        // 시세도 SQL 넷과 같이 일괄로 읽는다. 예전에는 toCard가 종목마다 GET을 내서 한 화면에
        // 48왕복까지 갔다 — 배칭을 논하는 이 클래스의 유일한 미배치 읽기였다(012).
        Map<Long, QuoteService.Quote> quotes = quoteService.getQuotes(companies);

        List<CompanyCard> items = companies.stream()
                .map(company -> toCard(company, usdKrw, sortKey, quotes, volumeRatios, newsCounts,
                        snapshots, industryAvgs))
                .filter(Objects::nonNull)
                .sorted(sortKey.comparator())
                .toList();

        if (items.isEmpty()) {
            // 시세를 하나도 못 읽었다 — 종목은 있는데 카드가 없다. 평균 자리는 채워야 한다.
            return empty(industry, market, sortKey);
        }

        return new Screener(industry, market, sortKey.param(), items.size(),
                IndustryChangeAverage.of(items.stream().map(CompanyCard::changePct).toList()), items);
    }

    /**
     * 종목이 없거나 시세를 하나도 못 읽은 응답.
     *
     * <p>평균은 {@code null}이 정직하지만 계약 {@code industryAvgChangePct}가 non-null이라
     * {@code 0}을 내린다. <b>화면은 {@code count === 0}으로 판단해</b> 요약 줄의 평균 부분을
     * 빼야 한다 — {@code 업종 평균 +0.0%}는 "평균이 0"이라는 거짓이고 FR-023이 금지한다.
     * 계약 nullable 정정을 요청했다(요청 ⑬).
     */
    private static Screener empty(String industry, String market, ScreenerSort sortKey) {
        return new Screener(industry, market, sortKey.param(), 0, BigDecimal.ZERO, List.of());
    }

    /**
     * 필터를 <b>DB에서</b> 건다. 예전에는 {@code findAll()}로 유니버스 전체를 끌어와 Java에서
     * 걸렀다 — 배칭을 논하는 클래스의 유일한 미배치 읽기였다(코드리뷰 2026-09-02).
     *
     * <p>둘 중 하나라도 생략된 경우만 전체를 읽는다. 그건 계약이 <i>"골격 /stocks 목 목록이
     * 한 호출로 48종목을 받는 용도"</i>로 남겨 둔 경로이고, 002 화면은 항상 둘을 지정한다.
     */
    private List<Company> findCompanies(String industry, String market) {
        if (industry != null && market != null) {
            return companyRepository.findByIndustryAndMarketOrderByCode(industry, market);
        }
        return companyRepository.findAll().stream()
                .filter(c -> industry == null || c.getIndustry().equals(industry))
                .filter(c -> market == null || c.getMarket().equals(market))
                .toList();
    }

    /**
     * 카드 하나. <b>시세를 못 읽으면 {@code null}을 돌려주고 그 종목만 목록에서 빠진다.</b>
     *
     * <p>{@code QuoteService}는 Redis 키가 없으면 {@code QUOTE_UNAVAILABLE}(503)을 던진다.
     * 그대로 올라가면 <b>48종목 중 하나 때문에 목록 전체가 오류 카드</b>가 되고, 재시도해도
     * 수집기가 복구될 때까지 같은 503이다. FR-028·029가 요구하는 것은 그 반대다.
     *
     * <p>왜 "가격 없는 카드"가 아니라 제외인가 — 계약 {@code CompanyCard.price}가 non-null이라
     * 표현할 방법이 없다. {@code price} nullable 정정을 요청했다(요청 ⑰). 그때까지는 빠지는 쪽이
     * 낫다: 0원짜리 카드는 거짓이고, 없는 카드는 그냥 없다.
     *
     * <p>일괄 조회가 결측을 <b>예외가 아니라 부재</b>로 주므로 여기서 삼킬 예외가 없다(012).
     * 예전에는 {@code QUOTE_UNAVAILABLE}만 골라 삼키고 다른 {@code CustomError}는 다시 던졌는데,
     * 그 분기는 단건 조회가 던지던 시절의 것이다. 지금은 맵에 없으면 없는 것이다.
     */
    private CompanyCard toCard(Company company, BigDecimal usdKrw, ScreenerSort sortKey,
            Map<Long, QuoteService.Quote> quotes,
            Map<Long, BigDecimal> volumeRatios, Map<Long, Integer> newsCounts,
            Map<Long, ScreenerStatsRepository.SnapshotRow> snapshots,
            Map<String, IndustryMetricAverage.Stat> industryAvgs) {

        QuoteService.Quote quote = quotes.get(company.getId());
        if (quote == null) {
            log.warn("시세를 읽을 수 없어 스크리너에서 제외: companyId={} code={}",
                    company.getId(), company.getCode());
            return null;
        }

        BigDecimal rate = "USD".equals(company.getCurrency()) ? usdKrw : BigDecimal.ONE;
        // 환율 성공값이 한 번도 없으면 priceKrw = null → 화면 `환율 정보 없음`(FR-019).
        // 목록 자체는 내린다 — 조회를 막지 않는다(research.md R-05).
        Long priceKrw = rate == null ? null
                : quote.price().multiply(rate).setScale(0, RoundingMode.HALF_UP).longValueExact();

        return new CompanyCard(
                CompanyService.CompanyRef.from(company),
                quote.price(),
                priceKrw,
                quote.changePct(),
                volumeRatios.get(company.getId()),
                newsCounts.getOrDefault(company.getId(), 0),
                badge(company, sortKey, snapshots, industryAvgs));
    }

    /**
     * 정렬 뱃지 (FR-005).
     *
     * <p>{@code per}·{@code revenueYoy}에서만 붙는다. <b>값이 없어도 뱃지는 만든다</b> —
     * {@code value = null}이면 화면이 `공시 자료 없음`을 그리고(계약 설명), 뱃지 자체를 빼면
     * 그 종목만 카드 높이가 달라져 그리드가 들쭉날쭉해진다.
     *
     * <p>업종 평균은 <b>병기가 의무다</b>(헌법 II — 절대값 단독 금지). 평균이 없으면
     * {@code null}로 내려가고 그 표기는 화면이 정한다(FR-023a와 달리 카드는 뱃지를 감추지 않는다 —
     * 감추면 정렬 기준이 보이지 않는다).
     */
    private Badge badge(Company company, ScreenerSort sortKey,
            Map<Long, ScreenerStatsRepository.SnapshotRow> snapshots,
            Map<String, IndustryMetricAverage.Stat> industryAvgs) {

        if (!sortKey.hasBadge()) {
            return null;
        }

        ScreenerStatsRepository.SnapshotRow snapshot = snapshots.get(company.getId());
        boolean isPer = sortKey == ScreenerSort.PER;
        IndustryMetricAverage.Stat avg =
                industryAvgs.get(groupKey(company.getIndustry(), company.getMarket()));

        return new Badge(
                // 계약 enum은 `per` · `revenue_yoy`다 — 정렬 파라미터(`revenueYoy`)와 표기가 다르다
                isPer ? "per" : "revenue_yoy",
                snapshot == null ? null : (isPer ? snapshot.getPer() : snapshot.getRevenueYoy()),
                avg == null ? null : avg.average());
    }

    /**
     * 종목별 마지막 거래일의 배수. 거래일이 {@link #VOLUME_FETCH} 미만이면 키가 없다
     * (= 카드에서 {@code null}, 자리 비움).
     */
    private Map<Long, BigDecimal> volumeRatios(List<Long> ids) {
        Map<Long, List<Long>> byCompany = new HashMap<>();
        for (ScreenerStatsRepository.VolumeRow row : statsRepository.findRecentVolumes(ids, VOLUME_FETCH)) {
            byCompany.computeIfAbsent(row.getCompanyId(), key -> new ArrayList<>()).add(row.getVolume());
        }

        Map<Long, BigDecimal> out = new HashMap<>();
        byCompany.forEach((companyId, volumes) -> {
            long[] asc = volumes.stream().mapToLong(Long::longValue).toArray();
            List<VolumeRatio.Stat> stats = VolumeRatio.compute(asc);
            // 마지막 봉이 "당일"이다. 쿼리가 종목 안에서 날짜 오름차순으로 준다.
            Double ratio = stats.get(stats.size() - 1).ratio();
            if (ratio != null) {
                out.put(companyId, BigDecimal.valueOf(ratio).setScale(4, RoundingMode.HALF_UP));
            }
        });
        return out;
    }

    /**
     * 최근 {@value #NEWS_WINDOW_DAYS}일 — <b>당일을 포함해</b> 그만큼이다.
     *
     * <p>{@code minusDays(30)} + {@code >= from}이면 양끝이 포함돼 <b>31일</b>이 된다
     * (코드리뷰 2026-09-02). 계약은 30일이다.
     *
     * <p>존을 고정한다 — UTC 컨테이너에서 {@code LocalDate.now()}는 KST 00:00~09:00 사이에
     * 하루가 밀려 창이 매일 두 번 흔들린다. {@code FxStaleRule.KST}가 이미 그 이유로 서 있고
     * 프론트 {@code formatHhmm}도 같은 존을 박아 뒀다.
     */
    private Map<Long, Integer> newsCounts(List<Long> ids) {
        LocalDate from = LocalDate.now(FxStaleRule.KST).minusDays(NEWS_WINDOW_DAYS - 1L);
        Map<Long, Integer> out = new HashMap<>();
        for (ScreenerStatsRepository.NewsCountRow row : statsRepository.countRecentTopics(ids, from)) {
            out.put(row.getCompanyId(), (int) row.getNewsCount());
        }
        return out;
    }

    private Map<Long, ScreenerStatsRepository.SnapshotRow> snapshots(List<Long> ids) {
        Map<Long, ScreenerStatsRepository.SnapshotRow> out = new HashMap<>();
        for (ScreenerStatsRepository.SnapshotRow row : statsRepository.findSnapshots(ids)) {
            out.put(row.getCompanyId(), row);
        }
        return out;
    }

    /**
     * (업종, 시장)별 뱃지 지표 평균 — <b>{@code IndustryMetricAverage}로 계산한다.</b>
     *
     * <p>예전에는 {@code industry_metric_avg} 뷰를 그대로 읽었다. 뷰는 업종만으로 묶어
     * §2-5(<b>(industry, market)</b>)를 어겼고, 그래서 <b>같은 종목의 `업종 평균`이 카드와
     * 상세에서 달랐다</b>(코드리뷰 2026-09-02).
     *
     * <p>PER은 {@code ofPositiveOnly}다 — 적자를 평균에 넣으면 업종이 실제보다 싸 보인다.
     * 참고 지표 스트립({@code MetricService})이 쓰는 것과 <b>같은 함수</b>여야 두 화면의
     * 평균이 같다.
     */
    private Map<String, IndustryMetricAverage.Stat> industryAverages(ScreenerSort sortKey) {
        boolean isPer = sortKey == ScreenerSort.PER;

        Map<String, List<BigDecimal>> byGroup = new HashMap<>();
        for (ScreenerStatsRepository.PeerRow row : statsRepository.findAllPeerSnapshots()) {
            byGroup.computeIfAbsent(groupKey(row.getIndustry(), row.getMarket()), k -> new ArrayList<>())
                    .add(isPer ? row.getPer() : row.getRevenueYoy());
        }

        Map<String, IndustryMetricAverage.Stat> out = new HashMap<>();
        byGroup.forEach((key, values) -> out.put(key,
                isPer ? IndustryMetricAverage.ofPositiveOnly(values) : IndustryMetricAverage.of(values)));
        return out;
    }

    /** (업종, 시장) 묶음 키. 둘을 합친 문자열이라 업종 이름에 구분자가 없어야 한다(enum이라 안전). */
    private static String groupKey(String industry, String market) {
        return industry + "|" + market;
    }

    private BigDecimal usdKrwOrNull(List<Company> companies) {
        if (companies.stream().noneMatch(c -> "USD".equals(c.getCurrency()))) {
            return null;   // 국내만이면 게이트를 부르지 않는다 — toCard가 통화별로 1 또는 환율을 쓴다
        }
        try {
            return fxGate.getUsdKrwRate().rate();
        } catch (FxUnavailableException e) {
            return null;
        }
    }

    private static void validate(String value, Set<String> allowed, String name) {
        if (value != null && !allowed.contains(value)) {
            throw new CustomError(ErrorCode.VALIDATION, "지원하지 않는 " + name + " 값입니다",
                    Map.of(name, "allowed: " + String.join(", ", allowed)));
        }
    }
}
