"""그 날짜에 어느 시장이 열렸는지 한 줄 JSON으로 답한다 (009 T015 보조).

<p><b>왜 별도 모듈인가.</b> `backfill.chain`은 pm 호스트에서 돌고 호스트에는 psycopg가
없다(표준 라이브러리만 쓴다). `market_calendar`를 읽을 수 있는 것은 PG 접속 정보를 가진
컨테이너뿐이라, 체인이 `docker exec ai-batch python -m backfill.trading_day --date D`로
묻고 마지막 줄의 JSON을 읽는다.

<p><b>무엇에 쓰는가.</b> 어느 시장도 열지 않은 날(주말·양국 동시 휴장)에는
`jobs/etl_news.py`가 파티션을 하나도 만들지 않는다 — 기사를 **다음 거래일**에 귀속하기
때문이다. 그런 날에 ETL을 제출하면 Kafka 전체를 다시 읽는 5분을 쓰고도 `_SUCCESS`가
남지 않아 다음 실행이 또 돌린다. 12주 창에 그런 날이 스물네 개다.

<pre>
  $ python -m backfill.trading_day --date 2026-06-27
  {"KR": false, "US": false}
</pre>

<p><b>모르면 답하지 않는다.</b> 달력에 그 날짜 행이 아예 없으면 그 시장을 결과에서
빼고, 접속이 안 되면 종료코드 1로 끝낸다. 호출부는 둘 다 "확인 못 함"으로 보고 그날을
평소처럼 처리한다 — 모르는데 건너뛰면 데이터가 빠진다.
"""

import argparse
import json
import sys
from datetime import date

from common import config, pg

SELECT_MARKETS = """
SELECT market, is_trading_day
  FROM market_calendar
 WHERE cal_date = %(cal_date)s
"""


def markets_open(cur, day: date) -> dict[str, bool]:
    """`{"KR": True, "US": False}`. 행이 없는 시장은 열쇠 자체가 없다."""
    cur.execute(SELECT_MARKETS, {"cal_date": day})
    return {str(market): bool(is_open) for market, is_open in cur.fetchall()}


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="그 날짜에 열린 시장 — 한 줄 JSON")
    ap.add_argument("--date", required=True, help="YYYY-MM-DD")
    args = ap.parse_args(argv)

    if not config.PG_DSN:
        print("PG_DSN 없음 — market_calendar를 읽을 수 없다", file=sys.stderr)
        return 1
    with pg.connect(config.PG_DSN) as conn, conn.cursor() as cur:
        result = markets_open(cur, date.fromisoformat(args.date))
    print(json.dumps(result, ensure_ascii=False, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
