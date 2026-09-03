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
import java.util.List;
import java.util.Map;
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

    private final UserRepository userRepository;
    private final WalletRepository walletRepository;
    private final AssetValuationService assetValuationService;
    private final OrderRepository orderRepository;
    private final RankingService rankingService;
    private final RivalService rivalService;
    private final RankingSnapshotRepository snapshotRepository;
    private final CompanyRepository companyRepository;
    private final QuoteService quoteService;
    private final Clock clock;

    public PortfolioService(UserRepository userRepository, WalletRepository walletRepository,
            AssetValuationService assetValuationService, OrderRepository orderRepository,
            RankingService rankingService, RivalService rivalService,
            RankingSnapshotRepository snapshotRepository, CompanyRepository companyRepository,
            QuoteService quoteService, Clock clock) {
        this.userRepository = userRepository;
        this.walletRepository = walletRepository;
        this.assetValuationService = assetValuationService;
        this.orderRepository = orderRepository;
        this.rankingService = rankingService;
        this.rivalService = rivalService;
        this.snapshotRepository = snapshotRepository;
        this.companyRepository = companyRepository;
        this.quoteService = quoteService;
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
                rivalIds.contains(targetUserId),
                isMe,
                isMe ? scorecard(targetUserId, valuation, checkRatePct) : null,
                isMe ? cutIn(targetUserId, valuation) : null);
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
        BigDecimal best = null;
        for (Order sold : orderRepository.findByUserIdAndSideAndExecutedAtAfter(userId, SELL, since)) {
            BigDecimal soldAt = sold.getPriceLocal();
            if (soldAt.signum() <= 0) {
                continue;
            }
            BigDecimal now = quoteService.getQuote(sold.getCompanyId()).price();
            BigDecimal surge = now.subtract(soldAt)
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
        BigDecimal sum = BigDecimal.ZERO;
        int counted = 0;
        for (Company company : companies) {
            BigDecimal changePct = quoteService.getQuote(company).changePct();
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
        return orderRepository.findByUserIdOrderByExecutedAtDesc(userId, PageRequest.of(0, 1)).stream()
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
