package com.penguinmilk.backend.replay;

import com.penguinmilk.backend.common.config.Constants;
import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import com.penguinmilk.backend.company.Company;
import com.penguinmilk.backend.fx.FxQuote;
import com.penguinmilk.backend.order.dto.CompanyRef;
import com.penguinmilk.backend.replay.calc.Benchmark;
import com.penguinmilk.backend.replay.calc.ExcessReturn;
import com.penguinmilk.backend.replay.calc.FxEffect;
import com.penguinmilk.backend.replay.calc.RunLedger;
import com.penguinmilk.backend.replay.calc.WeekTime;
import com.penguinmilk.backend.replay.dto.ReplayScorecard;
import com.penguinmilk.backend.replay.dto.ScenarioPresetView;
import com.penguinmilk.backend.scoring.CheckRate;
import com.penguinmilk.backend.scoring.Scorecard;
import com.penguinmilk.backend.wallet.Order;
import com.penguinmilk.backend.wallet.Position;
import com.penguinmilk.backend.wallet.PositionRepository;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 회차 채점표(009 FR-043~FR-049-A · S77~S80).
 *
 * <p><b>저장하지 않고 읽을 때 계산한다.</b> 입력(주문·열람·종가·환율·지수)이 전부 append-only거나 과거 값이라
 * 언제 다시 계산해도 같은 답이고, 채점 결과 표를 두면 커서와 어긋날 자리가 하나 더 생긴다(헌법 V).
 * {@code skip}과 마지막 주차 전진이 같은 경로로 채점되는 것도 이 덕이다.
 *
 * <p>산식은 1차 것을 그대로 부른다 — 누적 수익률·MDD·기여도는 {@code Scorecard}, 확인율은 {@code CheckRate}.
 * 새로 쓴 것은 벤치마크·초과수익률·환율 효과 셋이고 전부 순수 함수다({@code replay/calc}). 진입점만 구간
 * 단위다(FR-045).
 *
 * <p>기준일은 <b>구간 끝</b>이다({@code ReplaySession.scoringCursor}) — {@code skip}도 "지금까지의 매매를
 * 구간 끝 종가로 평가"한다(FR-032).
 */
@Service
public class ReplayScoringService {

    private final ReplaySessionService sessions;
    private final ReplayQueryRepository queries;
    private final ReplayValuationService valuation;
    private final PositionRepository positions;

    public ReplayScoringService(ReplaySessionService sessions, ReplayQueryRepository queries,
            ReplayValuationService valuation, PositionRepository positions) {
        this.sessions = sessions;
        this.queries = queries;
        this.valuation = valuation;
        this.positions = positions;
    }

    @Transactional(readOnly = true)
    public ReplayScorecard scorecard(long userId, String runId) {
        ReplaySession session = sessions.findOwnedByRunId(userId, runId)
                .orElseThrow(() -> new CustomError(ErrorCode.NOT_FOUND, "회차를 찾을 수 없습니다",
                        Map.of("runId", runId)));
        if (!session.isEnded()) {
            throw ReplaySessionService.conflict("아직 진행 중인 회차입니다 · 채점은 종료 뒤에",
                    Map.of("sessionId", session.getId()));
        }
        ScenarioPreset preset = sessions.presetOf(session);
        AsOfCursor cursor = session.scoringCursor(preset);
        long seed = Constants.SEED_KRW;
        int weeksPlayed = session.getCurrentWeek();
        LocalDate endOn = preset.getEndOn();

        List<Order> orders = queries.findRunOrders(cursor);
        List<Position> held = positions.findByWalletId(cursor.walletId());
        Map<Long, Integer> heldQty = held.stream()
                .collect(Collectors.toMap(Position::getCompanyId, Position::getQty, Integer::sum));
        RunLedger.Snapshot finalLedger = RunLedger.upTo(orders, seed, session.getTotalWeeks());

        // 구간 끝 환율 — 미국 보유가 있을 때만 필요하다. 보유가 없으면 환율 효과도 0이다.
        FxQuote endFx = heldQty.isEmpty() ? null : valuation.fxAt(cursor, endOn);

        // 최종 평가자산 · 수익률
        long finalAsset = valuation.totalAt(cursor, endOn, finalLedger.cashKrw(), heldQty);
        BigDecimal returnPct = Scorecard.cumulativeReturnPct(finalAsset, seed);

        // 벤치마크 · 초과수익률 (FR-044)
        Benchmark.Result benchmark = benchmark(cursor, preset.getStartOn(), endOn);
        BigDecimal excess = ExcessReturn.of(returnPct, benchmark.spxReturnPct());

        // MDD — 주차 종가 평가값 시계열. skip이면 마지막 점은 구간 끝이다.
        List<Scorecard.Point> series = new ArrayList<>();
        for (int k = 1; k <= weeksPlayed; k++) {
            RunLedger.Snapshot then = RunLedger.upTo(orders, seed, k);
            LocalDate weekEnd = preset.weekEndOn(k);
            series.add(new Scorecard.Point(WeekTime.executedAt(weekEnd),
                    valuation.totalAt(cursor, weekEnd, then.cashKrw(), then.qtyByCompany())));
        }
        if (weeksPlayed < session.getTotalWeeks()) {
            series.add(new Scorecard.Point(WeekTime.executedAt(endOn), finalAsset));
        }
        BigDecimal mdd = Scorecard.mddPct(series);

        // 기여도 (FR-045 — 1차 Scorecard.contributions 그대로)
        Map<Long, Long> valueByCompany = valuation.valueByCompany(cursor, endOn, heldQty, endFx);
        List<Scorecard.Contribution> contributions = Scorecard.contributions(RunLedger.tradedByCompany(orders),
                valueByCompany, seed);

        // 환율 효과 (FR-045 정정 — 순수 함수)
        long fxEffect = 0L;
        if (endFx != null) {
            Map<Long, ReplayQueryRepository.CloseRow> closes = valuation.closesAt(cursor, endOn, heldQty.keySet());
            List<FxEffect.Leg> legs = held.stream()
                    .filter(p -> closes.containsKey(p.getCompanyId()))
                    .map(p -> new FxEffect.Leg(p.getQty(), closes.get(p.getCompanyId()).getCloseLocal(),
                            p.getAvgFxRate()))
                    .toList();
            fxEffect = FxEffect.krw(legs, endFx.rate());
        }

        // 확인율 (FR-046 — 1차 CheckRate 그대로)
        long sawSum = orders.stream()
                .mapToLong(o -> (o.isSawNews() ? 1 : 0) + (o.isSawChart() ? 1 : 0) + (o.isSawVolume() ? 1 : 0)
                        + (o.isSawFin() ? 1 : 0))
                .sum();
        BigDecimal checkRatePct = CheckRate.toPct(CheckRate.of(sawSum, orders.size()));

        // 종목 이름 — 기여도와 타임라인이 함께 쓴다.
        Map<Long, Company> companies = valuation.companiesOf(companyIds(orders, contributions));

        return new ReplayScorecard(session.getRunId(), ScenarioPresetView.of(preset), session.getStartedAt(),
                session.getEndedAt(), weeksPlayed, session.getTotalWeeks(), seed, finalAsset, returnPct,
                new ReplayScorecard.Benchmark(benchmark.spxReturnPct(), benchmark.cashReturnPct(),
                        benchmark.unavailableReason()),
                excess, mdd,
                contributions.stream()
                        .map(c -> new ReplayScorecard.Contribution(CompanyRef.of(companies.get(c.companyId())),
                                c.pctPoints()))
                        .toList(),
                fxEffect, checkRatePct, timeline(cursor, preset, weeksPlayed, orders, companies),
                Objects.requireNonNullElse(preset.getCommentary(), ""));
    }

