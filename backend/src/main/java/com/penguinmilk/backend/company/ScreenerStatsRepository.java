package com.penguinmilk.backend.company;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.Repository;
import org.springframework.data.repository.query.Param;

/**
 * 스크리너 카드가 쓰는 집계 — 002 FR-004·FR-005, {@code data-model.md §2-2·§2-5·§3}.
 *
 * <h2>전부 배치다</h2>
 *
 * 종목마다 부르면 48종목 × 4종(거래량·뉴스 수·재무·업종 평균) = <b>190여 번의 왕복</b>이 된다.
 * 스크리너는 탭을 누를 때마다 다시 조회되는 화면이고(FR-001~003) SC-006이 전환을 1초 안에
 * 요구한다. 그래서 목록 전체의 식별자를 한 번에 넘긴다.
 *
 * <h2>001 리포지터리에 메서드를 더하지 않는다</h2>
 *
 * {@code DailyPriceRepository}·{@code CompanyRepository}는 001 소유다. 같은 엔티티에
 * 리포지터리가 둘인 것은 Spring Data가 허용하며, {@code CompanyPriceStatsRepository}(002 T021)가
 * 이미 같은 방식으로 서 있다.
 */
public interface ScreenerStatsRepository extends Repository<DailyPrice, DailyPriceId> {

    /** 거래량 한 줄. 종목별로 모아 {@code VolumeRatio.compute}에 넘긴다. */
    interface VolumeRow {
        Long getCompanyId();

        LocalDate getTradeDate();

        long getVolume();
    }

    /**
     * 종목별 <b>최근 {@code limit}거래일</b>의 거래량, 종목 안에서는 <b>날짜 오름차순</b>.
     *
     * <p>왜 값을 SQL에서 계산하지 않는가 — 배수 정의(자기 제외 20거래일 평균, 20일 미만 null,
     * 경계값 포함)를 {@code VolumeRatio}가 이미 갖고 있다. SQL에 {@code AVG(...) FILTER}로 다시
     * 쓰면 <b>정의가 두 벌</b>이 되고, 차트의 급증 강조(FR-011)와 카드의 배수(FR-004)가 갈릴 수
     * 있다. 여기서는 재료만 가져온다.
     *
     * <p>{@code row_number()}로 종목마다 잘라 낸다 — {@code limit}을 전체에 걸면 거래가 많은
     * 종목이 다른 종목의 자리를 먹는다.
     *
     * @param limit 종목당 가져올 거래일 수. 배수 하나를 얻으려면 {@code WINDOW + 1}이 필요하다
     */
    @Query(value = """
            select company_id as companyId, trade_date as tradeDate, volume as volume
            from (select company_id, trade_date, volume,
                         row_number() over (partition by company_id order by trade_date desc) as rn
                  from daily_price
                  where company_id in (:companyIds)) ranked
            where rn <= :limit
            order by company_id, trade_date
            """, nativeQuery = true)
    List<VolumeRow> findRecentVolumes(@Param("companyIds") Collection<Long> companyIds,
                                      @Param("limit") int limit);

    /** 종목별 관련 토픽 수. */
    interface NewsCountRow {
        Long getCompanyId();

        long getNewsCount();
    }

