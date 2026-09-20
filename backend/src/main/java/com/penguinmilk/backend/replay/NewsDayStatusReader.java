package com.penguinmilk.backend.replay;

import com.penguinmilk.backend.replay.dto.NewsDayStatus;
import java.time.LocalDate;
import org.springframework.stereotype.Component;

/**
 * {@code dayStatus} 조립 — 네 뉴스 경로가 이것 하나를 부른다(009 FR-013 · S23).
 *
 * <p>"행이 있으면 준비됨, 없으면 미준비"라는 해석을 네 서비스가 각자 하면 한 곳이 {@code 0}을
 * 미준비로 읽는 날이 온다. 해석은 여기 한 번이다.
 */
@Component
public class NewsDayStatusReader {

    private final NewsDayStatusRepository repository;

    public NewsDayStatusReader(NewsDayStatusRepository repository) {
        this.repository = repository;
    }

    /** 다섯 나라를 합친 그 날의 상태 — 지구본·헤드라인·겹침. */
    public NewsDayStatus forDate(LocalDate date) {
        return repository.sumTopicCount(date)
                .map(NewsDayStatus::prepared)
                .orElse(NewsDayStatus.NOT_PREPARED);
    }

    /** 한 나라의 그 날 상태 — 브리핑 패널(계약: "국가별 경로는 그 나라의 행"). */
    public NewsDayStatus forCountry(String countryCode, LocalDate date) {
        return repository.findTopicCount(countryCode, date)
                .map(NewsDayStatus::prepared)
                .orElse(NewsDayStatus.NOT_PREPARED);
    }
}
