package com.penguinmilk.backend.order;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

/**
 * core 프로파일 기본 — Kafka 없이 기동한다(헌법 추가 제약, research.md R-10).
 * {@code penguin.events.enabled}가 없거나 {@code false}면 이 빈이 활성.
 * 체결·조회는 정상 동작하고 이벤트만 생략된다.
 */
@Component
@ConditionalOnProperty(name = "penguin.events.enabled", havingValue = "false", matchIfMissing = true)
public class NoOpOrderPlacedProducer implements OrderPlacedProducer {

    private static final Logger log = LoggerFactory.getLogger(NoOpOrderPlacedProducer.class);

    @Override
    public void publish(OrderPlacedEvent event) {
        log.debug("order.placed 발행 생략(events disabled): orderId={}", event.orderId());
    }
}
