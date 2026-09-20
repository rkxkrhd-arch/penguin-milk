package com.penguinmilk.backend.replay;

import com.penguinmilk.backend.company.Company;
import com.penguinmilk.backend.company.CompanyRepository;
import com.penguinmilk.backend.fx.FxGate;
import com.penguinmilk.backend.fx.FxQuote;
import com.penguinmilk.backend.order.dto.CompanyRef;
import com.penguinmilk.backend.replay.calc.WeekTime;
import com.penguinmilk.backend.replay.dto.ReplayPortfolio;
import com.penguinmilk.backend.wallet.Position;
import com.penguinmilk.backend.wallet.PositionRepository;
import com.penguinmilk.backend.wallet.Wallet;
import com.penguinmilk.backend.wallet.WalletRepository;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.springframework.lang.Nullable;
import org.springframework.stereotype.Service;

/**
 * 세션 평가 — <b>주차 종가 × 주차 환율</b>(009 FR-033 ④ · FR-037 · FR-039 · S54·S55).
 *
 * <p>1차 총 평가자산 함수를 부르지 않는다. 그 함수는 안에서 현재가와 현재 환율을 읽으므로 세션이 부르면
 * 2020년 주차의 지갑이 오늘 값으로 평가된다. 여기서는 종가를 {@link ReplayQueryRepository}에서, 환율을
 * {@code getUsdKrwRate(주차 종료일)}에서만 받는다 — 이 파일에 시계·현재가·무인자 환율이 없는 것을
 * {@code ReplaySourceScanTest}가 본다.
 *
 * <p>산식과 반올림은 1차와 같다: 원 단위 반올림은 합산 뒤 한 번(Money 규약), 비율은 2자리.
 */
@Service
public class ReplayValuationService {

    private static final String USD = "USD";
    private static final BigDecimal HUNDRED = BigDecimal.valueOf(100);
    private static final BigDecimal ZERO_PCT = BigDecimal.ZERO.setScale(2);

    private final WalletRepository wallets;
    private final PositionRepository positions;
    private final CompanyRepository companies;
    private final ReplayQueryRepository queries;
    private final FxGate fxGate;
    private final ReplayGate gate;

    public ReplayValuationService(WalletRepository wallets, PositionRepository positions,
            CompanyRepository companies, ReplayQueryRepository queries, FxGate fxGate, ReplayGate gate) {
        this.wallets = wallets;
        this.positions = positions;
        this.companies = companies;
        this.queries = queries;
        this.fxGate = fxGate;
        this.gate = gate;
    }

    /**
     * 지금 지갑(현금 + 포지션 표)을 커서 종료일 기준으로 평가한다.
     *
     * @param prevTotalAssetKrw 직전 주차 총 평가자산(첫 주차면 시드) — 변화 표시에 쓴다. 호출자가
     *                          {@link #totalAt}로 구해 넘긴다
     */
    public ReplayPortfolio valuate(AsOfCursor cursor, long seedKrw, @Nullable Long prevTotalAssetKrw) {
        Wallet wallet = wallets.findById(cursor.walletId())
                .orElseThrow(() -> new IllegalStateException("회차 지갑이 없다: " + cursor.walletId()));
        List<Position> held = positions.findByWalletId(cursor.walletId());
        Map<Long, Company> companyById = companiesOf(held.stream().map(Position::getCompanyId).toList());

        // 환율은 미국 종목을 실제로 들고 있을 때만 — 국내만이면 환율과 무관해야 한다(1차와 같은 규칙).
        boolean holdsUsd = held.stream().anyMatch(p -> USD.equals(companyById.get(p.getCompanyId()).getCurrency()));
        FxQuote fx = holdsUsd ? fxAt(cursor, cursor.weekEndOn()) : null;
        Map<Long, ReplayQueryRepository.CloseRow> closes = closesAt(cursor, cursor.weekEndOn(),
                held.stream().map(Position::getCompanyId).toList());

        BigDecimal marketSum = BigDecimal.ZERO;
        List<Row> rows = new ArrayList<>();
        for (Position p : held) {
            Company company = companyById.get(p.getCompanyId());
            ReplayQueryRepository.CloseRow close = closes.get(p.getCompanyId());
            if (close == null) {
                // 커서 이하에 일봉이 하나도 없는 종목 — 값을 지어내지 않고 이 줄은 뺀다. 총액도 그만큼 빠진다.
                continue;
            }
            gate.check(cursor, close.getTradeDate(), "position.tradeDate");
            BigDecimal rate = USD.equals(company.getCurrency()) ? fx.rate() : BigDecimal.ONE;
            BigDecimal qty = BigDecimal.valueOf(p.getQty());
            BigDecimal market = close.getCloseLocal().multiply(qty).multiply(rate);
            BigDecimal cost = p.getAvgPriceLocal().multiply(qty).multiply(p.getAvgFxRate());
            marketSum = marketSum.add(market);
            rows.add(new Row(company, p, close.getCloseLocal(), market, cost));
        }

        long stockKrw = krw(marketSum);
        long cashKrw = wallet.getCashKrw();
        long total = cashKrw + stockKrw;
        Long change = prevTotalAssetKrw == null ? null : total - prevTotalAssetKrw;
        BigDecimal changePct = prevTotalAssetKrw == null || prevTotalAssetKrw == 0
                ? null
                : pct(change, prevTotalAssetKrw);

        return new ReplayPortfolio(total, cashKrw, stockKrw, prevTotalAssetKrw, change, changePct, seedKrw, fx,
                rows.stream().map(r -> r.toView(total)).toList());
    }

