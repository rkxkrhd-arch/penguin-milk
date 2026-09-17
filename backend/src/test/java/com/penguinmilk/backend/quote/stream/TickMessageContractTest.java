package com.penguinmilk.backend.quote.stream;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.penguinmilk.backend.quote.QuoteMath;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.converter.json.Jackson2ObjectMapperBuilder;

/**
 * 시세 통로 계약 — {@code contracts/README.md §①}.
 *
 * <p><b>이 테스트가 계약 그 자체다.</b> REST 경로는 springdoc이 내는 스키마와 {@code openapi.yaml}을
 * 대조해 어긋나면 머지를 막지만, <b>웹소켓은 OpenAPI가 표현하지 못한다.</b> 그래서 필드 이름 하나를
 * 바꿔도 컴파일이 되고 다른 테스트도 통과하는데 화면만 값을 못 읽는 일이 생긴다. 여기서 나가는
 * 모양을 글자 단위로 고정한다.
 *
 * <p><b>스프링이 쓰는 매퍼와 같은 설정으로 검증한다.</b> {@code new ObjectMapper()}로 확인하면
 * 시각이 ISO-8601 문자열이 아니라 숫자로 나가는 것을 놓친다 — 그 차이가 화면의 순서 판정을
 * 통째로 깨뜨린다.
 */
class TickMessageContractTest {

    private final ObjectMapper mapper = Jackson2ObjectMapperBuilder.json().build();

    private JsonNode serialize(Object payload) throws Exception {
        return mapper.readTree(mapper.writeValueAsString(payload));
    }

    @Test
    @DisplayName("시세: 화면의 Quote가 요구하는 일곱 필드를 전부 싣는다")
    void tickShape() throws Exception {
        QuoteTick tick = new QuoteTick(42L, new BigDecimal("71500"), new BigDecimal("70800"), "KRW", 0,
                Instant.parse("2026-09-15T05:12:03Z"));

        JsonNode json = serialize(QuoteStreamMessages.Tick.of(tick));

        assertThat(json.fieldNames()).toIterable()
                .containsExactlyInAnyOrder("type", "companyId", "price", "prevClose", "currency",
                        "delayedMinutes", "changePct", "asOf");
        assertThat(json.get("type").asText()).isEqualTo("quote");
        assertThat(json.get("companyId").asLong()).isEqualTo(42L);
        assertThat(json.get("currency").asText()).isEqualTo("KRW");
    }

    /**
     * 화면의 {@code Quote}는 {@code changePct}와 {@code delayedMinutes}를 <b>필수</b>로 요구한다.
     * 하나라도 빠지면 받는 쪽이 통로마다 다른 모양을 다뤄야 하고, 등락률을 화면이 직접 계산하면
     * 산식이 두 벌이 되어 반올림 자리가 갈린다.
     */
    @Test
    @DisplayName("등락률은 REST와 같은 산식으로 같은 자릿수에 나온다")
    void changePctMatchesRest() throws Exception {
        QuoteTick tick = new QuoteTick(42L, new BigDecimal("71500"), new BigDecimal("70800"), "KRW", 0,
                Instant.parse("2026-09-15T05:12:03Z"));

        JsonNode json = serialize(QuoteStreamMessages.Tick.of(tick));

        assertThat(json.get("changePct").decimalValue())
                .isEqualByComparingTo(QuoteMath.changePct(new BigDecimal("71500"), new BigDecimal("70800")))
                .isEqualByComparingTo("0.99");
    }

    @Test
    @DisplayName("전일 종가가 0이면 등락률은 0이다 — 나눌 수 없다고 통로를 끊지 않는다")
    void changePctIsZeroWithoutBase() throws Exception {
        QuoteTick tick = new QuoteTick(42L, new BigDecimal("71500"), BigDecimal.ZERO, "KRW", 0,
                Instant.parse("2026-09-15T05:12:03Z"));

        assertThat(serialize(QuoteStreamMessages.Tick.of(tick)).get("changePct").decimalValue())
                .isEqualByComparingTo("0");
    }