    /**
     * <b>최근 N일 관련 토픽 수</b> — 카드의 {@code 뉴스 N건} 칩 (FR-004).
     *
     * <p>관련 = <b>직접 ∪ 업종</b>이다(FR-017). {@code CompanyTopicService}가 상세 화면에서 쓰는
     * 정의와 같아야 한다 — 카드에 `뉴스 2건`이라고 쓰고 상세에 3건이 나오면 사용자는 어느 쪽이
     * 맞는지 알 수 없다.
     *
     * <p>{@code count(distinct topic_id)}인 이유: 어떤 토픽이 이 종목의 업종이면서 동시에
     * {@code topic_company}에도 걸려 있으면 두 갈래에 모두 나온다. 그러면 <b>한 건이 두 건으로
     * 세어진다.</b>
     *
     * <p>업종 라벨이 없는 토픽은 제외한다 — 007 FR-014가 <i>"업종 라벨 없는 군집은 저장되되
     * 미노출"</i>로 정했고 화면 배지가 업종을 요구한다.
     *
     * <h2>왜 {@code UNION}인가 (코드리뷰 2026-09-02)</h2>
     *
     * 처음에는 {@code LEFT JOIN topic ON … OR EXISTS (…)} 하나였다. 조인 조건에 {@code OR}이
     * 있으면 Postgres가 <b>{@code idx_topic_country_ind}를 못 탄다</b> — 48종목 × topic 전체
     * 스캔에 행마다 서브플랜이 붙는다. 007이 몇 달 수집하면 topic이 수만 행이 되고, 이 클래스가
     * <i>"전부 배치다"</i>라고 주장하는 화면에서 <b>유일하게 데이터 양에 비례하는 쿼리</b>가 된다.
     *
     * <p>두 갈래를 따로 조회하면 각자 인덱스를 탄다 — 업종 갈래는
     * {@code idx_topic_country_ind (country_code, industry, occurred_on)}, 직접 갈래는
     * {@code idx_topic_company (company_id, occurred_on)}. 합집합을 만든 뒤 세면 결과는 같다.
     */
    @Query(value = """
            select c.id as companyId, count(distinct related.topic_id) as newsCount
            from company c
            left join (
                    select t.id as topic_id, t.industry as industry, null::bigint as company_id
                    from topic t
                    where t.industry is not null and t.occurred_on >= :from
                  union all
                    select t.id as topic_id, null as industry, tc.company_id as company_id
                    from topic_company tc
                    join topic t on t.id = tc.topic_id
                    where t.industry is not null and t.occurred_on >= :from
                 ) related
                   on related.industry = c.industry or related.company_id = c.id
            where c.id in (:companyIds)
            group by c.id
            """, nativeQuery = true)
    List<NewsCountRow> countRecentTopics(@Param("companyIds") Collection<Long> companyIds,
                                         @Param("from") LocalDate from);

    /** 종목별 재무 스냅샷 중 <b>정렬 뱃지에 쓰는 둘</b>만. */
    interface SnapshotRow {
        Long getCompanyId();

        BigDecimal getPer();

        BigDecimal getRevenueYoy();
    }

    /**
     * {@code financial_snapshot}에서 PER·매출 YoY만 읽는다.
     *
     * <p>일곱 지표를 다 읽지 않는 이유는 FR-004다 — <b>카드에 재무 지표를 넣지 않는다.</b>
     * 정렬 뱃지(FR-005)가 예외로 값 하나를 쓰고, 그 하나는 정렬 종류가 정한다.
     * 다 읽어 두면 언젠가 카드에 그려진다.
     *
     * <p>결손은 {@code null}로 온다 — 스키마가 <i>"결손은 NULL — 0 금지"</i>로 못박았다.
     */
    @Query(value = """
            select company_id as companyId, per as per, revenue_yoy as revenueYoy
            from financial_snapshot
            where company_id in (:companyIds)
            """, nativeQuery = true)
    List<SnapshotRow> findSnapshots(@Param("companyIds") Collection<Long> companyIds);

    /** 업종별 지표 평균 — 뱃지 병기용. */
    interface IndustryAvgRow {
        String getIndustry();

        BigDecimal getPer();

        BigDecimal getRevenueYoy();
    }

    /**
     * {@code industry_metric_avg} 뷰에서 두 지표만.
     *
     * <p><b>뷰가 이미 결손을 분모에서 뺀다</b> — {@code AVG}는 NULL을 세지 않고, PER은
     * {@code FILTER (WHERE per > 0)}로 흑자만 센다(적자를 넣으면 평균이 음수로 끌려간다).
     * 그 규칙을 Java로 다시 쓰지 않는다.
     *
     * <p>뷰는 <b>업종만</b> 기준이다 — 시장별로 나누지 않는다. 요약 줄의 등락률 평균
     * ({@code IndustryChangeAverage}, §2-4)이 (업종, 시장)인 것과 다르다.
     * 지표는 회사 펀더멘털이라 상장 시장으로 갈라도 의미가 없다.
     */
    @Query(value = """
            select industry as industry, per as per, revenue_yoy as revenueYoy
            from industry_metric_avg
            """, nativeQuery = true)
    List<IndustryAvgRow> findIndustryMetricAverages();
}
