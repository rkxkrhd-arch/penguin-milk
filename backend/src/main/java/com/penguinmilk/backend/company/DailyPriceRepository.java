package com.penguinmilk.backend.company;

import java.util.List;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface DailyPriceRepository extends JpaRepository<DailyPrice, DailyPriceId> {

    @Query("select p from DailyPrice p where p.companyId = :companyId order by p.tradeDate desc")
    List<DailyPrice> findRecent(@Param("companyId") Long companyId, Pageable pageable);
}
