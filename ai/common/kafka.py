"""Kafka 유틸 (T017, FR-027 · 008 FR-006).

채널 이름은 여기 상수만 쓴다 — 도메인 `토픽`과 구분해 항상 풀어쓴다(헌법 VIII).
여기는 프로듀서 유틸만 있다. 소비는 Spark가 한다 — 배치 ETL은 보존 기간(7일) 안 전량을
읽고 날짜 파티션 덮어쓰기로 멱등, 상시 스트림은 HDFS 체크포인트로 위치를 기록한다(FR-027, T073).
confluent_kafka는 지연 임포트 — 브로커 없는 단위 테스트 환경에서 이 모듈을
임포트해도 터지지 않는다.
"""

from collections.abc import Iterable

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

