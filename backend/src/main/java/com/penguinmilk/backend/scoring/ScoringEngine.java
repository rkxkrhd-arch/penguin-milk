package com.penguinmilk.backend.scoring;

import com.penguinmilk.backend.company.Company;
import com.penguinmilk.backend.company.CompanyRepository;
import com.penguinmilk.backend.company.DailyPrice;
import com.penguinmilk.backend.company.DailyPriceId;
import com.penguinmilk.backend.company.DailyPriceRepository;
import com.penguinmilk.backend.market.MarketCalendar;
import com.penguinmilk.backend.market.MarketCalendarRepository;
import com.penguinmilk.backend.wallet.Order;
import com.penguinmilk.backend.wallet.OrderRepository;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * T+1 채점 (FR-018·019, R-05).
 *
 * <p><b>"과정을 채점받는다"의 채점이 이것이다.</b> 체결 다음 거래일 종가로 그 주문이 좋았는지를
 * 매긴다 — 매수는 올랐으면 잘한 것, 매도는 내렸으면 잘한 것이다. 수익률과 달리 <b>한 주문
 * 한 판정</b>이라, 운으로 번 사람과 근거를 확인하고 산 사람을 구분하는 축이 된다.
 *
 * <p><b>Redis도 이벤트도 쓰지 않는다.</b> 입력은 {@code orders}와 {@code daily_price},
 * {@code market_calendar} 세 테이블뿐이다. 현재가(Redis)로 채점하면 재실행할 때마다 값이 바뀌어
 * "채점"이 아니게 된다 — 종가는 확정값이고 그래서 멱등할 수 있다.
 *
 * <p><b>종가가 없으면 건너뛴다.</b> T+1이 아직 오지 않았거나 007 수집기가 그 날 일봉을 아직
 * 넣지 않은 상태다. 0%로 채점해 버리면 나중에 종가가 들어와도 고칠 수 없다 —
 * {@code scored_at IS NULL}로 남겨 두면 다음 폴링이 줍는다.
 *
 * <p><b>트리거와 분리돼 있다</b>(헌법 VI). {@code @Scheduled}는 {@link T1ScoringTrigger}가 갖고,
 * 여기는 불려서 일하는 함수다 — 테스트가 스케줄러 없이 {@link #scoreT1()}을 직접 부른다.
 */
@Service
public class ScoringEngine {

    private static final Logger log = LoggerFactory.getLogger(ScoringEngine.class);

    /** {@code orders.score_return NUMERIC(9,6)}에 그대로 들어가는 소수 자리. */
    private static final int RETURN_SCALE = 6;

    private static final String SELL = "sell";

    /** {@code MarketHours}와 <b>같은 매핑</b>이어야 한다 — 한 시장의 "그 날"이 두 곳에서 달라지면 안 된다. */
    private static final Map<String, ZoneId> ZONES = Map.of(
            "KR", ZoneId.of("Asia/Seoul"),
            "US", ZoneId.of("America/New_York"));

    private final OrderRepository orderRepository;
    private final CompanyRepository companyRepository;
    private final DailyPriceRepository dailyPriceRepository;
    private final MarketCalendarRepository marketCalendarRepository;

    public ScoringEngine(OrderRepository orderRepository, CompanyRepository companyRepository,
            DailyPriceRepository dailyPriceRepository, MarketCalendarRepository marketCalendarRepository) {
        this.orderRepository = orderRepository;
        this.companyRepository = companyRepository;
        this.dailyPriceRepository = dailyPriceRepository;
        this.marketCalendarRepository = marketCalendarRepository;
    }

    // ── 순수 함수 ──────────────────────────────────────────────────

    /**
     * T+1 성과율(소수) — 매수 {@code (종가 − 체결가) ÷ 체결가}, <b>매도는 부호 반대</b>.
     *
     * <p>매도의 부호를 뒤집는 것이 이 함수의 요점이다. 팔고 나서 내렸으면 잘 판 것이므로 양수여야
     * 한다. 뒤집지 않으면 "손실을 피한 매도"가 마이너스로 기록되고 성적표가 거짓말을 한다.
     *
     * @param side  {@code buy} 또는 {@code sell}
     * @param price 체결가(종목 통화)
     * @param close T+1 종가(같은 통화). 환율은 개입하지 않는다 — 같은 통화끼리의 비율이다
     */
    public static BigDecimal t1Return(String side, BigDecimal price, BigDecimal close) {
        BigDecimal change = close.subtract(price).divide(price, RETURN_SCALE, RoundingMode.HALF_UP);
        return SELL.equals(side) ? change.negate() : change;
    }

    /**
     * 체결 시각이 <b>그 시장에서 며칠</b>인가.
     *
     * <p>서버 시각이나 UTC로 자르면 미국 장에서 어긋난다: 한국 시간 9월 9일 오전 5시에 체결된
     * 미국 주문은 뉴욕에서 9월 8일 오후 4시다. 그 주문의 T+1은 9월 9일이 아니라 9월 10일에서
     * 시작해야 한다. 시장의 날짜는 시장의 시간대로만 정의된다.
     */
    public static LocalDate marketDate(String market, OffsetDateTime executedAt) {
        ZoneId zone = ZONES.get(market);
        if (zone == null) {
            // 계약의 Market enum은 KR·US뿐이다. 새 시장이 생기면 여기 매핑을 먼저 늘려야 한다.
            throw new IllegalArgumentException("시간대를 모르는 시장: " + market);
        }
        return executedAt.atZoneSameInstant(zone).toLocalDate();
    }

    // ── 조회가 필요한 판정 ────────────────────────────────────────

    /**
     * 체결일 <b>다음</b> 거래일. 주말·공휴일은 캘린더가 건너뛴다(Edge "공휴일").
     *
     * <p>추석 연휴 직전(2026-09-23) 체결의 T+1은 09-24가 아니라 09-28이다. 이 판단을
     * 날짜 계산으로 흉내 내지 않고 {@code market_calendar}에 묻는다 — 공휴일은 나라 사정이라
     * 규칙으로 유도할 수 없고, 007 수집기가 실데이터로 채우는 표가 이미 있다.
     *
     * @return 캘린더에 그 이후 거래일이 없으면(연말 끝) {@code empty} — 다음 해 표가 들어오면 채점된다
     */
    public Optional<LocalDate> nextTradingDay(String market, LocalDate executedOn) {
        return marketCalendarRepository
                .findFirstByMarketAndCalDateGreaterThanEqualAndTradingDayTrueOrderByCalDateAsc(
                        market, executedOn.plusDays(1))
                .map(MarketCalendar::getCalDate);
    }

    /**
     * 미채점 주문을 훑어 T+1 종가가 확정된 것만 채점한다.
     *
     * <p><b>멱등하다.</b> 쓰기가 {@code where scored_at is null}을 달고 있어 재실행·두 인스턴스
     * 동시 실행에서도 한 번만 써진다. 그래서 폴링 주기를 짧게 잡아도 안전하다.
     *
     * @return 이번 실행에서 채점된 건수
     */
    @Transactional
    public int scoreT1() {
        // live 지갑 주문만 훑는다(009 FR-024). 플레이 주문은 2020년에 체결됐고 그 T+1 종가가
        // 이미 있으므로, 조건이 없으면 여기서 오늘 채점되어 성적표에 섞인다.
        List<Order> unscored = orderRepository.findUnscoredLive();
        if (unscored.isEmpty()) {
            return 0;
        }

        Map<Long, Company> companies = new HashMap<>();
        companyRepository.findAllById(unscored.stream().map(Order::getCompanyId).toList())
                .forEach(company -> companies.put(company.getId(), company));

        int scored = 0;
        int waiting = 0;
        for (Order order : unscored) {
            Company company = companies.get(order.getCompanyId());
            if (company == null) {
                // 종목이 사라지는 경로는 없다(company는 목 48종목 고정). 방어적으로 건너뛴다.
                log.warn("채점 건너뜀 — 종목 없음: orderId={} companyId={}", order.getId(), order.getCompanyId());
                continue;
            }

            Optional<BigDecimal> close = t1Close(company, order.getExecutedAt());
            if (close.isEmpty()) {
                waiting++;
                continue;
            }

            scored += orderRepository.scoreT1(order.getId(), close.get(),
                    t1Return(order.getSide(), order.getPriceLocal(), close.get()));
        }

        if (scored > 0 || waiting > 0) {
            log.info("T+1 채점: {}건 채점, {}건 종가 대기(미채점 {}건 중)", scored, waiting, unscored.size());
        }
        return scored;
    }

    /** T+1 거래일의 종가. 거래일이나 일봉이 아직 없으면 {@code empty}. */
    private Optional<BigDecimal> t1Close(Company company, OffsetDateTime executedAt) {
        return nextTradingDay(company.getMarket(), marketDate(company.getMarket(), executedAt))
                .flatMap(t1 -> dailyPriceRepository.findById(new DailyPriceId(company.getId(), t1)))
                .map(DailyPrice::getCloseLocal);
    }
}
