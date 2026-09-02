package com.penguinmilk.backend.order;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import org.junit.jupiter.api.Test;
import org.springframework.kafka.core.KafkaTemplate;

/**
 * T071 — {@code order.placed} 발행은 **체결을 되돌리지 않는다**(FR-009, R-10).
 *
 * <p>체결은 이미 커밋된 뒤에 발행한다(T032). 그래서 발행이 실패했을 때 할 수 있는 일은
 * 로그를 남기는 것뿐이고, 예외를 위로 올리면 <b>이미 성사된 거래에 대해 사용자가 실패 응답을 본다</b>.
 * 삼키는 자리를 프로듀서 안에 둔 것이 그 이유이며(에러 출구 단일화 규칙의 의도된 예외),
 * 이 테스트가 그 계약을 못박는다. 컨테이너도 Kafka도 필요 없다 — 계약은 이 클래스 안에 있다.
 *
 * <p>발행이 <b>언제</b> 일어나는지(주문 행이 만들어진 뒤)는 {@link OrderThroughputIT}가 본다.
 */
class OrderPlacedProducerTest {

    private static final OrderPlacedEvent EVENT = new OrderPlacedEvent(
            42L, 7L, 3L, 5L, "buy", 2, new BigDecimal("71200"), BigDecimal.ONE,
            142_400L, 21L, 0L, OffsetDateTime.parse("2026-09-02T11:00:00+09:00"));

    @Test
    @SuppressWarnings("unchecked")
    void kafkaProducerSwallowsSendFailure() {
        KafkaTemplate<String, Object> kafkaTemplate = mock(KafkaTemplate.class);
        when(kafkaTemplate.send(any(String.class), any(String.class), any()))
                .thenThrow(new IllegalStateException("broker down"));

        var producer = new KafkaOrderPlacedProducer(kafkaTemplate);

        assertThatCode(() -> producer.publish(EVENT)).doesNotThrowAnyException();
    }

    /** 파티션 키는 {@code userId}다 — 한 사용자의 체결 순서가 컨슈머에서 뒤집히면 잔고 재계산이 틀어진다. */
    @Test
    @SuppressWarnings("unchecked")
    void kafkaProducerPartitionsByUserId() {
        KafkaTemplate<String, Object> kafkaTemplate = mock(KafkaTemplate.class);

        new KafkaOrderPlacedProducer(kafkaTemplate).publish(EVENT);

        verify(kafkaTemplate).send(
                eq(KafkaOrderPlacedProducer.KAFKA_TOPIC_ORDER_PLACED), eq("7"), eq(EVENT));
    }

    /** core 기본값은 발행을 생략한다 — Kafka 없이 기동해도 체결이 되는 이유다(헌법 추가 제약). */
    @Test
    void noOpProducerDoesNothing() {
        assertThatCode(() -> new NoOpOrderPlacedProducer().publish(EVENT)).doesNotThrowAnyException();
    }
}