    /** 미국 종목의 15분 지연은 종목의 성질이라 화면이 추측할 수 없다. 서버가 실어 보낸다. */
    @Test
    @DisplayName("지연 분은 틱에 실려 온다 — 국내 0, 미국 15")
    void delayedMinutesRidesAlong() throws Exception {
        QuoteTick kr = new QuoteTick(1L, BigDecimal.ONE, BigDecimal.ONE, "KRW", 0,
                Instant.parse("2026-09-15T05:12:03Z"));
        QuoteTick us = new QuoteTick(2L, BigDecimal.ONE, BigDecimal.ONE, "USD", 15,
                Instant.parse("2026-09-15T05:12:03Z"));

        assertThat(serialize(QuoteStreamMessages.Tick.of(kr)).get("delayedMinutes").asInt()).isZero();
        assertThat(serialize(QuoteStreamMessages.Tick.of(us)).get("delayedMinutes").asInt()).isEqualTo(15);
    }

    @Test
    @DisplayName("기준 시각은 ISO-8601 문자열이다 — 숫자로 나가면 화면의 순서 판정이 깨진다")
    void asOfIsIsoString() throws Exception {
        QuoteTick tick = new QuoteTick(1L, BigDecimal.ONE, BigDecimal.ONE, "KRW", 0,
                Instant.parse("2026-09-15T05:12:03Z"));

        JsonNode json = serialize(QuoteStreamMessages.Tick.of(tick));

        assertThat(json.get("asOf").isTextual()).isTrue();
        assertThat(json.get("asOf").asText()).isEqualTo("2026-09-15T05:12:03Z");
    }

    @Test
    @DisplayName("가격은 자릿수를 잃지 않는다 — 돈이 걸린 값이다")
    void priceKeepsScale() throws Exception {
        QuoteTick tick = new QuoteTick(7L, new BigDecimal("130.57"), new BigDecimal("128.40"), "USD", 15,
                Instant.parse("2026-09-15T05:12:03Z"));

        JsonNode json = serialize(QuoteStreamMessages.Tick.of(tick));

        assertThat(json.get("price").decimalValue()).isEqualByComparingTo("130.57");
        assertThat(json.get("prevClose").decimalValue()).isEqualByComparingTo("128.40");
    }

    @Test
    @DisplayName("구독 거부: type·code·companyIds 세 필드")
    void errorShape() throws Exception {
        JsonNode json = serialize(QuoteStreamMessages.Error.subscriptionDenied(List.of(99L)));

        assertThat(json.fieldNames()).toIterable().containsExactlyInAnyOrder("type", "code", "companyIds");
        assertThat(json.get("type").asText()).isEqualTo("error");
        assertThat(json.get("code").asText()).isEqualTo("SUBSCRIPTION_DENIED");
        assertThat(json.get("companyIds").get(0).asLong()).isEqualTo(99L);
    }

    @Test
    @DisplayName("생존 확인: op 하나")
    void pingShape() throws Exception {
        JsonNode json = serialize(QuoteStreamMessages.Ping.instance());

        assertThat(json.fieldNames()).toIterable().containsExactly("op");
        assertThat(json.get("op").asText()).isEqualTo("ping");
    }

    @Test
    @DisplayName("올라오는 구독 설정을 읽는다 — 모르는 필드가 있어도 읽는다")
    void readsInbound() throws Exception {
        QuoteStreamMessages.Inbound inbound = mapper.readValue("""
                {"op":"subscribe","companyIds":[1,7,42],"clientVersion":"2.1"}
                """, QuoteStreamMessages.Inbound.class);

        assertThat(inbound.isSubscribe()).isTrue();
        assertThat(inbound.companyIdsOrEmpty()).containsExactly(1L, 7L, 42L);
    }

    @Test
    @DisplayName("목록이 없는 구독 설정은 전부 해제로 읽는다")
    void missingListMeansUnsubscribeAll() throws Exception {
        QuoteStreamMessages.Inbound inbound = mapper.readValue("""
                {"op":"subscribe"}
                """, QuoteStreamMessages.Inbound.class);

        assertThat(inbound.companyIdsOrEmpty()).isEmpty();
    }
}
