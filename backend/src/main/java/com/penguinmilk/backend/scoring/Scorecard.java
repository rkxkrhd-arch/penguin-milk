package com.penguinmilk.backend.scoring;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;

/**
 * 누적 성적표의 순수 산식 (FR-022, R-09).
 *
 * <p>조회는 {@code PortfolioService}가 하고 여기서는 값만 본다 — 그래서 이 클래스는 DB도 Redis도
 * 모른다. {@link CheckRate}·{@link ReturnRate}와 같은 자리이고 같은 이유로 그렇다.
 *
 * <p>세 값이 있다: <b>누적 수익률</b>(시드 대비), <b>MDD</b>(최대 낙폭), <b>종목별 기여도</b>.
 */
public final class Scorecard {

    /** 계약의 퍼센트 소수 자리. */
    private static final int PCT_SCALE = 2;

    private static final BigDecimal HUNDRED = BigDecimal.valueOf(100);

    /** 하루의 대표값을 고를 때 쓰는 시간대 — "며칠의 자산"은 사용자가 사는 시간대로 정의된다. */
    private static final ZoneId KST = ZoneId.of("Asia/Seoul");

    private Scorecard() {
    }

    /** 스냅샷 한 점 — {@code ranking_snapshot} 한 행에서 온다. */
    public record Point(OffsetDateTime at, long value) {
    }

    /** 종목별 기여도 한 줄. {@code company}는 호출부가 붙인다 — 여기는 id와 %p만 다룬다. */
    public record Contribution(long companyId, BigDecimal pctPoints) {
    }

    /**
     * 누적 수익률 = (총 평가자산 − 시드) ÷ 시드 × 100.
     *
     * <p>{@link ReturnRate#pct(long)}과 같은 산식이지만 시드를 인자로 받는다 — 성적표는
     * "그 시점의 시드"로 검산할 수 있어야 하고, 테스트가 상수 변경 없이 값을 넣어 볼 수 있다.
     */
    public static BigDecimal cumulativeReturnPct(long totalAssetKrw, long seedKrw) {
        if (seedKrw <= 0) {
            return BigDecimal.ZERO.setScale(PCT_SCALE);
        }
        return BigDecimal.valueOf(totalAssetKrw - seedKrw)
                .multiply(HUNDRED)
                .divide(BigDecimal.valueOf(seedKrw), PCT_SCALE, RoundingMode.HALF_UP);
    }

    /**
     * 최대 낙폭(MDD) — 고점에서 이후 저점까지 가장 크게 떨어진 비율, 양수 %.
     *
     * <p><b>일별로 접는다.</b> 스냅샷은 매시간 쌓이는데(FR-009) 그것을 그대로 쓰면 하루 안의
     * 장중 흔들림까지 낙폭으로 세어 MDD가 부풀려진다. 성적표가 말하는 것은 "일별 스냅샷 기준"이라
     * 하루의 <b>마지막</b> 값 하나만 남긴다.
     *
     * <p><b>표본이 하루 이하면 0이다.</b> 점 하나로는 떨어진 적이 있는지 말할 수 없다. 그때
     * 0을 주는 것은 "낙폭이 없었다"는 뜻이 아니라 "아직 말할 수 없다"는 뜻이고, 화면은 그것을
     * 가입 첫날의 정상 상태로 보여 준다.
     *
     * <p>단조 증가면 0이다 — 한 번도 고점 아래로 내려간 적이 없다.
     */
    public static BigDecimal mddPct(List<Point> points) {
        List<Long> daily = lastValuePerDay(points);
        if (daily.size() <= 1) {
            return BigDecimal.ZERO.setScale(PCT_SCALE);
        }

        BigDecimal worst = BigDecimal.ZERO;
        long peak = daily.get(0);
        for (long value : daily) {
            if (value > peak) {
                peak = value;
            }
            if (peak <= 0) {
                continue;   // 자산 0에서의 낙폭은 정의되지 않는다 — 나눌 수 없다
            }
            BigDecimal drawdown = BigDecimal.valueOf(peak - value)
                    .multiply(HUNDRED)
                    .divide(BigDecimal.valueOf(peak), PCT_SCALE, RoundingMode.HALF_UP);
            if (drawdown.compareTo(worst) > 0) {
                worst = drawdown;
            }
        }
        return worst.setScale(PCT_SCALE);
    }

    /**
     * 종목별 기여도(%p) = (매도 합계 − 매수 합계 + 현재 평가액) ÷ 시드 × 100.
     *
     * <p>실현과 미실현을 한 수에 담는다. <b>이미 전량 매도한 종목도 남는다</b> — 평가액이 0이어도
     * 매도 합계가 매수 합계보다 크면 그만큼 벌었고, 그 사실이 성적표에서 사라지면 "판 것은 없던
     * 일"이 된다.
     *
     * <p><b>합이 총 손익과 다르다.</b> 매매 비용(수수료·세금)은 현금에서만 빠지고 이 식에는
     * 들어오지 않는다(003 `data-model.md §3`). 화면이 각주로 밝힌다 — 숫자를 맞추려고 비용을
     * 종목에 배분하면 "그 종목이 얼마를 벌어 줬나"라는 질문의 답이 흐려진다.
     *
     * @param tradedByCompany companyId → {@code [매수 합계, 매도 합계]} (원)
     * @param valueByCompany  companyId → 현재 평가액(원). 보유가 없으면 없어도 된다
     * @return 기여도 내림차순. 값이 같으면 companyId 오름차순(안정 정렬)
     */
    public static List<Contribution> contributions(Map<Long, long[]> tradedByCompany,
            Map<Long, Long> valueByCompany, long seedKrw) {
        if (seedKrw <= 0) {
            return List.of();
        }

        // 매매한 종목 ∪ 보유한 종목 — 어느 쪽이든 기여가 있다.
        Set<Long> companyIds = new TreeSet<>(tradedByCompany.keySet());
        companyIds.addAll(valueByCompany.keySet());

        List<Contribution> rows = new ArrayList<>();
        for (long companyId : companyIds) {
            long[] traded = tradedByCompany.getOrDefault(companyId, new long[] {0L, 0L});
            long value = valueByCompany.getOrDefault(companyId, 0L);
            long net = traded[1] - traded[0] + value;
            rows.add(new Contribution(companyId, BigDecimal.valueOf(net)
                    .multiply(HUNDRED)
                    .divide(BigDecimal.valueOf(seedKrw), PCT_SCALE, RoundingMode.HALF_UP)));
        }

        rows.sort((a, b) -> {
            int byValue = b.pctPoints().compareTo(a.pctPoints());
            return byValue != 0 ? byValue : Long.compare(a.companyId(), b.companyId());
        });
        return rows;
    }

    /** KST 날짜별 마지막 값, 날짜 오름차순. 같은 날 여러 스냅샷은 늦은 것이 이긴다. */
    private static List<Long> lastValuePerDay(List<Point> points) {
        Map<LocalDate, Point> byDay = new TreeMap<>();
        for (Point point : points) {
            LocalDate day = point.at().atZoneSameInstant(KST).toLocalDate();
            Point kept = byDay.get(day);
            if (kept == null || point.at().isAfter(kept.at())) {
                byDay.put(day, point);
            }
        }
        return byDay.values().stream().map(Point::value).toList();
    }
}
