package com.penguinmilk.backend.company;

import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface CompanyRepository extends JpaRepository<Company, Long> {

    /**
     * 011 전파 계층 — 수집 채널의 시세는 종목 번호가 아니라 <b>시장과 원천 코드</b>로 온다
     * ({@code {"market":"KR","code":"005930",…}}). 화면과 구독 장부는 종목 번호로 말하므로
     * 들어오는 자리에서 한 번 바꿔 준다.
     *
     * <p>{@code (market, code)}에는 스키마에 유니크 제약이 있어 한 건이거나 없다.
     * 없으면 우리가 다루지 않는 종목이므로 그 값은 버린다.
     */
    Optional<Company> findByMarketAndCode(String market, String code);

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