    /**
     * 임의 보유 상태를 {@code onOrBefore} 기준으로 평가한 총액 — 직전 주차 총액과 채점표의 주차 시계열이
     * 쓴다. 보유 상태는 {@code RunLedger}가 주문을 다시 돌려 만든 것이고, 종가·환율은 그 날짜 이하다.
     * {@code onOrBefore}가 커서를 넘으면 조회가 커서에서 잘리므로 미래 값이 나올 수 없다.
     */
    public long totalAt(AsOfCursor cursor, LocalDate onOrBefore, long cashKrw, Map<Long, Integer> qtyByCompany) {
        if (qtyByCompany.isEmpty()) {
            return cashKrw;
        }
        Map<Long, Company> companyById = companiesOf(qtyByCompany.keySet());
        boolean holdsUsd = qtyByCompany.keySet().stream()
                .anyMatch(id -> USD.equals(companyById.get(id).getCurrency()));
        FxQuote fx = holdsUsd ? fxAt(cursor, onOrBefore) : null;
        Map<Long, ReplayQueryRepository.CloseRow> closes = closesAt(cursor, onOrBefore, qtyByCompany.keySet());

        BigDecimal marketSum = BigDecimal.ZERO;
        for (Map.Entry<Long, Integer> e : qtyByCompany.entrySet()) {
            ReplayQueryRepository.CloseRow close = closes.get(e.getKey());
            if (close == null) {
                continue;
            }
            BigDecimal rate = USD.equals(companyById.get(e.getKey()).getCurrency()) ? fx.rate() : BigDecimal.ONE;
            marketSum = marketSum.add(close.getCloseLocal().multiply(BigDecimal.valueOf(e.getValue())).multiply(rate));
        }
        return cashKrw + krw(marketSum);
    }

    /** 종목별 평가액(원) — 기여도의 둘째 인자. 종가가 없는 종목은 빠진다. */
    public Map<Long, Long> valueByCompany(AsOfCursor cursor, LocalDate onOrBefore, Map<Long, Integer> qtyByCompany,
            @Nullable FxQuote fx) {
        Map<Long, Long> value = new HashMap<>();
        if (qtyByCompany.isEmpty()) {
            return value;
        }
        Map<Long, Company> companyById = companiesOf(qtyByCompany.keySet());
        Map<Long, ReplayQueryRepository.CloseRow> closes = closesAt(cursor, onOrBefore, qtyByCompany.keySet());
        for (Map.Entry<Long, Integer> e : qtyByCompany.entrySet()) {
            ReplayQueryRepository.CloseRow close = closes.get(e.getKey());
            if (close == null) {
                continue;
            }
            boolean us = USD.equals(companyById.get(e.getKey()).getCurrency());
            BigDecimal rate = us ? fx.rate() : BigDecimal.ONE;
            value.put(e.getKey(), krw(close.getCloseLocal().multiply(BigDecimal.valueOf(e.getValue())).multiply(rate)));
        }
        return value;
    }

    /** 그 날짜 이하의 최신 고시 — 게이트를 거친 값. {@code null}이 아닌 시각은 커서와 한 번 더 대본다. */
    public FxQuote fxAt(AsOfCursor cursor, LocalDate onOrBefore) {
        FxQuote fx = fxGate.getUsdKrwRate(WeekTime.fxAsOf(onOrBefore));
        gate.check(cursor, fx.asOf(), "fx.asOf");
        return fx;
    }

    /** 종목별 마지막 종가. 빈 목록이면 조회하지 않는다({@code in ()}은 SQL 오류). */
    public Map<Long, ReplayQueryRepository.CloseRow> closesAt(AsOfCursor cursor, LocalDate onOrBefore,
            java.util.Collection<Long> companyIds) {
        Map<Long, ReplayQueryRepository.CloseRow> byId = new HashMap<>();
        if (companyIds.isEmpty()) {
            return byId;
        }
        for (ReplayQueryRepository.CloseRow row : queries.findLastCloses(cursor, onOrBefore, companyIds)) {
            gate.check(cursor, row.getTradeDate(), "close.tradeDate");
            byId.put(row.getCompanyId(), row);
        }
        return byId;
    }

    public Map<Long, Company> companiesOf(java.util.Collection<Long> ids) {
        Map<Long, Company> byId = new HashMap<>();
        if (!ids.isEmpty()) {
            companies.findAllById(ids).forEach(c -> byId.put(c.getId(), c));
        }
        return byId;
    }

    static long krw(BigDecimal amount) {
        return amount.setScale(0, RoundingMode.HALF_UP).longValueExact();
    }

    static BigDecimal pct(long part, long whole) {
        if (whole == 0) {
            return ZERO_PCT;
        }
        return BigDecimal.valueOf(part).multiply(HUNDRED).divide(BigDecimal.valueOf(whole), 2, RoundingMode.HALF_UP);
    }

    /** 포지션 한 줄의 중간 계산 — 비중은 총자산이 확정된 뒤에야 나온다. */
    private record Row(Company company, Position position, BigDecimal closeLocal, BigDecimal market, BigDecimal cost) {

        ReplayPortfolio.PositionView toView(long totalAssetKrw) {
            long valueKrw = krw(market);
            long pnlKrw = krw(market.subtract(cost));
            return new ReplayPortfolio.PositionView(CompanyRef.of(company), position.getQty(),
                    position.getAvgPriceLocal(), position.getAvgFxRate(), closeLocal, valueKrw, pnlKrw,
                    pct(pnlKrw, krw(cost)), pct(valueKrw, totalAssetKrw));
        }
    }
}
