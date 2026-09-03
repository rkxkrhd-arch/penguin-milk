"""Kafka 유틸 (T017, FR-027 · 008 FR-006).

채널 이름은 여기 상수만 쓴다 — 도메인 `토픽`과 구분해 항상 풀어쓴다(헌법 VIII).
컨슈머는 처리 완료 후 수동 커밋 — 재시작 시 유실 없음, 중복은 하류 멱등이 흡수.
confluent_kafka는 지연 임포트 — 브로커 없는 단위 테스트 환경에서 이 모듈을
임포트해도 터지지 않는다.
"""

from collections.abc import Callable, Iterable

from common import config

# Kafka 채널 (008 data-model §2). order.placed는 Backend 소유 — 여기 없음.
INGEST_NEWS = "ingest.news"
INGEST_PRICE_US = "ingest.price.us"
INGEST_PRICE_KR = "ingest.price.kr"
INGEST_FX = "ingest.fx"


def make_producer():
    from confluent_kafka import Producer

    return Producer({"bootstrap.servers": config.KAFKA_BOOTSTRAP})


def produce_json(producer, channel: str, payloads: Iterable[bytes], key: str | None = None):
    """직렬화는 호출자 몫(bytes). flush까지 해야 전송 보장."""
    for payload in payloads:
        producer.produce(channel, value=payload, key=key)
    producer.flush()


def consume_forever(channel: str, group_id: str, handle: Callable[[bytes], None]) -> None:
    """메시지 하나 처리 성공 → 커밋. handle이 예외를 내면 커밋하지 않는다(재전달)."""
    from confluent_kafka import Consumer

    consumer = Consumer(
        {
            "bootstrap.servers": config.KAFKA_BOOTSTRAP,
            "group.id": group_id,
            "enable.auto.commit": False,  # 수동 커밋 (FR-027)
            "auto.offset.reset": "earliest",
        }
    )
    consumer.subscribe([channel])
    try:
        while True:
            msg = consumer.poll(1.0)
            if msg is None:
                continue
            if msg.error():
                raise RuntimeError(f"kafka 채널 {channel}: {msg.error()}")
            handle(msg.value())
            consumer.commit(msg)  # 처리 완료 후에만
    finally:
        consumer.close()
