package com.penguinmilk.backend.fx;

import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

/** fx_rate 접근은 fx 패키지에서만 한다(헌법 III, ConstitutionArchTest). */
public interface FxRateRepository extends JpaRepository<FxRate, java.time.OffsetDateTime> {

    Optional<FxRate> findTopByOrderByAsOfDesc();
}
