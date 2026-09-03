package com.penguinmilk.backend.order;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.stereotype.Component;

/**
 * {@code order.placed} 실제 프로듀서 — {@code penguin.events.enabled=true}일 때만
 * (docker-compose {@code data} 프로파일이 env를 켠다). {@code @Profile}은 쓰지 않는다(게이트 단일화).
 *
 * <p>파티션 키 {@code userId}(유저별 순서 보장). 토픽 {@code order.placed}
 * (파티션 3·보존 30d — 토픽 생성은 인프라, 수동 오프셋 커밋은 004 컨슈머 쪽, {@code arch/infra.md §3}).
 * 발행 실패가 체결을 롤백하지 않는다 — 예외를 삼키고 로깅만 한다(경량, research.md R-10).
 *
 * <p><b>미검증</b>: Kafka 배선(직렬화·acks·재시도)은 이 세션에서 빌드·통합 테스트를 돌리지 못했다.
 * 004가 컨슈머와 함께 serde·오프셋 정책을 확정한다.
 */
@Component
@ConditionalOnProperty(name = "penguin.events.enabled", havingValue = "true", matchIfMissing = false)
public class KafkaOrderPlacedProducer implements OrderPlacedProducer {

    /** 도메인 `토픽`과 구분해 항상 풀어쓴다(헌법 VIII). */
    public static final String KAFKA_TOPIC_ORDER_PLACED = "order.placed";

    private static final Logger log = LoggerFactory.getLogger(KafkaOrderPlacedProducer.class);

    private final KafkaTemplate<String, Object> kafkaTemplate;

    public KafkaOrderPlacedProducer(KafkaTemplate<String, Object> kafkaTemplate) {
        this.kafkaTemplate = kafkaTemplate;
    }

    @Override
    public void publish(OrderPlacedEvent event) {
        try {
            kafkaTemplate.send(KAFKA_TOPIC_ORDER_PLACED, String.valueOf(event.userId()), event);
        } catch (RuntimeException e) {
            log.error("order.placed 발행 실패 — 체결은 유지: orderId={}", event.orderId(), e);
        }
    }
}
