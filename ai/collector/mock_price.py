"""목 시세 주입 (T037 목 모드 — D0 결정 8, KIS 앱키 발급 전 quickstart US2용).

사용: python -m collector.mock_price --code NVDA --price 130.00 [--prev-close 128.00]
       [--market us|kr] [--as-of <epoch>]

메시지 형식은 price_kis와 동일 — 하류(jobs/stream_realtime.py)는 목·실물을 구분하지 않는다.
"""

import argparse
import json
import time

from common import kafka


def build_message(
    code: str, price: str, prev_close: str | None, market: str | None, as_of: int | None
) -> tuple[str, dict]:
    """(채널, 페이로드). market 미지정 시 숫자 코드 = KR(국내 6자리), 그 외 US."""
    if market is None:
        market = "KR" if code.isdigit() else "US"
    market = market.upper()
    channel = kafka.INGEST_PRICE_KR if market == "KR" else kafka.INGEST_PRICE_US
    return channel, {
        "market": market,
        "code": code,
        "price": price,
        "prevClose": prev_close if prev_close is not None else price,
        "asOf": as_of if as_of is not None else int(time.time()),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="목 시세 → ingest.price.{us,kr}")
    parser.add_argument("--code", required=True)
    parser.add_argument("--price", required=True, help='예: "130.00" (문자열 그대로 전달)')
    parser.add_argument("--prev-close", default=None)
    parser.add_argument("--market", choices=["us", "kr"], default=None)
    parser.add_argument("--as-of", type=int, default=None, help="기준 시각 epoch초 (기본 지금)")
    args = parser.parse_args()

    channel, message = build_message(
        args.code, args.price, args.prev_close, args.market, args.as_of
    )
    producer = kafka.make_producer()
    kafka.produce_json(producer, channel, [json.dumps(message).encode()], key=args.code)
    print(f"sent {channel} <- {message}")


if __name__ == "__main__":
    main()