    /** S&P500 구간 양끝 종가 — 시작일 이하 최신과 구간 끝 이하 최신. 같은 날이면 움직임이 없어 값이 없다. */
    private Benchmark.Result benchmark(AsOfCursor cursor, LocalDate startOn, LocalDate endOn) {
        var start = queries.findSpxCloseOnOrBefore(cursor, startOn);
        var end = queries.findSpxCloseOnOrBefore(cursor, endOn);
        if (start.isEmpty() || end.isEmpty()) {
            return Benchmark.unavailable("S&P500 지수 자료가 구간 양끝에 없습니다");
        }
        if (!start.get().getObsDate().isBefore(end.get().getObsDate())) {
            return Benchmark.unavailable("S&P500 지수 자료가 구간 안에 없습니다");
        }
        return Benchmark.of(start.get().getClose(), end.get().getClose());
    }

    /** 주차별 판단 이력(FR-047) — 열람은 {@code replay_week_view}, 매매는 {@code orders.replay_week}. */
    private List<ReplayScorecard.TimelineWeek> timeline(AsOfCursor cursor, ScenarioPreset preset, int weeksPlayed,
            List<Order> orders, Map<Long, Company> companies) {
        Map<Integer, List<ReplayQueryRepository.ViewRow>> viewsByWeek = queries.findRunViews(cursor).stream()
                .collect(Collectors.groupingBy(ReplayQueryRepository.ViewRow::getWeekNo));
        Map<Integer, List<Order>> ordersByWeek = orders.stream()
                .filter(o -> o.getReplayWeek() != null)
                .collect(Collectors.groupingBy(Order::getReplayWeek));

        List<ReplayScorecard.TimelineWeek> weeks = new ArrayList<>();
        for (int k = 1; k <= weeksPlayed; k++) {
            List<ReplayScorecard.ViewedTopic> viewed = viewsByWeek.getOrDefault(k, List.of()).stream()
                    .map(v -> new ReplayScorecard.ViewedTopic(v.getTopicId(), v.getTitle(), v.getOccurredOn()))
                    .toList();
            List<ReplayScorecard.TimelineOrder> traded = ordersByWeek.getOrDefault(k, List.of()).stream()
                    .map(o -> new ReplayScorecard.TimelineOrder(o.getId(), CompanyRef.of(companies.get(o.getCompanyId())),
                            o.getSide(), o.getQty(), o.getPriceLocal(), o.getAmountKrw()))
                    .toList();
            weeks.add(new ReplayScorecard.TimelineWeek(k, preset.weekEndOn(k), viewed, traded,
                    !viewed.isEmpty() && traded.isEmpty()));
        }
        return weeks;
    }

    private static List<Long> companyIds(List<Order> orders, List<Scorecard.Contribution> contributions) {
        Map<Long, Boolean> ids = new HashMap<>();
        orders.forEach(o -> ids.put(o.getCompanyId(), true));
        contributions.forEach(c -> ids.put(c.companyId(), true));
        return new ArrayList<>(ids.keySet());
    }
}
