package com.penguinmilk.backend.company;

/**
 * 종목 공용 타입 — 001 골격(T036)의 잔여물.
 *
 * <p><b>스크리너 로직은 여기 없다.</b> 002 {@code T042}가 {@link ScreenerService}로 옮겼다 —
 * 이 파일의 원래 docblock이 <i>"002가 FR-001~007(거래량 비율·뉴스 칩·배지·per/revenueYoy
 * 정렬)로 확장"</i>으로 넘겨 놓은 그 작업이다. 최소 구현을 남겨 두면 같은 엔드포인트에 구현이
 * 둘이 되고, 안 불리는 쪽이 조용히 낡는다.
 *
 * <p>남은 것은 {@link CompanyRef} 하나다. 002 {@code CompanyDetailService}가 이걸 쓰고 있어
 * (계약 {@code CompanyRef}는 {@code Screener}·{@code CompanyDetail}·{@code SearchResult}가
 * 공유한다) 옮기면 여러 파일이 함께 흔들린다. 여러 스펙이 쓰는 공용 record이므로
 * <b>스크리너에 딸린 타입이 아니다</b> — 그래서 {@code ScreenerService}로 따라가지 않았다.
 */
public final class CompanyService {

    private CompanyService() {
    }

    /**
     * 계약 {@code CompanyRef} — 종목 식별 정보. 스크리너 카드·상세 헤더·검색 결과가 함께 쓴다.
     *
     * <p>시세·재무·환산가를 담지 않는다. 그것들은 쓰는 화면마다 다르고, 여기 넣으면 검색 결과가
     * 필요 없는 시세까지 들고 다니게 된다.
     */
    public record CompanyRef(long id, String market, String code, String name, String industry, String currency) {

        static CompanyRef from(Company company) {
            return new CompanyRef(company.getId(), company.getMarket(), company.getCode(), company.getName(),
                    company.getIndustry(), company.getCurrency());
        }
    }
}
