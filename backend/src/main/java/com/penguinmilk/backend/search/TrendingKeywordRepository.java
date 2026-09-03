package com.penguinmilk.backend.search;

import java.time.LocalDate;
import java.util.List;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.Repository;
import org.springframework.data.repository.query.Param;

import com.penguinmilk.backend.company.Company;

/**
 * 급증 키워드 조회 (005 T070 · FR-025).
 *
 * <p>{@code keyword}·{@code keyword_daily}에 JPA 엔티티를 만들지 않는다(헌법 I · 001 FR-027) —
 * {@link SearchRepository}가 같은 이유로 같은 형태다.
 */
public interface TrendingKeywordRepository extends Repository<Company, Long> {

    interface TrendingKeyword {
        Long getId();

        String getTerm();
    }

    /**
     * 창 안에서 {@code spike_ratio}가 가장 높았던 키워드.
     *
     * <p><b>{@code spike_ratio}는 007이 계산해 넣은 값이다.</b> 여기서 90일 평균을 다시 구하지
     * 않는다 — {@code SearchResponse.DailyPoint}가 이미 이 컬럼으로 급증을 표시하고 있어서,
     * 산식을 두 벌 두면 검색 화면의 급증 점과 첫 화면의 칩이 다른 키워드를 가리킨다(SC-010).
     *
     * <p>{@code spike_ratio}가 {@code NULL}인 행은 급증 판정이 없는 것이라 제외한다 —
     * 0으로 치면 "급증하지 않았다"가 되는데 사실은 계산되지 않은 것이다.
     *
     * <p>한 키워드가 창 안에 여러 날 있으면 <b>가장 높은 날</b>로 대표한다. 합계를 쓰면
     * 며칠에 걸쳐 조금씩 오른 키워드가 하루 크게 튄 키워드를 이긴다 — "급증"의 뜻이 아니다.
     */
    @Query(value = """
            select k.id as id, k.term as term
              from keyword_daily kd
              join keyword k on k.id = kd.keyword_id
             where kd.obs_date >= :since
               and kd.spike_ratio is not null
             group by k.id, k.term
             order by max(kd.spike_ratio) desc, max(kd.doc_count) desc, k.id
             limit :limit
            """, nativeQuery = true)
    List<TrendingKeyword> findTrending(@Param("since") LocalDate since, @Param("limit") int limit);
}
