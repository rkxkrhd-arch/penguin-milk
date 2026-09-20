package com.penguinmilk.backend.replay;

import com.penguinmilk.backend.common.config.Constants;
import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import com.penguinmilk.backend.company.Company;
import com.penguinmilk.backend.company.Countries;
import com.penguinmilk.backend.company.MetricService;
import com.penguinmilk.backend.company.calc.IndustryMetricAverage;
import com.penguinmilk.backend.order.dto.CompanyRef;
import com.penguinmilk.backend.replay.calc.RunLedger;
import com.penguinmilk.backend.replay.dto.AsOfBadge;
import com.penguinmilk.backend.replay.dto.IndustryStat;
import com.penguinmilk.backend.replay.dto.ReplayMetricValues;
import com.penguinmilk.backend.replay.dto.ReplayPortfolio;
import com.penguinmilk.backend.replay.dto.ReplaySessionView;
import com.penguinmilk.backend.replay.dto.ReplayWeek;
import com.penguinmilk.backend.wallet.Order;
import com.penguinmilk.backend.wallet.Position;
import com.penguinmilk.backend.wallet.PositionRepository;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 주차 화면 조립(009 FR-031·FR-033·FR-035·FR-040 · S52·S53·S56) + 열람 기록(FR-047).
 *
 * <p>네 가지 전부 하나의 커서에서 나온다. 배지({@code asOf})와 본문의 날짜가 같은 값에서 나와야
 * SC-002가 성립한다 — 여기서 커서를 두 번 만들지 않는다.
 */
@Service
public class ReplayWeekService {

    private static final BigDecimal HUNDRED = BigDecimal.valueOf(100);

    private final ReplaySessionService sessions;
    private final ReplayQueryRepository queries;
    private final ReplayValuationService valuation;
    private final PositionRepository positions;
    private final ReplaySessionRepository sessionRepository;
    private final ReplayGate gate;
    /** 지표 설명 7종의 출처. 1차 스트립과 같은 행을 쓰려고 그 서비스를 그대로 부른다(FR-033 ③). */
    private final MetricService companyMetrics;

    public ReplayWeekService(ReplaySessionService sessions, ReplayQueryRepository queries,
            ReplayValuationService valuation, PositionRepository positions,
            ReplaySessionRepository sessionRepository, ReplayGate gate, MetricService companyMetrics) {
        this.sessions = sessions;
        this.queries = queries;
        this.valuation = valuation;
        this.positions = positions;
        this.sessionRepository = sessionRepository;
        this.gate = gate;
        this.companyMetrics = companyMetrics;
    }

