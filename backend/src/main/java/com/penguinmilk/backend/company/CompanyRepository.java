package com.penguinmilk.backend.company;

import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface CompanyRepository extends JpaRepository<Company, Long> {

    List<Company> findByIndustryAndMarketOrderByCode(String industry, String market);

    /**
     * 004 컷인 ⑦ — "전액 현금인데 그 시장이 급등했다"를 판정하려면 그 시장 전 종목의 등락률
     * 평균이 필요하다(003 {@code contracts/constants.md §4}, 임계 +3%).
     *
     * <p>업종별 조회를 여섯 번 도는 것보다 한 번이 싸고, 판정 자체가 보유 0인 사용자가 자기
     * 포트폴리오를 열 때만 일어나 호출 빈도가 낮다.
     */
    List<Company> findByMarket(String market);
}
