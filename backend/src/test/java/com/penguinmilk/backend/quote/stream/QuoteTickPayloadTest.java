package com.penguinmilk.backend.quote.stream;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Instant;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 수집 채널 메시지 → 전파 계층 값 (011 FR-003 · FR-014).
 *
 * <p><b>여기서 지키는 것은 형식의 계약이다.</b> 이 변환이 틀리면 화면의 모든 숫자가 틀린다.
 * 특히 가격이 문자열로 오는 것은 의도이고(수집기가 원천 표기를 그대로 넘긴다), 중간에 부동소수로
 * 바꾸면 돈이 걸린 값에서 자릿수가 흔들린다.
 *
 * <p>스프링 없이 돈다. 카프카 배선과 판단을 갈라 둔 값이 여기서 나온다.
 */
class QuoteTickPayloadTest {

    private final ObjectMapper mapper = new ObjectMapper();

    private QuoteTickPayload parse(String json) throws Exception {
        return mapper.readValue(json, QuoteTickPayload.class);
    }

    @Test
    @DisplayName("007이 보내는 모양을 그대로 읽는다")
    void readsTheProducedShape() throws Exception {
        QuoteTickPayload p = parse("""
                {"market":"KR","code":"005930","price":"71500","prevClose":"70800","asOf":1789458551}
                """);

        assertThat(p.market()).isEqualTo("KR");
        assertThat(p.code()).isEqualTo("005930");
        assertThat(p.isUsable()).isTrue();

        QuoteTick tick = p.toTick(42L, "KRW");
        assertThat(tick.companyId()).isEqualTo(42L);
        assertThat(tick.price()).isEqualByComparingTo("71500");
        assertThat(tick.prevClose()).isEqualByComparingTo("70800");
        assertThat(tick.currency()).isEqualTo("KRW");
        assertThat(tick.asOf()).isEqualTo(Instant.ofEpochSecond(1789458551L));
    }

    @Test
    @DisplayName("소수점이 있는 해외 가격을 자릿수 그대로 읽는다")
    void keepsDecimalPrecision() throws Exception {
        QuoteTickPayload p = parse("""
                {"market":"US","code":"NVDA","price":"130.57","prevClose":"128.40","asOf":1789458000}
                """);

        assertThat(p.toTick(7L, "USD").price()).isEqualByComparingTo("130.57");
    }

    @Test
    @DisplayName("모르는 필드가 있어도 읽는다 — 007이 필드를 더해도 시세가 끊기면 안 된다")
    void toleratesUnknownFields() throws Exception {
        QuoteTickPayload p = parse("""
                {"market":"KR","code":"005930","price":"71500","prevClose":"70800",
                 "asOf":1789458551,"volume":12345,"source":"kis-ws"}
                """);

        assertThat(p.isUsable()).isTrue();
    }

    @Test
    @DisplayName("전일 종가가 없으면 현재가를 쓴다 — 등락률 0이 예외로 끊기는 것보다 낫다")
    void fallsBackToCurrentPrice() throws Exception {
        QuoteTickPayload p = parse("""
                {"market":"KR","code":"005930","price":"71500","asOf":1789458551}
                """);

        QuoteTick tick = p.toTick(1L, "KRW");
        assertThat(tick.prevClose()).isEqualByComparingTo("71500");
    }

    @Test
    @DisplayName("기준 시각이 없으면 쓸 수 없는 값이다 — 순서를 판정할 방법이 사라진다")
    void asOfIsRequired() throws Exception {
        QuoteTickPayload p = parse("""
                {"market":"KR","code":"005930","price":"71500","prevClose":"70800"}
                """);

        assertThat(p.isUsable()).isFalse();
    }

    @Test
    @DisplayName("가격이나 종목이 비면 쓸 수 없는 값이다")
    void rejectsBlankEssentials() throws Exception {
        assertThat(parse("""
                {"market":"KR","code":"","price":"71500","asOf":1}
                """).isUsable()).isFalse();
        assertThat(parse("""
                {"market":"KR","code":"005930","price":"","asOf":1}
                """).isUsable()).isFalse();
    }
}
