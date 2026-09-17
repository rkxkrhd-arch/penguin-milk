package com.penguinmilk.backend.order;

import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import com.penguinmilk.backend.company.Company;
import com.penguinmilk.backend.company.CompanyRepository;
import com.penguinmilk.backend.company.MetricRepository;
import com.penguinmilk.backend.fx.FxGate;
import com.penguinmilk.backend.fx.FxQuote;
import com.penguinmilk.backend.order.dto.ConfirmRequest;
import com.penguinmilk.backend.order.dto.Saw;
import com.penguinmilk.backend.quote.QuoteService;
import com.penguinmilk.backend.wallet.Order;
import com.penguinmilk.backend.wallet.OrderRepository;
import com.penguinmilk.backend.wallet.Position;
import com.penguinmilk.backend.wallet.PositionRepository;
import com.penguinmilk.backend.wallet.Wallet;
import com.penguinmilk.backend.wallet.WalletRepository;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.OffsetDateTime;
import org.springframework.lang.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * 체결의 원자 코어(FR-002·006·007·008, research.md R-03). 하나의 {@link Transactional}에서
 * 지갑 행 잠금 → 확정 시점 재검사 → 비용 계산 → {@code wallet}·{@code position}·{@code orders} 갱신.
 *
 * <p><b>둘로 나뉘어 있다</b>(009 FR-030·039 · plan-serving S5). {@link #execute}는 <b>실시간</b>
 * 경로다 — live 지갑을 잠그고 장 개폐를 보고 현재가·현재 환율·서버 시각을 구한다. 그 셋을
 * {@link Fill}에 담아 {@link #settle}에 넘기면, 거기서부터는 값이 어디서 왔는지 모른다.
 * 리플레이 세션은 같은 {@link #settle}에 <b>주차 종가·주차 환율·주차 종료일</b>을 넘긴다
 * ({@code replay/ReplayOrderService}). 수수료·세금·평단 갱신이 두 벌이 되지 않는 것이 이 구조의
 * 목적이다(헌법 IX) — 돈 계산은 {@link #settle} 한 곳에서만 돈다.
 *
 * <p>멱등·이벤트 발행·응답 조립은 {@link OrderService}가 트랜잭션 <b>밖</b>에서 감싼다 —
 * {@code client_order_id} UNIQUE 경합({@code DataIntegrityViolationException})은 여기서 flush 시 나고
 * 트랜잭션이 롤백된 뒤 {@code OrderService}가 잡는다.
 *
 * <p>매수·매도 모두(US1·US4). 매도는 {@code wallet.applySell} · {@code position.reduce}(전량 매도 시 행 삭제 —
 * {@code reduce()}로 {@code qty=0}을 만들면 {@code CHECK (qty > 0)}에 걸리므로 삭제로 대신한다) ·
 * {@code orders.tax_krw}(증권거래세/SEC) 저장 · 보유 부족 시 {@code 409 INSUFFICIENT_QTY}.
 */
@Service
public class OrderPlacement {

    private final WalletRepository walletRepository;
    private final PositionRepository positionRepository;
    private final OrderRepository orderRepository;
    private final CompanyRepository companyRepository;
    private final MetricRepository metricRepository;
    private final QuoteService quoteService;
    private final FxGate fxGate;
    private final MarketHours marketHours;
    private final Clock clock;

    public OrderPlacement(WalletRepository walletRepository, PositionRepository positionRepository,
            OrderRepository orderRepository, CompanyRepository companyRepository,
            MetricRepository metricRepository, QuoteService quoteService,
            FxGate fxGate, MarketHours marketHours, Clock clock) {
        this.walletRepository = walletRepository;
        this.positionRepository = positionRepository;
        this.orderRepository = orderRepository;
        this.companyRepository = companyRepository;
        this.metricRepository = metricRepository;
        this.quoteService = quoteService;
        this.fxGate = fxGate;
        this.marketHours = marketHours;
        this.clock = clock;
    }

    /**
     * 체결 1건의 결과 — 응답 조립에 필요한 값 모두. {@code fx}는 국내면 {@code null}.
     *
     * @param avgPriceLocalBefore 체결 <b>직전</b> 포지션 평단(신규 매수면 {@code null}).
     *                            컷인 ④ 익절률 판정에 쓴다(T065) — 전량 매도로 행이 사라져도 값이 남게.
     */
    public record Placed(Order order, Company company, int qtyBefore, int qtyAfter, long cashAfterKrw,
            FxQuote fx, TradingCost.Result cost, BigDecimal avgPriceLocalBefore) {
    }

    /**
     * 체결 입력 셋 — <b>가격·환율·시각</b>은 호출자가 정한다(009 FR-030 · FR-039 · S5).
     *
     * <p>실시간은 현재가·현재 환율·서버 시각이고, 세션은 그 주차의 종가·그 주차 시점 환율·주차
     * 종료일이다. 셋을 따로 인자로 두면 하나를 빼먹은 호출이 조용히 오늘 값을 쓰게 되므로 한
     * 덩어리로 받는다.
     *
     * @param fx        미국 종목이면 게이트가 준 값, 국내면 {@code null}. 환산율은 {@link #fxRate()}
     * @param executedAt 체결 시각. {@code orders.executed_at}에 그대로 박힌다
     * @param metricPer 체결 시점 PER — 실시간은 {@code financial_snapshot}, 세션은 주차 재무. 자료가 없으면 {@code null}
     * @param metricPbr 체결 시점 PBR. {@code metricPer}와 같은 규약
     * @param replayWeek 세션이면 어느 주차의 매매인가(009 FR-047). 실시간은 {@code null}
     * @param afterHours 실시간 지갑의 주문이 <b>시장 마감 중</b>에 났는가(003 FR-032). 그때 가격은
     *                   현재가가 아니라 그 시장의 마지막 종가다. 세션은 언제나 {@code false} —
     *                   과거를 사는 지갑에는 장 개폐라는 개념이 없다
     */
    public record Fill(BigDecimal priceLocal, @Nullable FxQuote fx, OffsetDateTime executedAt,
            @Nullable BigDecimal metricPer, @Nullable BigDecimal metricPbr, @Nullable Integer replayWeek,
            boolean afterHours) {

        /** 장중 체결 — 주차가 없고 마감 중도 아니다. 가격은 현재가다. */
        public static Fill live(BigDecimal priceLocal, @Nullable FxQuote fx, OffsetDateTime executedAt,
                @Nullable BigDecimal metricPer, @Nullable BigDecimal metricPbr) {
            return new Fill(priceLocal, fx, executedAt, metricPer, metricPbr, null, false);
        }

        /**
         * 마감 중 체결 — 가격은 그 시장의 <b>마지막 종가</b>다 (003 FR-031).
         *
         * <p><b>{@link #live}와 받는 것이 같은데도 팩토리를 가른 이유</b>는 호출부에서 둘이 눈에
         * 보이게 하려는 것이다. 불리언 인자 하나로 갈랐다면 호출부가 {@code Fill.live(price, fx,
         * now, per, pbr, true)}가 되어, 그 {@code true}가 무엇을 뜻하는지 읽는 사람이 이 파일까지
         * 와야 알 수 있다. 값이 어디서 왔는지가 체결의 뜻을 바꾸는 자리라 이름으로 남긴다.
         *
         * <p>가격의 출처는 {@link #live}와 <b>같은 현재가 계약</b>이다(FR-031) — 마감 후에도 원천이
         * 마지막 체결가를 유지하므로 그 값이 곧 종가다. 종가 전용 조회 경로를 따로 두지 않는다.
         */
        public static Fill afterHours(BigDecimal closeLocal, @Nullable FxQuote fx, OffsetDateTime executedAt,
                @Nullable BigDecimal metricPer, @Nullable BigDecimal metricPbr) {
            return new Fill(closeLocal, fx, executedAt, metricPer, metricPbr, null, true);
        }

        /**
         * 세션 체결 — 그 주차의 종가·그 시점 환율·주차 종료일 (009 FR-030 · FR-047).
         *
         * <p>주차 종가로 체결하는 것은 {@link #afterHours}와 같아 보이지만 {@code afterHours}는
         * {@code false}다. 그 값은 <b>실시간 지갑의 주문이 실제 시장의 마감 중에 났는가</b>를 뜻하고,
         * 과거를 사는 지갑에는 장 개폐라는 개념이 없다.
         */
        public static Fill replay(BigDecimal closeLocal, @Nullable FxQuote fx, OffsetDateTime executedAt,
                @Nullable BigDecimal metricPer, @Nullable BigDecimal metricPbr, Integer replayWeek) {
            return new Fill(closeLocal, fx, executedAt, metricPer, metricPbr, replayWeek, false);
        }

        /** 국내는 1. 이 값이 {@code orders.fx_rate}와 {@code position.avg_fx_rate}에 들어간다. */
        public BigDecimal fxRate() {
            return fx == null ? BigDecimal.ONE : fx.rate();
        }
    }

    /**
     * 실시간 체결 — live 지갑을 잠그고 <b>지금</b> 값 셋을 모아 {@link #settle}에 넘긴다.
     */
    @Transactional
    public Placed execute(ConfirmRequest req, long userId) {
        Wallet wallet = walletRepository.findForUpdateByUserIdAndKind(userId, Wallet.KIND_LIVE)
                .orElseThrow(() -> new CustomError(ErrorCode.NOT_FOUND, "지갑을 찾을 수 없습니다"));
        Company company = companyRepository.findById(req.companyId())
                .orElseThrow(() -> new CustomError(ErrorCode.NOT_FOUND, "종목을 찾을 수 없습니다"));
        boolean us = "USD".equals(company.getCurrency());

        /*
         * 확정 시점 재검사 — 확인 다이얼로그 사이 값이 바뀌었을 수 있다(R-03).
         *
         * **마감은 더 이상 거부 사유가 아니다**(003 FR-002·004, 2026-09-17 개정). 여기서 하는 일은
         * 체결 기준값을 고르는 것뿐이다 — 장중이면 현재가, 마감 중이면 그 시장의 마지막 종가다.
         * 다이얼로그를 15:29:50에 열어 15:30:05에 확정하면 종가 체결이 되고, 결과 다이얼로그가
         * 그 값을 보여 준다(spec Edge Case).
         */
        boolean open = marketHours.isOpen(company.getMarket());
        QuoteService.Quote quote = quoteService.getQuote(company); // 실패 시 503 QUOTE_UNAVAILABLE
        FxQuote fx = us ? fxGate.getUsdKrwRate() : null;           // 성공값 전무면 503 FX_UNAVAILABLE

        /*
         * 체결 시점 지표 (FR-030, V5). `financial_snapshot`은 `company_id`가 PK라 조회 한 번이고,
         * **같은 트랜잭션 안에서 읽는다** — 밖에서 읽으면 그 사이 새벽 정규화가 덮어써 체결에
         * 실린 수와 저장된 수가 갈릴 수 있다.
         *
         * 행이 없는 종목은 자료가 없는 것이다. 0으로 채우지 않는다(헌법 II).
         */
        MetricRepository.SnapshotRow metrics = metricRepository.findSnapshot(company.getId());

        // 시각은 주입 시계에서 읽는다 — 장 개폐 판정(MarketHours)과 같은 시계여야 "장중 체결"이 성립한다.
        BigDecimal per = metrics == null ? null : metrics.getPer();
        BigDecimal pbr = metrics == null ? null : metrics.getPbr();
        OffsetDateTime now = OffsetDateTime.now(clock);
        Fill fill = open
                ? Fill.live(quote.price(), fx, now, per, pbr)
                : Fill.afterHours(quote.price(), fx, now, per, pbr);
        return settle(wallet, company, req, fill);
    }

    /**
     * 체결 코어 — <b>돈 계산은 여기 한 곳에서만 돈다</b>(헌법 IX). 지갑은 호출자가 잠근 것이고
     * 가격·환율·시각은 {@link Fill}이 준 것이다. 여기서는 현재가도 환율도 시계도 읽지 않는다.
     *
     * <p>{@code MANDATORY}인 것은 이 메서드가 지갑·포지션·주문 셋을 함께 바꾸기 때문이다 —
     * 호출자의 트랜잭션 없이 불리면 셋이 따로 커밋될 수 있으므로 시작조차 하지 않는다.
     * {@link #execute}는 같은 클래스 안이라 프록시를 거치지 않고 자기 트랜잭션 안에서 부른다.
     *
     * @param wallet  잠긴 지갑. 실시간은 live, 세션은 그 회차의 replay 지갑
     * @param company 종목. {@code req.companyId()}와 같은 종목이어야 한다
     * @param req     방향·수량·확인 정보·연 토픽·멱등 키
     * @param fill    체결가·환율·시각·체결 시점 지표
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public Placed settle(Wallet wallet, Company company, ConfirmRequest req, Fill fill) {
        boolean sell = "sell".equals(req.side()); // side는 @Pattern(buy|sell)이 이미 검증
        BigDecimal fxRate = fill.fxRate();

        TradingCost.Result cost = TradingCost.of(req.side(), company.getCurrency(), fill.priceLocal(), req.qty(), fxRate);

        Position position = positionRepository.findByWalletIdAndCompanyId(wallet.getId(), company.getId())
                .orElse(null);
        int qtyBefore = position == null ? 0 : position.getQty();
        // addBuy가 평단을 바꾸기 전에, 전량 매도로 행이 사라지기 전에 붙잡아 둔다(컷인 ④).
        BigDecimal avgPriceLocalBefore = position == null ? null : position.getAvgPriceLocal();
        int qtyAfter;

        if (sell) {
            // 확정 시점 보유 재검사(FR-014).
            if (position == null || position.getQty() < req.qty()) {
                throw new CustomError(ErrorCode.INSUFFICIENT_QTY);
            }
            wallet.applySell(cost.settleKrw()); // 총 입금액 = amount − fee − tax
            qtyAfter = qtyBefore - req.qty();
            if (qtyAfter == 0) {
                positionRepository.delete(position); // 전량 매도 — reduce()로 qty=0 만들면 CHECK 위반
            } else {
                position.reduce(req.qty()); // 평단·평균 환율 불변(R-08)
            }
        } else {
            // 잔고 차감 — settleKrw > 가용현금이면 Wallet.applyBuy가 INSUFFICIENT_CASH를 던진다(FR-006).
            wallet.applyBuy(cost.settleKrw());
            // 포지션 upsert (매수 위탁수수료 미포함 — Position.open/addBuy, FR-014).
            if (position == null) {
                positionRepository.save(
                        Position.open(wallet.getId(), company.getId(), req.qty(), fill.priceLocal(), fxRate));
            } else {
                position.addBuy(req.qty(), fill.priceLocal(), fxRate);
            }
            qtyAfter = qtyBefore + req.qty();
        }

        // 주문 기록 — saw_* 4컬럼과 연 토픽 id는 FR-007, 지표는 FR-030. 모두 확정 시점 값이다(T031).
        // saveAndFlush로 UNIQUE 경합을 여기서 감지.
        Saw saw = req.saw();
        Order order = orderRepository.saveAndFlush(Order.record(
                wallet.getUserId(), wallet.getId(), company.getId(), req.side(), req.qty(),
                fill.priceLocal(), fxRate, cost.amountKrw(), cost.feeKrw(), cost.taxKrw(),
                saw.news(), saw.chart(), saw.volume(), saw.fin(), req.sawNewsTopicIds(),
                fill.metricPer(), fill.metricPbr(),
                req.clientOrderId(), fill.executedAt(), fill.replayWeek(), fill.afterHours()));

        return new Placed(order, company, qtyBefore, qtyAfter, wallet.getCashKrw(), fill.fx(), cost,
                avgPriceLocalBefore);
    }
}
