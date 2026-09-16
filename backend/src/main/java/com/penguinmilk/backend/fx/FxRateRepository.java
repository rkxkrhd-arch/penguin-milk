package com.penguinmilk.backend.fx;

import java.time.OffsetDateTime;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

/** fx_rate 접근은 fx 패키지에서만 한다(헌법 III, ConstitutionArchTest). */
public interface FxRateRepository extends JpaRepository<FxRate, java.time.OffsetDateTime> {

    Optional<FxRate> findTopByOrderByAsOfDesc();

    /**
     * 기준 시각 <b>이하</b>의 최신 고시 1행 — {@code getUsdKrwRate(at)}의 원천(009 FR-039 · S5).
     *
     * <p>{@code <=}인 것이 요점이다. 주차 종료일 11:00 고시가 그 주차의 환율이어야 하므로 종료일
     * 당일 고시를 포함해야 한다. {@code <}로 두면 금요일 고시가 빠지고 목요일 값이 나온다.
     * {@code fx_rate}의 PK가 {@code as_of}라 이 조회는 인덱스 한 번이다.
     */
    Optional<FxRate> findTopByAsOfLessThanEqualOrderByAsOfDesc(OffsetDateTime asOf);
}
