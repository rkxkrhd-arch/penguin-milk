package com.penguinmilk.backend.order;

import com.penguinmilk.backend.auth.PenguinPrincipal;
import com.penguinmilk.backend.common.config.MarketInfoText;
import com.penguinmilk.backend.common.config.TradingCostRates;
import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import com.penguinmilk.backend.company.Company;
import com.penguinmilk.backend.company.CompanyRepository;
import com.penguinmilk.backend.company.DailyPrice;
import com.penguinmilk.backend.company.DailyPriceRepository;
import com.penguinmilk.backend.fx.FxGate;
import com.penguinmilk.backend.fx.FxQuote;
import com.penguinmilk.backend.order.dto.CapitalGainsView;
import com.penguinmilk.backend.order.dto.CompanyRef;
import com.penguinmilk.backend.order.dto.ConfirmRequest;
import com.penguinmilk.backend.order.dto.FeeLine;
import com.penguinmilk.backend.order.dto.OrderPreviewResponse;
import com.penguinmilk.backend.order.dto.OrderResultResponse;
import com.penguinmilk.backend.order.dto.PreviewRequest;
import com.penguinmilk.backend.order.dto.Saw;
import com.penguinmilk.backend.quote.QuoteService;
import com.penguinmilk.backend.ranking.RankingRefresher;
import com.penguinmilk.backend.wallet.AssetValuationService;
import com.penguinmilk.backend.wallet.Order;
import com.penguinmilk.backend.wallet.OrderRepository;
import com.penguinmilk.backend.wallet.Position;
import com.penguinmilk.backend.wallet.PositionRepository;
import com.penguinmilk.backend.wallet.Wallet;
import com.penguinmilk.backend.wallet.WalletRepository;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;

/**
 * 주문 확인(preview)·확정(place) 오케스트레이션(FR-002·006·008·009·022~025, T029·T030·T032).
 *
 * <ul>
 *   <li>{@link #preview}: 체결하지 않고 예상 비용 + {@code clientOrderId} 발급. 확정 시점 값으로 다시 계산됨.</li>
 *   <li>{@link #place}: 멱등 확인 → {@link OrderPlacement#execute} (원자 트랜잭션) → <b>커밋 후</b>
 *       {@code order.placed} 발행 → {@code OrderResult} 조립. 재도착은 {@code 200}(R-02).</li>
 * </ul>
 *
 * 비로그인({@code 401})·닉네임 미확정({@code 403})은 {@code SecurityConfig}가 막는다(C2) — 여기 오면
 * {@code principal}은 {@code ROLE_USER}다.
 *
 * <p>매수·매도 모두(US1·US4). {@code side}는 {@code PreviewRequest}/{@code ConfirmRequest}의
 * {@code @Pattern(buy|sell)}이 이미 검증한다. 미국 매도 양도소득세 블록·비용 줄 라벨 정교화는 US5(T061).
 */
@Service
public class OrderService {

    private static final Logger log = LoggerFactory.getLogger(OrderService.class);
    private static final BigDecimal HUNDRED = BigDecimal.valueOf(100);

    private final CompanyRepository companyRepository;
    private final QuoteService quoteService;
    private final FxGate fxGate;
    private final MarketHours marketHours;
    private final WalletRepository walletRepository;
    private final PositionRepository positionRepository;
    private final OrderRepository orderRepository;
    private final DailyPriceRepository dailyPriceRepository;
    private final AssetValuationService assetValuationService;
    private final Idempotency idempotency;
    private final OrderPlacement orderPlacement;
    private final OrderPlacedProducer orderPlacedProducer;
    private final RankingRefresher rankingRefresher;

    public OrderService(CompanyRepository companyRepository, QuoteService quoteService, FxGate fxGate,
            MarketHours marketHours, WalletRepository walletRepository, PositionRepository positionRepository,
            OrderRepository orderRepository, DailyPriceRepository dailyPriceRepository,
            AssetValuationService assetValuationService, Idempotency idempotency, OrderPlacement orderPlacement,
            OrderPlacedProducer orderPlacedProducer, RankingRefresher rankingRefresher) {
        this.companyRepository = companyRepository;
        this.quoteService = quoteService;
        this.fxGate = fxGate;
        this.marketHours = marketHours;
        this.walletRepository = walletRepository;
        this.positionRepository = positionRepository;
        this.orderRepository = orderRepository;
        this.dailyPriceRepository = dailyPriceRepository;
        this.assetValuationService = assetValuationService;
        this.idempotency = idempotency;
        this.orderPlacement = orderPlacement;
        this.orderPlacedProducer = orderPlacedProducer;
        this.rankingRefresher = rankingRefresher;
    }

