package com.penguinmilk.backend.quote.stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.penguinmilk.backend.company.Company;
import com.penguinmilk.backend.company.CompanyRepository;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 수집 채널을 소비해 전파 계층에 넣는 판단 (011 FR-005).
 *
 * <p><b>여기서 지키는 것은 "한 건 때문에 전부 멈추지 않는다"이다.</b> 리스너가 예외로 죽으면 그 뒤
 * 전 종목의 시세가 함께 끊긴다. 깨진 메시지, 모르는 종목, 필수 항목 누락은 <b>그 건만</b> 버리고
 * 계속 돈다.
 *
 * <p>카프카 없이 돈다 — 배선과 판단을 갈라 둔 덕이다.
 */
class QuoteTickConsumerTest {

    private CompanyRepository companies;
    private QuoteConflator conflator;
    private QuoteTickConsumer consumer;

    @BeforeEach
    void setUp() {
        companies = mock(CompanyRepository.class);
        conflator = new QuoteConflator();
        consumer = new QuoteTickConsumer(new ObjectMapper(), companies, conflator);
    }

    private void knownCompany(long id, String currency) {
        Company company = mock(Company.class);
        when(company.getId()).thenReturn(id);
        when(company.getCurrency()).thenReturn(currency);
        when(companies.findByMarketAndCode(any(), any())).thenReturn(Optional.of(company));
    }

    @Test
    @DisplayName("아는 종목의 시세는 종목 번호로 바뀌어 전파 계층에 들어간다")
    void mapsAndAccepts() {
        knownCompany(42L, "KRW");

        consumer.onMessage("""
                {"market":"KR","code":"005930","price":"71500","prevClose":"70800","asOf":1789458551}
                """);

        assertThat(conflator.pendingCount()).isEqualTo(1);
        QuoteTick tick = conflator.drain().get(0);
        assertThat(tick.companyId()).isEqualTo(42L);
        assertThat(tick.currency()).isEqualTo("KRW");
        assertThat(tick.price()).isEqualByComparingTo("71500");
    }

    @Test
    @DisplayName("모르는 종목은 버린다 — 원천이 우리 목록보다 넓을 수 있어 오류가 아니다")
    void dropsUnknownCompany() {
        when(companies.findByMarketAndCode(any(), any())).thenReturn(Optional.empty());

        consumer.onMessage("""
                {"market":"KR","code":"999999","price":"1000","prevClose":"1000","asOf":1}
                """);

        assertThat(conflator.pendingCount()).isZero();
    }

    @Test
    @DisplayName("기준 시각이 없는 값은 조회조차 하지 않고 버린다")
    void dropsUnusablePayload() {
        consumer.onMessage("""
                {"market":"KR","code":"005930","price":"71500"}
                """);

        assertThat(conflator.pendingCount()).isZero();
    }

    @Test
    @DisplayName("깨진 메시지가 리스너를 멈추지 않는다 — 멈추면 그 뒤 전 종목이 끊긴다")
    void survivesMalformedMessage() {
        knownCompany(42L, "KRW");

        consumer.onMessage("이건 JSON이 아니다");
        consumer.onMessage("""
                {"market":"KR","code":"005930","price":"71500","prevClose":"70800","asOf":2}
                """);

        assertThat(conflator.pendingCount()).isEqualTo(1);
    }

    @Test
    @DisplayName("가격이 숫자가 아니어도 그 건만 버린다")
    void survivesUnparsablePrice() {
        knownCompany(42L, "KRW");

        consumer.onMessage("""
                {"market":"KR","code":"005930","price":"없음","prevClose":"70800","asOf":3}
                """);

        assertThat(conflator.pendingCount()).isZero();
    }
}
