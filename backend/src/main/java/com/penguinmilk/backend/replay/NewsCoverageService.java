package com.penguinmilk.backend.replay;

import com.penguinmilk.backend.replay.dto.NewsCoverage;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.springframework.stereotype.Service;

/**
 * {@code GET /api/news/coverage} 조립(009 FR-008·FR-014 · S20).
 *
 * <p>날짜 목록은 SQL이 만들고 <b>구간 접기</b>만 여기서 한다 — 연속 판정은 "직전 거래일이 채워졌는가"
 * 라는 순서 의존 계산이라 Java 순회가 SQL 윈도 함수보다 읽기 쉽고, 테스트도 목록 둘로 끝난다.
 */
@Service
public class NewsCoverageService {

    private final NewsDayStatusRepository repository;

    public NewsCoverageService(NewsDayStatusRepository repository) {
        this.repository = repository;
    }

    public NewsCoverage coverage() {
        List<NewsCoverage.Day> days = repository.findDays().stream()
                .map(row -> new NewsCoverage.Day(row.getDate(), row.getTopicCount()))
                .toList();
        if (days.isEmpty()) {
            return new NewsCoverage(days, List.of());
        }
        // 접는 데 필요한 것은 채워진 구간 안의 거래일뿐이다 — 양끝 밖은 볼 이유가 없다.
        List<LocalDate> tradingDays = repository
                .findTradingDays(days.get(0).date(), days.get(days.size() - 1).date())
                .stream()
                .map(NewsDayStatusRepository.TradingDayRow::getDate)
                .toList();
        return new NewsCoverage(days, ranges(days, tradingDays));
    }

    /**
     * 오름차순 날짜를 연속 구간으로 접는다.
     *
     * <p>⚠️ <b>끊는 기준은 달력일이 아니라 거래일이다.</b> 기사는 거래일에 귀속되므로(007 FR-004)
     * 주말과 양국 동시 휴장일에는 {@code news_day_status} 행이 <b>생길 수 없다.</b> 그 날을 구멍으로
     * 세면 12주를 온전히 채운 창도 닷새짜리 조각 열둘로 쪼개져, 화면의 "언제부터 볼 수 있는가"가
     * 읽을 수 없는 목록이 된다(2026-09-16 pm 실측에서 드러났다).
     *
     * <p><b>그래도 관용은 두지 않는다.</b> 거래일이 하나라도 비면 구간이 끊긴다 — 창 사이가 비어 있는
     * 것이 정상이고(FR-005-A), "며칠 이하의 구멍은 이어 준다" 같은 규칙을 두면 채우지 않은 날이
     * 열람 가능한 것처럼 보인다.
     *
     * @param days        채워진 날짜, 오름차순
     * @param tradingDays 그 범위 안에서 어느 시장이든 열린 날
     */
    static List<NewsCoverage.Range> ranges(List<NewsCoverage.Day> days, List<LocalDate> tradingDays) {
        Set<LocalDate> covered = new HashSet<>();
        days.forEach(day -> covered.add(day.date()));
        Set<LocalDate> trading = new HashSet<>(tradingDays);

        List<NewsCoverage.Range> ranges = new ArrayList<>();
        LocalDate from = null;
        LocalDate to = null;
        int countedDays = 0;
        for (NewsCoverage.Day day : days) {
            if (from != null && hasMissingTradingDayBetween(to, day.date(), trading, covered)) {
                ranges.add(new NewsCoverage.Range(from, to, countedDays));
                from = null;
            }
            if (from == null) {
                from = day.date();
                countedDays = 0;
            }
            to = day.date();
            countedDays++;
        }
        if (from != null) {
            ranges.add(new NewsCoverage.Range(from, to, countedDays));
        }
        return ranges;
    }

    /** {@code after}와 {@code before} <b>사이에</b> 채워지지 않은 거래일이 있는가. */
    private static boolean hasMissingTradingDayBetween(LocalDate after, LocalDate before,
            Set<LocalDate> trading, Set<LocalDate> covered) {
        for (LocalDate d = after.plusDays(1); d.isBefore(before); d = d.plusDays(1)) {
            if (trading.contains(d) && !covered.contains(d)) {
                return true;
            }
        }
        return false;
    }
}
