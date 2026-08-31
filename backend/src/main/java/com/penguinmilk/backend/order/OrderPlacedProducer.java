package com.penguinmilk.backend.order;

/**
 * {@code order.placed} 발행 포트(FR-009, research.md R-10). 체결 트랜잭션 <b>커밋 후</b> 호출한다 —
 * Kafka 장애가 체결을 롤백시키지 않는다.
 *
 * <p>게이트는 {@code penguin.events.enabled} 프로퍼티 단일({@code @Profile} 아님):
 * <ul>
 *   <li>미설정/false → {@link NoOpOrderPlacedProducer} (core 프로파일 기본, Kafka 없이 기동)</li>
 *   <li>true → {@link KafkaOrderPlacedProducer} (docker-compose {@code data} 프로파일이 env를 켬)</li>
 * </ul>
 * 소비자(통계 집계·DB 동기화·랭킹 재계산 트리거)는 004.
 */
public interface OrderPlacedProducer {

    void publish(OrderPlacedEvent event);
}
