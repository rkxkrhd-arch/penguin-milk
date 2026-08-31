package com.penguinmilk.backend.company;

import java.math.BigDecimal;
import java.time.LocalDate;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.Repository;
import org.springframework.data.repository.query.Param;

/**
 * 002가 쓰는 일봉 집계 — {@code specs/002-stock-page/data-model.md §2-3}.
 *
 * <p>52주 위치는 최대·최소만 필요하다. 엔티티 250개를 영속성 컨텍스트로 끌어올리는 대신
 * 집계 한 줄을 받는다.
 *
 * <p>001 {@code DailyPriceRepository}에 메서드를 더하지 않고 별도 인터페이스로 둔다 —
 * 그 파일은 001 소유다. 같은 엔티티에 리포지터리가 둘인 것은 Spring Data가 허용한다.
 */
public interface CompanyPriceStatsRepository extends Repository<DailyPrice, DailyPriceId> {

    /** 집계 결과. {@code days}가 0이면 그 구간에 거래일이 없다. */
    interface Week52Stats {
        BigDecimal getHigh();

        BigDecimal getLow();

        long getDays();
    }

    /**
     * 종가 기준 구간 최고·최저와 거래일 수. {@code daily_price}에 장중 고가·저가가 없다(001 스키마).
     *
     * @param from 구간 시작일(포함) — 52주 전
     */
    @Query("""
            select max(p.closeLocal) as high, min(p.closeLocal) as low, count(p) as days
            from DailyPrice p
            where p.companyId = :companyId and p.tradeDate >= :from
            """)
    Week52Stats findWeek52Stats(@Param("companyId") Long companyId, @Param("from") LocalDate from);
}