    @Transactional(readOnly = true)
    public ReplayWeek week(long userId, long sessionId) {
        ReplaySession session = sessions.requireActive(userId, sessionId);
        ScenarioPreset preset = sessions.presetOf(session);
        AsOfCursor cursor = session.cursor();
        int k = cursor.weekNo();
        LocalDate weekStart = preset.weekStartOn(k);

        boolean tradable = tradable(cursor, weekStart);

        // ② 토픽 — 발생일 ≤ 커서.
        List<ReplayQueryRepository.TopicRow> topicRows = queries.findWeekTopics(cursor, weekStart);
        List<ReplayWeek.Topic> topics = topicRows.stream().map(row -> topic(cursor, row)).toList();

        // ① 주가 변화 — 보유 종목 ∪ 그 주차 토픽에 연결된 종목. 한국·미국 둘 다 온다
        // (2026-09-17, FR-022 개정 — 거래 시장을 미국만에서 한국·미국으로 넓혔다).
        List<Position> held = positions.findByWalletId(cursor.walletId());
        Set<Long> heldIds = held.stream().map(Position::getCompanyId).collect(Collectors.toSet());
        Set<Long> priceIds = new LinkedHashSet<>(heldIds);
        if (!topicRows.isEmpty()) {
            priceIds.addAll(queries.findTopicCompanyIds(cursor,
                    topicRows.stream().map(ReplayQueryRepository.TopicRow::getId).toList()));
        }
        Map<Long, Company> companies = valuation.companiesOf(priceIds);

        LocalDate prevWeekEnd = k > 1 ? preset.weekEndOn(k - 1) : null;
        Map<Long, ReplayQueryRepository.CloseRow> closes = valuation.closesAt(cursor, cursor.weekEndOn(), priceIds);
        Map<Long, ReplayQueryRepository.CloseRow> prevCloses = prevWeekEnd == null
                ? Map.of()
                : valuation.closesAt(cursor, prevWeekEnd, priceIds);
        List<ReplayWeek.Price> prices = new ArrayList<>();
        for (Long id : priceIds) {
            ReplayQueryRepository.CloseRow close = closes.get(id);
            if (close == null) {
                continue; // 커서 이하 일봉이 없다 — 값을 지어내지 않는다
            }
            ReplayQueryRepository.CloseRow prev = prevCloses.get(id);
            BigDecimal prevClose = prev == null ? null : prev.getCloseLocal();
            prices.add(new ReplayWeek.Price(CompanyRef.of(companies.get(id)),
                    gate.check(cursor, close.getTradeDate(), "price.tradeDate"), close.getCloseLocal(), prevClose,
                    changePct(close.getCloseLocal(), prevClose), heldIds.contains(id)));
        }

        // ③ 최신 공시 재무 — 그 주차의 replay_week_metric. 업종 평균은 같은 (업종, 시장) 행으로 낸다.
        List<ReplayWeek.Metric> metrics = metrics(cursor, preset, k, priceIds, companies);

        // ④ 포트폴리오 — 직전 주차 총액은 주문을 되돌려 만든 그때의 보유로 평가한다.
        long seed = Constants.SEED_KRW;
        long prevTotal;
        if (prevWeekEnd == null) {
            prevTotal = seed;
        } else {
            List<Order> orders = queries.findRunOrders(cursor);
            RunLedger.Snapshot then = RunLedger.upTo(orders, seed, k - 1);
            prevTotal = valuation.totalAt(cursor, prevWeekEnd, then.cashKrw(), then.qtyByCompany());
        }
        ReplayPortfolio portfolio = valuation.valuate(cursor, seed, prevTotal);

        return new ReplayWeek(ReplaySessionView.of(session), AsOfBadge.of(cursor), tradable, prices, topics,
                metrics, companyMetrics.helpByMetric(), portfolio);
    }

    /**
     * 그 주차에 한국·미국 어느 시장이든 거래일이 하루라도 있는가(FR-030, 2026-09-17 개정).
     * 주문 서비스도 같은 판정을 쓴다.
     */
    boolean tradable(AsOfCursor cursor, LocalDate weekStart) {
        return queries.countTradingDays(cursor, weekStart, cursor.weekEndOn()) > 0;
    }

    /**
     * 열람 기록(FR-047). 커서 이하에 없는 토픽은 404 — 미래 토픽을 "봤다"고 적을 수 없다. 같은 토픽을
     * 다시 열어도 한 번이다(PK 충돌 무시).
     */
    @Transactional
    public void recordView(long userId, long sessionId, long topicId) {
        ReplaySession session = sessions.requireActive(userId, sessionId);
        AsOfCursor cursor = session.cursor();
        queries.findVisibleTopicOccurredOn(cursor, topicId)
                .orElseThrow(() -> new CustomError(ErrorCode.NOT_FOUND, "토픽을 찾을 수 없습니다",
                        Map.of("topicId", topicId)));
        try {
            sessionRepository.recordView(sessionId, cursor.weekNo(), topicId);
        } catch (DataIntegrityViolationException gone) {
            // 조회와 삽입 사이에 토픽이 지워졌다(파이프라인 재실행). 열람 기록이 없어도 화면은 정상이다.
            throw new CustomError(ErrorCode.NOT_FOUND, "토픽을 찾을 수 없습니다", Map.of("topicId", topicId));
        }
    }

    // ── 조립 ──────────────────────────────────────────────────────

    private ReplayWeek.Topic topic(AsOfCursor cursor, ReplayQueryRepository.TopicRow row) {
        boolean fallback = row.getTitle() == null;
        String title = fallback ? fallbackTitle(row) : row.getTitle();
        return new ReplayWeek.Topic(row.getId(), gate.check(cursor, row.getOccurredOn(), "topic.occurredOn"),
                Countries.of(row.getCountryCode()), row.getIndustry(), row.getDirection(), row.getImpact(), title,
                fallback, row.getArticleCount(), row.getViewed());
    }

    /** 폴백 제목 — 005 {@code TopicCardService}와 같은 규칙(대표 키워드 3개를 ` · `로). 키워드도 없으면 업종. */
    private static String fallbackTitle(ReplayQueryRepository.TopicRow row) {
        String keywords = row.getKeywords();
        return keywords == null || keywords.isBlank() ? row.getIndustry() : keywords;
    }