    /** 체결 결과 + HTTP 상태 구분(신규 201 / 재도착 200). */
    public record PlacedResult(OrderResultResponse body, boolean created) {
    }

    // ── preview (T029) ──────────────────────────────────────────────

    public OrderPreviewResponse preview(PreviewRequest req, PenguinPrincipal principal) {
        String side = req.side();
        boolean sell = "sell".equals(side);
        Company company = company(req.companyId());
        boolean us = "USD".equals(company.getCurrency());

        // 마감은 거부 사유가 아니다 — 체결 기준값을 고를 뿐이다(FR-002·004, 2026-09-17 개정).
        // 견적과 확정이 같은 판정을 쓰므로(OrderPlacement.execute) 화면이 본 기준과 체결 기준이 같다.
        String priceBasis = PriceBasis.of(marketHours.isOpen(company.getMarket()));
        QuoteService.Quote quote = quoteService.getQuote(company); // 실패 시 503 QUOTE_UNAVAILABLE

        FxQuote fx = null;
        BigDecimal fxRate = BigDecimal.ONE;
        if (us) {
            fx = fxGate.getUsdKrwRate(); // 성공값 전무면 503 FX_UNAVAILABLE (미국만)
            fxRate = fx.rate();
        }

        Wallet wallet = wallet(principal);
        Position position = sell ? requireHoldingAtLeast(wallet.getId(), company.getId(), req.qty()) : null;

        TradingCost.Result cost = TradingCost.of(side, company.getCurrency(), quote.price(), req.qty(), fxRate);
        long cashAfterKrw;
        if (sell) {
            cashAfterKrw = wallet.getCashKrw() + cost.settleKrw(); // 총 입금액 가산
        } else {
            if (cost.settleKrw() > wallet.getCashKrw()) {
                throw new CustomError(ErrorCode.INSUFFICIENT_CASH);
            }
            cashAfterKrw = wallet.getCashKrw() - cost.settleKrw();
        }

        // 미국 매도만 — 표시 전용, 잔고·평단에 반영하지 않는다(FR-026, T060·T061)
        CapitalGainsView capitalGains = sell && us
                ? CapitalGains.of(cost.settleKrw(), req.qty(),
                        position.getAvgPriceLocal(), position.getAvgFxRate())
                : null;

        return new OrderPreviewResponse(
                idempotency.issue(),
                CompanyRef.of(company),
                side,
                req.qty(),
                quote.price(),
                cost.amountKrw(),
                feeLines(side, us, cost.feeKrw(), cost.taxKrw()),
                cost.feeKrw(),
                cost.taxKrw(),
                cost.settleKrw(),
                cashAfterKrw,
                fx,
                sell ? List.<String>of() : MarketInfoText.buyInfo(company.getMarket()),
                capitalGains,
                priceBasis);
    }

    // ── place (T030·T032) ──────────────────────────────────────────

    public PlacedResult place(ConfirmRequest req, PenguinPrincipal principal) {
        Order completed = idempotency.completedOrder(req.clientOrderId()).orElse(null);
        if (completed != null) {
            return new PlacedResult(replay(completed), false);
        }

        OrderPlacement.Placed placed;
        try {
            placed = orderPlacement.execute(req, principal.userId());
        } catch (DataIntegrityViolationException race) {
            // client_order_id UNIQUE 경합 — 상대 트랜잭션이 먼저 커밋. 재조회해 원래 결과를 200으로.
            Order raced = orderRepository.findByClientOrderId(req.clientOrderId()).orElseThrow(() -> race);
            return new PlacedResult(replay(raced), false);
        }

        // 커밋 후 발행 — Kafka 장애가 체결을 롤백시키지 않는다(프로듀서 내부에서 예외를 삼킨다). core는 no-op.
        Order o = placed.order();
        orderPlacedProducer.publish(new OrderPlacedEvent(
                o.getId(), principal.userId(), o.getWalletId(), o.getCompanyId(), o.getSide(), o.getQty(),
                o.getPriceLocal(), o.getFxRate(), o.getAmountKrw(), o.getFeeKrw(), o.getTaxKrw(),
                o.getExecutedAt()));

        // 004: 체결 직후 내 랭킹 점수를 다시 올린다(FR-008 = NF-01). 007 스트림은 *내 종목 현재가가
        // 움직일 때* 나를 재계산하므로, 그 사이 랭킹 점수가 지갑과 어긋난다 — 매수하면 지갑은 즉시
        // 위탁수수료만큼 줄어드는데 순위표는 그대로다. 한 번 올려 그 창을 닫는다.
        // core 프로파일(Kafka·Spark 없음)에서 랭킹이 살아 움직이는 유일한 경로이기도 하다.
        // 실패는 RankingRefresher가 삼킨다 — 체결은 이미 끝났고 랭킹 때문에 응답을 망칠 이유가 없다.
        rankingRefresher.refresh(principal.userId());

        return new PlacedResult(built(placed, decideCutIn(placed, principal.userId())), true);
    }

