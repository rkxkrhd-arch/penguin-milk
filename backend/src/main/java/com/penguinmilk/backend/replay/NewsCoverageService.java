package com.penguinmilk.backend.replay;

import com.penguinmilk.backend.replay.dto.NewsCoverage;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import org.springframework.stereotype.Service;

/**
 * {@code GET /api/news/coverage} 조립(009 FR-008·FR-014 · S20).
 *
 * <p>날짜 목록은 SQL이 만들고 <b>구간 접기</b>만 여기서 한다 — 연속 판정은 "어제 행이 있는가"라는
 * 순서 의존 계산이라 Java 순회가 SQL 윈도 함수보다 읽기 쉽고, 테스트도 목록 하나로 끝난다.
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
        return new NewsCoverage(days, ranges(days));
    }

    /**
     * 오름차순 날짜를 연속 구간으로 접는다. 하루 건너뛰면 구간이 끊긴다 — 창 사이가 비어 있는 것이
     * 정상이므로 "며칠 이하의 구멍은 이어 준다" 같은 관용을 두지 않는다. 구멍이 있으면 그 날은 열 수
     * 없고, 화면은 그 사실을 알아야 한다.
     */
    static List<NewsCoverage.Range> ranges(List<NewsCoverage.Day> days) {
        List<NewsCoverage.Range> ranges = new ArrayList<>();
        LocalDate from = null;
        LocalDate to = null;
        for (NewsCoverage.Day day : days) {
            if (from == null || !day.date().equals(to.plusDays(1))) {
                if (from != null) {
                    ranges.add(range(from, to));
                }
                from = day.date();
            }
            to = day.date();
        }
        if (from != null) {
            ranges.add(range(from, to));
        }
        return ranges;
    }

    private static NewsCoverage.Range range(LocalDate from, LocalDate to) {
        return new NewsCoverage.Range(from, to, (int) (to.toEpochDay() - from.toEpochDay()) + 1);
    }
}