    private List<ReplayWeek.Metric> metrics(AsOfCursor cursor, ScenarioPreset preset, int k, Set<Long> shownIds,
            Map<Long, Company> shownCompanies) {
        if (shownIds.isEmpty()) {
            return List.of();
        }
        List<ReplayQueryRepository.MetricRow> rows = queries.findWeekMetrics(cursor, preset.getId(), k);
        if (rows.isEmpty()) {
            return List.of();
        }
        Map<Long, ReplayQueryRepository.MetricRow> prev = k > 1
                ? queries.findWeekMetrics(cursor, preset.getId(), k - 1).stream()
                        .collect(Collectors.toMap(ReplayQueryRepository.MetricRow::getCompanyId, r -> r, (a, b) -> a))
                : Map.of();

        // 업종 평균의 모집단은 그 주차 재무가 있는 모든 종목이다 — 화면에 보이는 종목만이 아니다.
        Map<Long, Company> population = valuation.companiesOf(
                rows.stream().map(ReplayQueryRepository.MetricRow::getCompanyId).toList());
        Map<String, List<ReplayQueryRepository.MetricRow>> peers = rows.stream()
                .filter(r -> population.containsKey(r.getCompanyId()))
                .collect(Collectors.groupingBy(r -> peerKey(population.get(r.getCompanyId()))));

        List<ReplayWeek.Metric> out = new ArrayList<>();
        for (ReplayQueryRepository.MetricRow row : rows) {
            Company company = shownCompanies.get(row.getCompanyId());
            if (company == null || !shownIds.contains(row.getCompanyId())) {
                continue;
            }
            List<ReplayQueryRepository.MetricRow> group = peers.getOrDefault(peerKey(company), List.of());
            ReplayQueryRepository.MetricRow before = prev.get(row.getCompanyId());
            out.add(new ReplayWeek.Metric(CompanyRef.of(company), gate.check(cursor, row.getAsOfOn(), "metric.asOfOn"),
                    values(row), before == null ? null : values(before), averages(group)));
        }
        return out;
    }

    private static String peerKey(Company c) {
        return c.getIndustry() + "|" + c.getMarket();
    }

    private static ReplayMetricValues values(ReplayQueryRepository.MetricRow r) {
        return new ReplayMetricValues(r.getPer(), r.getPbr(), r.getRevenueYoy(), r.getOpYoy(), r.getOpMargin(),
                r.getDebtRatio(), r.getOcfSign() == null ? null : r.getOcfSign().intValue());
    }

    /** 1차 {@code IndustryMetricAverage} 그대로 — PER은 적자 제외, ocf_sign은 양수 비율(S4·S53). */
    private static ReplayWeek.IndustryAverages averages(List<ReplayQueryRepository.MetricRow> group) {
        return new ReplayWeek.IndustryAverages(
                IndustryStat.of(IndustryMetricAverage.ofPositiveOnly(pick(group, ReplayQueryRepository.MetricRow::getPer))),
                IndustryStat.of(IndustryMetricAverage.of(pick(group, ReplayQueryRepository.MetricRow::getPbr))),
                IndustryStat.of(IndustryMetricAverage.of(pick(group, ReplayQueryRepository.MetricRow::getRevenueYoy))),
                IndustryStat.of(IndustryMetricAverage.of(pick(group, ReplayQueryRepository.MetricRow::getOpYoy))),
                IndustryStat.of(IndustryMetricAverage.of(pick(group, ReplayQueryRepository.MetricRow::getOpMargin))),
                IndustryStat.of(IndustryMetricAverage.of(pick(group, ReplayQueryRepository.MetricRow::getDebtRatio))),
                IndustryStat.of(IndustryMetricAverage.ofSign(pick(group, ReplayQueryRepository.MetricRow::getOcfSign))));
    }

    private static List<BigDecimal> pick(List<ReplayQueryRepository.MetricRow> group,
            Function<ReplayQueryRepository.MetricRow, BigDecimal> getter) {
        return group.stream().map(getter).toList(); // 결손(null)도 그대로 — 평균 함수가 뺀다
    }

    private static BigDecimal changePct(BigDecimal close, BigDecimal prevClose) {
        if (prevClose == null || prevClose.signum() == 0) {
            return null;
        }
        return close.subtract(prevClose).multiply(HUNDRED).divide(prevClose, 2, RoundingMode.HALF_UP);
    }
}