    // ── 컷인 판정 (T065, US6) ──────────────────────────────────────

    /**
     * 체결 직후 컷인 판정(①②④⑧, FR-016·017). 판정 데이터 조회가 실패해도 <b>체결은 이미 끝났다</b> —
     * 예외를 삼키고 컷인만 생략한다(FR-018, spec Edge Case).
     *
     * <p>"같은 조건 하루 1회"(R-11)는 표시 이력 저장 위치가 미정이라 아직 걸지 않는다.
     */
    private CutInRule decideCutIn(OrderPlacement.Placed p, long userId) {
        Order o = p.order();
        try {
            boolean sell = "sell".equals(o.getSide());
            // ① 이번 체결이 계정의 첫 주문이면 첫 매수다(매도가 첫 주문일 수 없다). 체결 직후라 1.
            // live 지갑 주문만 센다(009 FR-024) — 과거 플레이에서 산 적이 있어도 실시간 첫 매수다.
            boolean firstBuy = !sell && orderRepository.countLiveByUserId(userId) == 1L;

            BigDecimal realizedGainPct = null;
            BigDecimal avgBefore = p.avgPriceLocalBefore();
            if (sell && avgBefore != null && avgBefore.signum() > 0) {
                realizedGainPct = o.getPriceLocal().subtract(avgBefore)
                        .divide(avgBefore, 6, RoundingMode.HALF_UP)
                        .multiply(HUNDRED);
            }

            return CutInRule.decide(new CutInRule.Context(
                    sell, firstBuy, fiveDayChangePct(o.getCompanyId()), realizedGainPct, holdingWeightPct(p)));
        } catch (RuntimeException e) {
            log.warn("컷인 판정 생략 — orderId={} ({})", o.getId(), e.toString());
            return null;
        }
    }

    /** ② 직전 5거래일 등락률(%) — 일봉 6개(최신 포함)의 처음↔끝. 6개 미만이면 판정 불가. */
    private BigDecimal fiveDayChangePct(long companyId) {
        List<DailyPrice> recent = dailyPriceRepository.findRecent(companyId, PageRequest.of(0, 6));
        if (recent.size() < 6) {
            return null;
        }
        BigDecimal base = recent.get(5).getCloseLocal();
        if (base == null || base.signum() <= 0) {
            return null;
        }
        return recent.get(0).getCloseLocal().subtract(base)
                .divide(base, 6, RoundingMode.HALF_UP)
                .multiply(HUNDRED);
    }

    /**
     * ⑧ 체결 후 그 종목 비중(%) = 평가액 / 총 평가자산. 총 평가자산은 랭킹·헤더와 같은 함수를 쓴다(NF-01).
     * 손익 분해({@code weightPct})는 ★ A1(T054) 대기라 여기서 직접 계산한다.
     */
    private BigDecimal holdingWeightPct(OrderPlacement.Placed p) {
        if (p.qtyAfter() <= 0) {
            return null; // 전량 매도 — 비중 없음
        }
        long totalAssetKrw = assetValuationService.valuate(p.order().getWalletId()).totalAssetKrw();
        if (totalAssetKrw <= 0) {
            return null;
        }
        return p.order().getPriceLocal()
                .multiply(BigDecimal.valueOf(p.qtyAfter()))
                .multiply(p.order().getFxRate())
                .divide(BigDecimal.valueOf(totalAssetKrw), 6, RoundingMode.HALF_UP)
                .multiply(HUNDRED);
    }

    // ── 응답 조립 ──────────────────────────────────────────────────

    private OrderResultResponse built(OrderPlacement.Placed p, CutInRule cutIn) {
        Order o = p.order();
        boolean us = "USD".equals(p.company().getCurrency());
        return new OrderResultResponse(
                o.getId(),
                o.getExecutedAt(),
                CompanyRef.of(p.company()),
                o.getSide(),
                o.getQty(),
                o.getPriceLocal(),
                p.cost().amountKrw(),
                feeLines(o.getSide(), us, p.cost().feeKrw(), p.cost().taxKrw()),
                p.cost().feeKrw(),
                p.cost().taxKrw(),
                p.cost().settleKrw(),
                p.cashAfterKrw(),
                p.fx(),
                p.qtyBefore(),
                p.qtyAfter(),
                Saw.of(o),
                cutIn == null ? null : new OrderResultResponse.CutIn(cutIn.imageKey()));
    }

