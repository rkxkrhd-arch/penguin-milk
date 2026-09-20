"""목 시세 주입 (T037 목 모드 — D0 결정 8, KIS 앱키 발급 전 quickstart US2용).

단발:  python -m collector.mock_price --code NVDA --price 130.00 [--prev-close 128.00]
                                      [--market us|kr] [--as-of <epoch>]
연속:  python -m collector.mock_price --code 005930 --price 71500 --rate 5
       python -m collector.mock_price --all --rate 200 [--seconds 60]

메시지 형식은 price_kis와 동일 — 하류(jobs/stream_realtime.py, 백엔드 전파 계층)는 목·실물을
구분하지 않는다.

**연속 모드가 있는 이유는 둘이다**(011 T002).

첫째, **앱키 하나가 웹소켓 세션 하나만 연다.** pm의 수집기가 실시간 연결을 쥐고 있으면 로컬에서
같은 앱키로 붙을 수 없다(`OPSP8996 / ALREADY IN USE appkey`, 2026-09-15 실측). 그 동안 전파
계층과 전송 계층을 개발하려면 값을 만들어 줄 것이 있어야 한다.

둘째, **장 시간 밖에는 실원천에서 틱이 아예 오지 않는다.** 국내는 09:00~15:30, 미국은 22:30~05:00
(KST)이라 개발 시간대가 비는 날이 많고, 부하 측정은 초당 건수를 마음대로 정해야 해서 실원천으로는
못 한다.
"""

import argparse
import json
import random
import time

from common import config, kafka, pg

#: 목 가격이 한 걸음에 움직이는 폭. 화면에서 숫자가 바뀌는 것이 보일 만큼이면 충분하다.
WALK_RATIO = 0.002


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


def next_price(current: float, ratio: float = WALK_RATIO) -> float:
    """다음 한 걸음. 위아래로 같은 확률이라 값이 한쪽으로 흐르지 않는다.

    **0 이하로 내려가지 않는다.** 오래 돌리면 확률적으로 닿을 수 있고, 음수 가격은 하류의 등락률
    계산을 이상한 값으로 만든다.
    """
    step = current * ratio * random.uniform(-1, 1)
    return max(current + step, 0.01)


def load_companies() -> list[tuple[str, str]]:
    """`--all`이 쓸 종목 목록. `PG_DSN`이 필요하다."""
    if not config.PG_DSN:
        raise SystemExit("--all 은 PG_DSN 이 필요하다 (또는 --code 로 한 종목만 지정한다)")
    with pg.connect(config.PG_DSN) as conn, conn.cursor() as cur:
        cur.execute("SELECT market, code FROM company ORDER BY market, code")
        return cur.fetchall()


def _format(value: float, market: str) -> str:
    """국내는 원 단위 정수, 해외는 소수 둘째 자리 — 원천의 표기와 같게 맞춘다."""
    return str(int(round(value))) if market == "KR" else f"{value:.2f}"


def run_stream(
    targets: list[tuple[str, str]],
    base_prices: dict[str, float],
    rate: float,
    seconds: float | None,
) -> None:
    """초당 `rate`건을 종목에 골고루 뿌린다.

    **종목마다 전일 종가를 고정한다.** 걸음마다 같이 움직이면 등락률이 늘 0이라 화면에서
    아무 일도 일어나지 않는 것처럼 보인다.
    """
    producer = kafka.make_producer()
    prev_closes = dict(base_prices)
    current = dict(base_prices)
    interval = 1.0 / rate if rate > 0 else 0.0
    deadline = time.monotonic() + seconds if seconds else None
    index = 0
    sent = 0

    try:
        while deadline is None or time.monotonic() < deadline:
            market, code = targets[index % len(targets)]
            index += 1
            current[code] = next_price(current[code])
            channel, message = build_message(
                code,
                _format(current[code], market),
                _format(prev_closes[code], market),
                market,
                None,
            )
            kafka.produce_json(producer, channel, [json.dumps(message).encode()], key=code)
            sent += 1
            if sent % max(int(rate), 1) == 0:
                print(f"보낸 건수 {sent}", flush=True)
            if interval:
                time.sleep(interval)
    except KeyboardInterrupt:
        pass
    finally:
        print(f"멈춘다. 보낸 건수 {sent}")


def main() -> None:
    parser = argparse.ArgumentParser(description="목 시세 → ingest.price.{us,kr}")
    parser.add_argument("--code", default=None)
    parser.add_argument("--price", default=None, help='예: "130.00" (문자열 그대로 전달)')
    parser.add_argument("--prev-close", default=None)
    parser.add_argument("--market", choices=["us", "kr"], default=None)
    parser.add_argument("--as-of", type=int, default=None, help="기준 시각 epoch초 (기본 지금)")
    parser.add_argument("--all", action="store_true", help="company 테이블의 전 종목에 뿌린다")
    parser.add_argument(
        "--rate", type=float, default=None,
        help="초당 건수. 주면 연속 모드가 된다 (끄려면 Ctrl+C)"
    )
    parser.add_argument(
        "--seconds", type=float, default=None, help="연속 모드를 돌릴 초 (기본 무한)"
    )
    parser.add_argument(
        "--base-price", type=float, default=70000.0,
        help="--all 의 시작 가격. 종목별 실가를 흉내 내지 않는다 — 흐르는지만 보는 값이다"
    )
    args = parser.parse_args()

    if args.rate is None:
        if not args.code or not args.price:
            parser.error("단발 모드는 --code 와 --price 가 필요하다")
        channel, message = build_message(
            args.code, args.price, args.prev_close, args.market, args.as_of
        )
        producer = kafka.make_producer()
        kafka.produce_json(producer, channel, [json.dumps(message).encode()], key=args.code)
        print(f"sent {channel} <- {message}")
        return

    if args.all:
        targets = load_companies()
        base = {code: args.base_price for _, code in targets}
    else:
        if not args.code:
            parser.error("연속 모드는 --all 또는 --code 가 필요하다")
        market = (args.market or ("kr" if args.code.isdigit() else "us")).upper()
        targets = [(market, args.code)]
        base = {args.code: float(args.price) if args.price else args.base_price}

    print(f"연속 모드: 종목 {len(targets)}개, 초당 {args.rate}건", flush=True)
    run_stream(targets, base, args.rate, args.seconds)


if __name__ == "__main__":
    main()
