package com.penguinmilk.backend.company;

import java.math.BigDecimal;
import java.util.List;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.Repository;
import org.springframework.data.repository.query.Param;

/**
 * 참고 지표가 쓰는 조회 — 002 FR-019~023, {@code data-model.md §2-5}.
 *
 * <p>둘뿐이다: <b>그 종목의 스냅샷 한 줄</b>과 <b>같은 (업종, 시장) 종목들의 스냅샷</b>.
 * 업종 평균은 후자를 {@code IndustryMetricAverage}에 넘겨 Java에서 계산한다 —
 * 왜 DB 뷰를 쓰지 않는지는 그 클래스 docblock에 있다(뷰가 시장을 안 나누고 분모도 없다).
 */
public interface MetricRepository extends Repository<Company, Long> {

    /** 지표 7종 한 줄. 결손은 {@code null}로 온다 — 스키마가 <i>"결손은 NULL — 0 금지"</i>다. */
    interface SnapshotRow {
        BigDecimal getPer();

        BigDecimal getPbr();

        BigDecimal getRevenueYoy();

        BigDecimal getOpYoy();

        BigDecimal getOpMargin();

        BigDecimal getDebtRatio();

        /** {@code -1} 또는 {@code 1}. 부호 지표다(§2-6). */
        BigDecimal getOcfSign();
    }

    @Query(value = """
            select per as per, pbr as pbr, revenue_yoy as revenueYoy, op_yoy as opYoy,
                   op_margin as opMargin, debt_ratio as debtRatio, ocf_sign as ocfSign
            from financial_snapshot
            where company_id = :companyId
            """, nativeQuery = true)
    SnapshotRow findSnapshot(@Param("companyId") Long companyId);

    /**
     * 같은 <b>(업종, 시장)</b> 종목들의 스냅샷 — 업종 평균의 모집단이다(§2-5).
     *
     * <p>기준 종목 자신도 포함한다. §2-5가 <i>"같은 (industry, market)에서 그 지표에 값이 있는
     * 종목"</i>으로 정했고 자기 제외를 말하지 않았다 — 거래량 배수({@code VolumeRatio})가
     * 자기를 빼는 것과 다르다. 그쪽은 <b>기준선</b>이라 자기가 섞이면 판정이 무뎌지지만,
     * 이쪽은 <b>업종의 모습</b>이라 자기가 빠지면 종목마다 다른 평균이 나온다.
     */
    @Query(value = """
            select s.per as per, s.pbr as pbr, s.revenue_yoy as revenueYoy, s.op_yoy as opYoy,
                   s.op_margin as opMargin, s.debt_ratio as debtRatio, s.ocf_sign as ocfSign
            from financial_snapshot s
            join company c on c.id = s.company_id
            where c.industry = :industry and c.market = :market
            """, nativeQuery = true)
    List<SnapshotRow> findIndustryPeers(@Param("industry") String industry,
                                        @Param("market") String market);

    /** 사람이 쓴 고정 문구 — {@code metric_help} 7행 (FR-021). */
    interface HelpRow {
        String getMetric();

        String getWhatIs();

        String getWhatToLook();

        /** `다만` 줄 — 생략 불가(헌법 II). 스키마가 {@code CHECK (caveat <> '')}로 막는다. */
        String getCaveat();
    }

    @Query(value = """
            select metric as metric, what_is as whatIs, what_to_look as whatToLook, caveat as caveat
            from metric_help
            """, nativeQuery = true)
    List<HelpRow> findAllHelp();
}