    /**
     * 재도착({@code 200}) — 이미 체결된 주문에서 결과를 되짚는다. {@code qtyBefore}는 현재 포지션에서
     * 역산한 근사값이다(그 사이 다른 체결이 있었으면 정확하지 않다 — R-02 허용 범위).
     */
    private OrderResultResponse replay(Order o) {
        Company company = companyRepository.findById(o.getCompanyId())
                .orElseThrow(() -> new CustomError(ErrorCode.NOT_FOUND, "종목을 찾을 수 없습니다"));
        Wallet wallet = walletRepository.findById(o.getWalletId())
                .orElseThrow(() -> new CustomError(ErrorCode.NOT_FOUND, "지갑을 찾을 수 없습니다"));
        boolean us = "USD".equals(company.getCurrency());
        boolean sell = "sell".equals(o.getSide());

        int qtyAfter = positionRepository.findByWalletIdAndCompanyId(o.getWalletId(), o.getCompanyId())
                .map(Position::getQty)
                .orElse(0);
        int qtyBefore = sell ? qtyAfter + o.getQty() : qtyAfter - o.getQty();
        long settleKrw = sell
                ? o.getAmountKrw() - o.getFeeKrw() - o.getTaxKrw()
                : o.getAmountKrw() + o.getFeeKrw();
        FxQuote fx = us ? new FxQuote(o.getFxRate(), o.getExecutedAt(), false) : null;

        return new OrderResultResponse(
                o.getId(), o.getExecutedAt(), CompanyRef.of(company), o.getSide(), o.getQty(),
                o.getPriceLocal(), o.getAmountKrw(),
                feeLines(o.getSide(), us, o.getFeeKrw(), o.getTaxKrw()),
                o.getFeeKrw(), o.getTaxKrw(), settleKrw, wallet.getCashKrw(), fx, qtyBefore, qtyAfter,
                Saw.of(o), null);
    }

    // ── helpers ───────────────────────────────────────────────────

    /**
     * 매도 사전 검증 — 보유 수량 부족 시 {@code 409 INSUFFICIENT_QTY}(FR-014). preview·확정 양쪽에서 재검사.
     * 반환한 포지션의 평단·평균 체결 환율은 미국 매도 양도차익 계산에 쓴다(T061).
     */
    private Position requireHoldingAtLeast(long walletId, long companyId, int qty) {
        Position position = positionRepository.findByWalletIdAndCompanyId(walletId, companyId)
                .orElseThrow(() -> new CustomError(ErrorCode.INSUFFICIENT_QTY));
        if (position.getQty() < qty) {
            throw new CustomError(ErrorCode.INSUFFICIENT_QTY);
        }
        return position;
    }

    private Company company(long companyId) {
        return companyRepository.findById(companyId)
                .orElseThrow(() -> new CustomError(ErrorCode.NOT_FOUND, "종목을 찾을 수 없습니다"));
    }

    private Wallet wallet(PenguinPrincipal principal) {
        return walletRepository.findByUserIdAndKind(principal.userId(), Wallet.KIND_LIVE)
                .orElseThrow(() -> new CustomError(ErrorCode.NOT_FOUND, "지갑을 찾을 수 없습니다"));
    }

    /**
     * 비용 줄(SC-011) — 매수: 위탁수수료 1줄. 매도: 위탁수수료 + 국내 증권거래세 / 미국 SEC 수수료 2줄.
     * 라벨 정교화·미국 매도 양도소득세 블록은 US5(T061).
     *
     * <p>{@code public}인 것은 009 세션 주문({@code replay/ReplayOrderService})이 같은 줄을 만들기
     * 때문이다 — 라벨 문구가 두 벌이면 같은 요율이 화면에 다르게 적힌다.
     */
    public static List<FeeLine> feeLines(String side, boolean us, long feeKrw, long taxKrw) {
        List<FeeLine> lines = new ArrayList<>();
        BigDecimal commission = us ? TradingCostRates.US_COMMISSION : TradingCostRates.KR_COMMISSION;
        lines.add(new FeeLine("commission", "위탁수수료 " + pct(commission), feeKrw));
        if ("sell".equals(side)) {
            lines.add(us
                    ? new FeeLine("secFee", "SEC 수수료 " + pct(TradingCostRates.US_SEC_FEE), taxKrw)
                    : new FeeLine("transferTax", "증권거래세 " + pct(TradingCostRates.KR_TRANSFER_TAX), taxKrw));
        }
        return lines;
    }

    private static String pct(BigDecimal rate) {
        return rate.multiply(BigDecimal.valueOf(100)).stripTrailingZeros().toPlainString() + "%";
    }
}
