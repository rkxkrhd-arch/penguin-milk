package com.penguinmilk.backend.ranking;

import com.penguinmilk.backend.common.config.Constants;
import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import com.penguinmilk.backend.company.Company;
import com.penguinmilk.backend.company.CompanyRepository;
import com.penguinmilk.backend.order.CutInRule;
import com.penguinmilk.backend.order.dto.CompanyRef;
import com.penguinmilk.backend.quote.QuoteService;
import com.penguinmilk.backend.ranking.dto.PortfolioResponse;
import com.penguinmilk.backend.scoring.CheckRate;
import com.penguinmilk.backend.scoring.OrderTopicRepository;
import com.penguinmilk.backend.scoring.ReturnRate;
import com.penguinmilk.backend.scoring.Scorecard;
import com.penguinmilk.backend.user.User;
import com.penguinmilk.backend.user.UserRepository;
import com.penguinmilk.backend.wallet.AssetValuationService;
import com.penguinmilk.backend.wallet.Order;
import com.penguinmilk.backend.wallet.OrderRepository;
import com.penguinmilk.backend.wallet.TradedAmount;
import com.penguinmilk.backend.wallet.Wallet;
import com.penguinmilk.backend.wallet.WalletRepository;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Clock;
import java.time.OffsetDateTime;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.PageRequest;
import org.springframework.lang.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 포트폴리오 열람 (FR-014·015, R-08).
 *
 * <p><b>이 서비스가 하는 일은 계산이 아니라 깎아내기다.</b> 값은 003
 * {@link AssetValuationService#valuate(long)}가 이미 다 갖고 있고 — 총 평가자산·비중·수익률 —
 * 여기서는 그중 <b>남에게 보여도 되는 것만</b> 골라 담는다. 다시 계산하면 지갑과 갈라지고
 * 그게 NF-01이 막는 사고다.
 *
 * <p>깎이는 것은 <b>보유 수량·평단·평균 체결 환율·손익 분해</b>다. 수량과 평가액이 함께 나가면
 * 남의 평단이 역산되고, 그건 순위를 보는 것이 아니라 매매 내역 열람이 된다(FR-015 NON-GOAL,
 * 헌법 VII). 필드를 안 담는 것으로 끊는다 — 화면에서 가리는 방식이면 네트워크에는 실려 나간다.
 *
 * <p><b>환율 장애는 그대로 올린다.</b> 랭킹은 {@code fx: null}로 내려도 순위가 남지만(이전 점수),
 * 포트폴리오는 미국 종목 평가액 없이는 아무 말도 할 수 없다. 계약이 이 경로에만 503을 선언한
 * 이유이고, {@code FxUnavailableException}이 {@code CustomError}라 전역 핸들러가 그대로 낸다.
 *
 * <p><b>{@code scorecard}·{@code cutIn}은 본인 열람에서만 채운다</b>(FR-016·022). 남의 성적표는
 * 남의 것이고, 컷인은 "당신"에게 하는 말이다. 타인 열람에서는 그 조회 자체를 하지 않는다 —
 * 담지 않을 값을 계산하면 열람 한 번에 질의만 늘어난다.
 */
@Service
public class PortfolioService {

    private static final Logger log = LoggerFactory.getLogger(PortfolioService.class);

    private static final BigDecimal HUNDRED = BigDecimal.valueOf(100);
    private static final String SELL = "sell";

    /** ③ 판정 범위 — 매도 후 이 일수 안의 급등만 본다(003 CutInRule ③ 정의). */
    private static final int SOLD_LOOKBACK_DAYS = 7;

    /** ⑦ 체결이 없는 사용자의 기준 시장. */
    private static final String DEFAULT_MARKET = "KR";

    /** 화면에 내보내는 "주문 전에 연 뉴스" 건수 (FR-027). 계약의 {@code maxItems}와 같은 값이다. */
    private static final int SAW_TOPIC_LIMIT = 5;

    /**
     * 그 5건을 찾으려고 거슬러 보는 주문 수. 전부 읽으면 오래된 사용자의 포트폴리오가 느려지고,
     * 너무 짧으면 기사를 드물게 여는 사람의 목록이 빈다.
     */
    private static final int SAW_TOPIC_SCAN = 20;

    private final UserRepository userRepository;
    private final WalletRepository walletRepository;
    private final AssetValuationService assetValuationService;
    private final OrderRepository orderRepository;
    private final RankingService rankingService;
    private final RivalService rivalService;
    private final RankingSnapshotRepository snapshotRepository;
    private final CompanyRepository companyRepository;
    private final QuoteService quoteService;
    private final OrderTopicRepository orderTopicRepository;
    private final Clock clock;

    public PortfolioService(UserRepository userRepository, WalletRepository walletRepository,
            AssetValuationService assetValuationService, OrderRepository orderRepository,
            RankingService rankingService, RivalService rivalService,
            RankingSnapshotRepository snapshotRepository, CompanyRepository companyRepository,
            QuoteService quoteService, OrderTopicRepository orderTopicRepository, Clock clock) {
        this.userRepository = userRepository;
        this.walletRepository = walletRepository;
        this.assetValuationService = assetValuationService;
        this.orderRepository = orderRepository;
        this.rankingService = rankingService;
        this.rivalService = rivalService;
        this.snapshotRepository = snapshotRepository;
        this.companyRepository = companyRepository;
        this.quoteService = quoteService;
        this.orderTopicRepository = orderTopicRepository;
        this.clock = clock;
    }

    /**
     * @param viewerUserId 보는 사람 — {@code isMe}·{@code isRival}이 이 사람 기준이다
     * @param targetUserId 열람 대상
     * @throws CustomError {@code NOT_FOUND} 없는 사용자이거나 live 지갑이 없을 때
     */
    @Transactional(readOnly = true)
    public PortfolioResponse view(long viewerUserId, long targetUserId) {
        User target = userRepository.findById(targetUserId)
                .orElseThrow(() -> new CustomError(ErrorCode.NOT_FOUND));

        // 지갑이 없는 계정은 데이터가 깨진 상태다. 빈 화면을 그리는 대신 없다고 답한다 —
        // 가입은 계정과 지갑을 함께 만들므로(001 RegistrationService) 정상 경로에는 없다.
        Wallet wallet = walletRepository.findByUserIdAndKind(targetUserId, Wallet.KIND_LIVE)
                .orElseThrow(() -> new CustomError(ErrorCode.NOT_FOUND));

        AssetValuationService.Valuation valuation = assetValuationService.valuate(wallet.getId());

        List<PortfolioResponse.Holding> holdings = valuation.positions().stream()
                .map(p -> new PortfolioResponse.Holding(p.company(), p.weightPct(), p.pnlPct(), p.valueKrw()))
                .toList();

        boolean isMe = viewerUserId == targetUserId;
        Set<Long> rivalIds = isMe ? Set.of() : rivalService.rivalIdsOf(viewerUserId);
        BigDecimal checkRatePct = checkRatePct(targetUserId);

        return new PortfolioResponse(
                targetUserId,
                target.getNickname(),
                rankingService.rankOf(targetUserId),
                valuation.totalAssetKrw(),
                ReturnRate.pct(valuation.totalAssetKrw()),
                checkRatePct,
                valuation.cashRatioPct(),
                holdings,
                sawTopics(targetUserId),
                rivalIds.contains(targetUserId),
                isMe,
                isMe ? scorecard(targetUserId, valuation, checkRatePct) : null,
                isMe ? cutIn(targetUserId, valuation) : null);
    }


    // ── 주문 전에 연 뉴스 (FR-027) ────────────────────────────────

    /**
     * 그 사람이 주문을 확정하기까지 눌러서 연 토픽 — <b>타인 열람에도 나간다.</b>
     *
     * <p><b>주문을 달아 보내지 않는다.</b> 체결 시각·종목·수량이 함께 가면 개별 체결 이력이 되어
     * FR-015와 헌법 VII를 깬다. 그래서 여기서 나가는 것은 토픽의 제목·날짜뿐이고, 어느 주문에서
     * 열었는지는 본인 주문 목록(FR-024)에만 남는다.
     *
     * <p><b>최근 주문부터 거슬러 훑는다.</b> 주문을 모두 읽으면 오래된 사용자의 포트폴리오가
     * 느려지므로 {@link #SAW_TOPIC_SCAN}건까지만 본다. 그 안에서 중복을 접어 앞의
     * {@link #SAW_TOPIC_LIMIT}건을 고른다 — 같은 기사를 여러 번 연 사람도 목록이 그것으로 차지 않는다.
     *
     * <p>사라진 토픽은 빠진다(파이프라인 재실행). 그래서 결과가 5건보다 적을 수 있다.
     */
    private List<PortfolioResponse.SawTopic> sawTopics(long userId) {
        List<Order> recent = orderRepository
                .findLiveByUserIdOrderByExecutedAtDesc(userId, PageRequest.of(0, SAW_TOPIC_SCAN))
                .getContent();

        // 최근 주문에서 연 것이 앞에 오도록 순서를 지킨다. `LinkedHashSet`이 중복만 접는다.
        Set<Long> ids = new LinkedHashSet<>();
        for (Order order : recent) {
            List<Long> opened = order.getSawNewsTopicIds();
            if (opened == null) {
                continue; // 003 FR-007 이전 주문 — 기록이 없는 것이지 안 본 것이 아니다.
            }
            for (Long topicId : opened) {
                if (ids.size() >= SAW_TOPIC_LIMIT) {
                    break;
                }
                ids.add(topicId);
            }
        }
        if (ids.isEmpty()) {
            return List.of();
        }

        Map<Long, OrderTopicRepository.TopicBrief> byId = new HashMap<>();
        orderTopicRepository.findBriefs(ids).forEach(brief -> byId.put(brief.getId(), brief));
        return ids.stream()
                .map(byId::get)
                .filter(Objects::nonNull)
                .map(b -> new PortfolioResponse.SawTopic(b.getId(), b.getTitle(), b.getDate()))
                .toList();
    }

    // ── 성적표 (FR-022) ───────────────────────────────────────────

    /**
     * 누적 수익률·확인율·MDD·종목별 기여도. 산식은 {@link Scorecard}가 갖고 여기서는 조회만 한다.
     *
     * <p>확인율은 <b>이미 구한 값을 넘겨받는다</b> — 성적표가 다시 세면 같은 화면 안에서 헤더와
     * 성적표의 확인율이 다를 수 있다(집계 사이에 체결이 들어오면).
     */
    private PortfolioResponse.Scorecard scorecard(long userId, AssetValuationService.Valuation valuation,
            @Nullable BigDecimal checkRatePct) {
        List<Scorecard.Point> series = snapshotRepository.findByUserIdOrderByCapturedAtAsc(userId).stream()
                .map(row -> new Scorecard.Point(row.getCapturedAt(), row.getTotalAssetKrw()))
                .toList();

        List<Scorecard.Contribution> raw = Scorecard.contributions(
                tradedByCompany(userId), valueByCompany(valuation), Constants.SEED_KRW);

        // 기여도에 이름을 붙인다 — 산식은 id만 다루므로 여기서 CompanyRef로 채운다.
        Map<Long, Company> companies = new HashMap<>();
        companyRepository.findAllById(raw.stream().map(Scorecard.Contribution::companyId).toList())
                .forEach(company -> companies.put(company.getId(), company));

        List<PortfolioResponse.Contribution> contributions = raw.stream()
                .filter(row -> companies.containsKey(row.companyId()))
                .map(row -> new PortfolioResponse.Contribution(
                        CompanyRef.of(companies.get(row.companyId())), row.pctPoints()))
                .toList();

        return new PortfolioResponse.Scorecard(
                Scorecard.cumulativeReturnPct(valuation.totalAssetKrw(), Constants.SEED_KRW),
                checkRatePct,
                Scorecard.mddPct(series),
                contributions);
    }

    /** companyId → {@code [매수 합계, 매도 합계]}. 방향별 집계 두 행을 한 배열로 접는다. */
    private Map<Long, long[]> tradedByCompany(long userId) {
        Map<Long, long[]> traded = new LinkedHashMap<>();
        for (TradedAmount row : orderRepository.tradedAmountByCompany(userId)) {
            long[] sums = traded.computeIfAbsent(row.companyId(), id -> new long[] {0L, 0L});
            sums[SELL.equals(row.side()) ? 1 : 0] += row.amountKrw();
        }
        return traded;
    }

    /** companyId → 현재 평가액. 이미 구한 평가 결과를 다시 쓰므로 추가 조회가 없다. */
    private static Map<Long, Long> valueByCompany(AssetValuationService.Valuation valuation) {
        Map<Long, Long> values = new LinkedHashMap<>();
        valuation.positions().forEach(p -> values.put(p.company().id(), p.valueKrw()));
        return values;
    }

    // ── 컷인 ③⑤⑥⑦ (FR-016) ──────────────────────────────────────

    /**
     * 열람 시 판정하는 컷인 1개. 조건·임계값·우선순위는 003 {@link CutInRule}이 갖고 여기서는
     * 그 입력을 모아 준다 — 숫자를 여기 다시 쓰면 두 곳이 갈라진다.
     *
     * <p><b>실패하면 {@code null}이다.</b> 컷인은 덧붙는 재미고, 시세를 못 읽었다고 포트폴리오가
     * 안 열리면 안 된다(003 FR-018과 같은 정책). 그래서 판정 전체를 감싼다.
     *
     * <p>"같은 조건 하루 1회"는 여기서 걸지 않는다 — 표시 이력은 화면이 {@code localStorage}에
     * 갖는다(R-10). 서버는 매번 조건을 그대로 답하고, 보여 줄지는 화면이 정한다.
     */
    @Nullable
    private PortfolioResponse.CutIn cutIn(long userId, AssetValuationService.Valuation valuation) {
        try {
            CutInRule rule = CutInRule.decideAtPortfolioView(new CutInRule.PortfolioContext(
                    Scorecard.cumulativeReturnPct(valuation.totalAssetKrw(), Constants.SEED_KRW),
                    bestSoldSurgePct(userId),
                    valuation.positions().isEmpty(),
                    marketAveragePct(userId)));
            return rule == null ? null : new PortfolioResponse.CutIn(rule.imageKey());
        } catch (RuntimeException e) {
            log.debug("컷인 판정 건너뜀 — 포트폴리오는 정상 응답한다: userId={} ({})", userId, e.toString());
            return null;
        }
    }

    /**
     * ③ 최근 7일 매도 중 현재가가 매도가보다 가장 많이 오른 폭(%). 없으면 {@code null}.
     *
     * <p>여러 건이면 <b>가장 크게 오른 것</b>을 고른다 — "너무 일찍 팔았다"는 말은 가장 아픈
     * 하나에 대해 하는 것이 맞다.
     */
    @Nullable
    private BigDecimal bestSoldSurgePct(long userId) {
        OffsetDateTime since = OffsetDateTime.now(clock).minusDays(SOLD_LOOKBACK_DAYS);
        List<Order> solds = orderRepository.findLiveByUserIdAndSideAndExecutedAtAfter(userId, SELL, since);
        if (solds.isEmpty()) {
            return null;
        }
        // 예전에는 매도 한 건마다 getQuote(companyId)를 불렀다. 그 오버로드는 findById까지 하므로
        // DB와 Redis 양쪽에 N+1이었다 — 종목을 한 번, 시세를 한 번 읽는다(012).
        List<Company> companies = companyRepository.findAllById(
                solds.stream().map(Order::getCompanyId).distinct().toList());
        Map<Long, QuoteService.Quote> quotes = quoteService.getQuotes(companies);

        BigDecimal best = null;
        for (Order sold : solds) {
            BigDecimal soldAt = sold.getPriceLocal();
            if (soldAt.signum() <= 0) {
                continue;
            }
            QuoteService.Quote quote = quotes.get(sold.getCompanyId());
            if (quote == null) {
                // 위 marketAveragePct와 같은 이유로 던진다 — 예전 단건 경로의 동작이다.
                // 결측을 건너뛰는 편이 더 나아 보이지만 그건 degrade 정책 변경이라 별건이다.
                throw new CustomError(ErrorCode.QUOTE_UNAVAILABLE);
            }
            BigDecimal surge = quote.price().subtract(soldAt)
                    .multiply(HUNDRED)
                    .divide(soldAt, 2, RoundingMode.HALF_UP);
            if (best == null || surge.compareTo(best) > 0) {
                best = surge;
            }
        }
        return best;
    }

    /**
     * ⑦ 그 시장 종목들의 평균 등락률(%). 보유가 없을 때만 의미가 있어 그때만 부른다.
     *
     * <p>시장은 <b>마지막 체결의 시장</b>이고, 체결이 아예 없으면 국내다 — 전액 현금인 사람에게
     * "지금 시장이 오르고 있다"고 말할 때 그 시장은 그가 보던 시장이어야 한다.
     */
    @Nullable
    private BigDecimal marketAveragePct(long userId) {
        List<Company> companies = companyRepository.findByMarket(lastTradedMarket(userId));
        if (companies.isEmpty()) {
            return null;
        }
        // 24종목을 한 번에 읽는다 — 예전에는 종목마다 GET이었다(012).
        //
        // 하나라도 없으면 던진다. 단건 getQuote()가 첫 결측에서 QUOTE_UNAVAILABLE을 던졌고
        // 위쪽 컷인 판정이 그 예외를 삼켜 컷인을 생략했다 — PortfolioControllerIT의
        // `시세를 못 읽으면 컷인만 빠지고 포트폴리오는 200이다`가 그 동작을 고정하고 있다.
        // 여기서 부분 평균을 내면 그 계약이 조용히 바뀐다. 이 변경은 왕복을 줄이는 것이지
        // degrade 정책을 바꾸는 것이 아니다.
        Map<Long, QuoteService.Quote> quotes = quoteService.getQuotes(companies);
        if (quotes.size() != companies.size()) {
            throw new CustomError(ErrorCode.QUOTE_UNAVAILABLE);
        }
        BigDecimal sum = BigDecimal.ZERO;
        int counted = 0;
        for (QuoteService.Quote quote : quotes.values()) {
            BigDecimal changePct = quote.changePct();
            if (changePct != null) {
                sum = sum.add(changePct);
                counted++;
            }
        }
        if (counted == 0) {
            return null;
        }
        return sum.divide(BigDecimal.valueOf(counted), 2, RoundingMode.HALF_UP);
    }

    /** 마지막 체결의 시장. 체결이 없으면 국내({@code KR}). */
    private String lastTradedMarket(long userId) {
        return orderRepository.findLiveByUserIdOrderByExecutedAtDesc(userId, PageRequest.of(0, 1)).stream()
                .findFirst()
                .flatMap(order -> companyRepository.findById(order.getCompanyId()))
                .map(Company::getMarket)
                .orElse(DEFAULT_MARKET);
    }

    /**
     * 주문 0건이면 {@code null}이다 — 0%(확인 없이 산 사람)와 구분해야 한다.
     * 집계는 {@code group by}라 주문이 없으면 행 자체가 없고, 그것이 곧 "값 없음"이다.
     */
    private BigDecimal checkRatePct(long userId) {
        return orderRepository.sawAggregate(userId)
                .map(agg -> CheckRate.toPct(CheckRate.of(agg.sawSum(), agg.orderCount())))
                .orElse(null);
    }
}
