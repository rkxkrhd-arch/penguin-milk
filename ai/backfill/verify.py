"""과거 데이터가 실제로 조회되는지 확인한다 — 009 US1 Independent Test (tasks T016).

<p><b>체크리스트가 아니라 실행하는 검증이다.</b> tasks.md의 표 열 줄 중 DB로 판정할 수 있는
것을 전부 질의로 옮겼다. 화면·API가 있어야 하는 7·8·9번은 여기서 하지 않는다 — 대신 그
화면이 읽을 **데이터 쪽 조건**(1Y 구간의 거래일 수, 창 안 날짜의 토픽 유무)을 본다.

<pre>
  docker exec s15p21e103-ai-batch-1 python -m backfill.verify
  docker exec s15p21e103-ai-batch-1 python -m backfill.verify --json /tmp/t016.json
</pre>

<p><b>표본은 시드를 고정해 뽑는다.</b> 확정 창 셋에서 서른 개다. 시드가 같으면 몇 번을
돌려도 같은 날짜가 나오므로, 오늘 실패한 날짜를 내일 그대로 다시 볼 수 있다. 뽑은 목록은
결과에 그대로 남는다(tasks T016 "표본 목록을 기록에 남긴다").

<p><b>다시 물어도 같은 값인가를 함께 본다.</b> 같은 질의를 두 번 돌려 지문을 비교한다.
읽기만 하는 검증이므로 두 번 도는 것이 안전하고, as-of 조회가 호출마다 흔들리는 종류의
결함은 한 번만 보면 잡히지 않는다.

<p><b>아무것도 쓰지 않는다.</b> 이 모듈의 SQL은 전부 `SELECT`다.
"""

import argparse
import json
import random
import sys
from dataclasses import dataclass, field
from datetime import date, timedelta

from backfill import windows as W
from common import config, pg

# 표본 크기. 스펙 US1 Independent Test가 정한 값이다.
SAMPLE_SIZE = 30
# 같은 날짜를 다시 보기 위한 고정 시드. 바꾸면 표본이 통째로 달라진다.
SAMPLE_SEED = 20260916

# 창 **밖** 대조군. 시세 넷은 나오고 토픽만 0건이어야 한다 — 결손이 아니라 설계다.
OUTSIDE_SAMPLE_SIZE = 5

# 1Y 탭이 6M과 다른 차트를 그리려면 거래일이 이만큼보다 많아야 한다(002가 기록한 결함).
ONE_YEAR_MIN_TRADING_DAYS = 90

COUNTRIES = ("kr", "us", "cn", "jp", "de")


@dataclass
class Check:
    number: int
    name: str
    ok: bool
    detail: str
    data: dict = field(default_factory=dict)

    def line(self) -> str:
        return f"{'OK  ' if self.ok else 'FAIL'} {self.number:>2}. {self.name} — {self.detail}"


def sample_dates(reference: date, size: int = SAMPLE_SIZE, seed: int = SAMPLE_SEED) -> list[date]:
    """확정 창 셋에서 고르게 뽑는다. 시드가 같으면 결과가 같다."""
    rng = random.Random(seed)
    picked: list[date] = []
    wins = W.windows(reference)
    per = size // len(wins)
    for index, window in enumerate(wins):
        take = per + (size - per * len(wins) if index == len(wins) - 1 else 0)
        picked += rng.sample(window.dates(), take)
    return sorted(picked)


def outside_dates(reference: date, size: int = OUTSIDE_SAMPLE_SIZE) -> list[date]:
    """확정 창 **사이**의 날짜. 시장 데이터는 있고 뉴스는 없어야 하는 구간이다."""
    rng = random.Random(SAMPLE_SEED + 1)
    gap_start, gap_end = W.W1.end, W.W2.start
    span = (gap_end - gap_start).days
    offsets = rng.sample(range(1, span), size)
    return sorted(gap_start + timedelta(days=o) for o in offsets)


# ── 질의 ────────────────────────────────────────────────────────────────────────

Q_CALENDAR = """
SELECT market, cal_date, is_trading_day
  FROM market_calendar WHERE cal_date = ANY(%(days)s) ORDER BY cal_date, market
"""

Q_PRICE_COVERAGE = """
SELECT d.trade_date, count(*) AS rows, count(DISTINCT d.company_id) AS companies
  FROM daily_price d WHERE d.trade_date = ANY(%(days)s) GROUP BY 1 ORDER BY 1
"""

# 종목마다 **언제부터 값이 있을 수 있는지**를 함께 가져온다. 상장이 늦은 종목은 그 전
# 날짜에 행이 없는 것이 정상이다 — RIVN은 2021-11 상장이라 W1(2020)에 행이 있으면 오히려
# 틀린 것이다. 이것을 안 보면 2020년 표본이 전부 "종목이 모자란 날"로 찍힌다.
Q_COMPANY_FIRST_DAY = """
SELECT co.market, co.id, min(d.trade_date)
  FROM company co LEFT JOIN daily_price d ON d.company_id = co.id
 GROUP BY 1, 2
"""

# as-of 환율 — 그날 고시가 없으면 **직전 고시**다. 보간하지 않는다(FR-039).
Q_FX_ASOF = """
SELECT (%(day)s)::date AS asked,
       (SELECT as_of FROM fx_rate
         WHERE as_of < ((%(day)s)::date + 1) AT TIME ZONE 'Asia/Seoul'
         ORDER BY as_of DESC LIMIT 1) AS used_at,
       (SELECT rate FROM fx_rate
         WHERE as_of < ((%(day)s)::date + 1) AT TIME ZONE 'Asia/Seoul'
         ORDER BY as_of DESC LIMIT 1) AS rate
"""

Q_SPX = """
SELECT obs_date, value FROM macro_daily
 WHERE variable = 'spx' AND obs_date = ANY(%(days)s) ORDER BY obs_date
"""

Q_SPX_GAPS = """
SELECT c.cal_date FROM market_calendar c
  LEFT JOIN macro_daily m ON m.variable = 'spx' AND m.obs_date = c.cal_date
 WHERE c.market = 'US' AND c.is_trading_day
   AND c.cal_date = ANY(%(days)s) AND m.obs_date IS NULL
 ORDER BY c.cal_date
"""

Q_DAY_STATUS = """
SELECT occurred_on, country_code, topic_count, source
  FROM news_day_status WHERE occurred_on = ANY(%(days)s) ORDER BY occurred_on, country_code
"""

Q_TOPICS = """
SELECT occurred_on, count(*) FILTER (WHERE industry IS NOT NULL) AS labeled,
       count(*) FILTER (WHERE industry IS NOT NULL AND title IS NULL) AS untitled
  FROM topic WHERE occurred_on = ANY(%(days)s) GROUP BY 1 ORDER BY 1
"""

Q_ONE_YEAR = """
SELECT company_id, count(*) FROM daily_price
 WHERE trade_date BETWEEN (%(end)s::date - 365) AND %(end)s GROUP BY 1 ORDER BY 2 LIMIT 5
"""

Q_INTEGRITY = """
SELECT 'daily_price 음수·0 종가' AS what, count(*) FROM daily_price WHERE close_local <= 0
UNION ALL SELECT 'fx_rate 같은 KST 날짜 2행',
       (SELECT count(*) FROM (SELECT (as_of AT TIME ZONE 'Asia/Seoul')::date d
          FROM fx_rate GROUP BY 1 HAVING count(*) > 1) x)
UNION ALL SELECT 'macro_daily spx 음수·0', count(*)
  FROM macro_daily WHERE variable = 'spx' AND value <= 0
UNION ALL SELECT '휴장일인데 거래 행이 있는 날',
       (SELECT count(*) FROM (
          SELECT DISTINCT d.trade_date FROM daily_price d
            JOIN company co ON co.id = d.company_id
            JOIN market_calendar c ON c.market = co.market AND c.cal_date = d.trade_date
           WHERE NOT c.is_trading_day) y)
UNION ALL SELECT 'news_day_status 음수 토픽 수', count(*)
  FROM news_day_status WHERE topic_count < 0
"""


def _rows(cur, sql, params=None) -> list[tuple]:
    cur.execute(sql, params or {})
    return cur.fetchall()


def run_checks(cur, reference: date) -> list[Check]:
    days = sample_dates(reference)
    outside = outside_dates(reference)
    checks: list[Check] = []

    # 1 — 표본 서른 날의 거래일 여부
    cal = _rows(cur, Q_CALENDAR, {"days": days})
    covered = {row[1] for row in cal}
    trading = {(row[0], row[1]) for row in cal if row[2]}
    missing = [d for d in days if d not in covered]
    checks.append(Check(1, "표본 30일의 달력 행", not missing,
                        f"행 있는 날 {len(covered)}/{len(days)} · 없는 날 {missing}",
                        {"missing": [str(d) for d in missing]}))

    # 2 — 종가. 거래일 표본에 **그때 상장돼 있던** 종목이 다 있는가, 휴장일 표본에 행이 없는가
    listed = _rows(cur, Q_COMPANY_FIRST_DAY)
    price = {row[0]: (row[1], row[2]) for row in _rows(cur, Q_PRICE_COVERAGE, {"days": days})}
    thin, ghost = [], []
    for day in days:
        open_markets = {m for m in ("KR", "US") if (m, day) in trading}
        # 그날 이전에 첫 거래가 있는 종목만 센다. 상장 전 날짜에 행이 없는 것은 정상이다.
        expected = sum(
            1 for market, _company, first in listed
            if market in open_markets and first is not None and first <= day
        )
        rows, companies = price.get(day, (0, 0))
        if expected and companies < expected:
            thin.append((str(day), companies, expected))
        if not open_markets and rows:
            ghost.append((str(day), rows))
    checks.append(Check(2, "표본 30일의 종가", not thin and not ghost,
                        f"모자란 날 {len(thin)} · 휴장인데 행이 있는 날 {len(ghost)}",
                        {"thin": thin, "ghost": ghost}))

    # 3 — 환율 as-of. 그날 고시가 없으면 직전 고시가 나와야 하고, 없는 채로 나오면 안 된다
    fx_missing, fx_used = [], {}
    for day in days:
        asked, used_at, rate = _rows(cur, Q_FX_ASOF, {"day": day})[0]
        if rate is None:
            fx_missing.append(str(day))
        else:
            fx_used[str(day)] = [str(used_at), float(rate)]
    checks.append(Check(3, "표본 30일의 환율 as-of", not fx_missing,
                        f"값이 나온 날 {len(fx_used)}/{len(days)} · 못 찾은 날 {fx_missing}",
                        {"missing": fx_missing}))

    # 4 — S&P500. US 거래일 표본에 값이 있어야 한다
    spx = {row[0]: float(row[1]) for row in _rows(cur, Q_SPX, {"days": days})}
    spx_gaps = [str(row[0]) for row in _rows(cur, Q_SPX_GAPS, {"days": days})]
    checks.append(Check(4, "표본 30일의 S&P500 종가", not spx_gaps,
                        f"값 있는 날 {len(spx)} · US 거래일인데 없는 날 {len(spx_gaps)}",
                        {"gaps": spx_gaps}))

    # 5 — 재질의 동일성
    again = {
        "calendar": _rows(cur, Q_CALENDAR, {"days": days}),
        "price": _rows(cur, Q_PRICE_COVERAGE, {"days": days}),
        "spx": _rows(cur, Q_SPX, {"days": days}),
    }
    same = (again["calendar"] == cal
            and {r[0]: (r[1], r[2]) for r in again["price"]} == price
            and {r[0]: float(r[1]) for r in again["spx"]} == spx)
    checks.append(Check(5, "재질의 동일성", same,
                        "같은 질의를 두 번 돌려 달력·종가·지수를 대조했다"))

    # 6 — 열람 가능 구간. 표본은 확정 창 안이므로 완료 기록이 있어야 한다
    status = _rows(cur, Q_DAY_STATUS, {"days": days})
    recorded = {row[0] for row in status}
    unrecorded = [str(d) for d in days if d not in recorded]
    checks.append(Check(6, "표본 30일의 완료 기록", not unrecorded,
                        f"기록 있는 날 {len(recorded)}/{len(days)} · 없는 날 {len(unrecorded)}",
                        {"unrecorded": unrecorded}))

    # 7 — 1Y 구간의 거래일 수. 002가 기록한 결함(1Y와 6M이 같은 차트)의 데이터 쪽 조건이다
    one_year = _rows(cur, Q_ONE_YEAR, {"end": reference})
    worst = min((row[1] for row in one_year), default=0)
    checks.append(Check(7, "1Y 구간의 거래일 수", worst > ONE_YEAR_MIN_TRADING_DAYS,
                        f"가장 적은 종목이 {worst}일 (기준 {ONE_YEAR_MIN_TRADING_DAYS} 초과)",
                        {"least": worst}))

    # 8 — 창 안 날짜에 업종 라벨이 있는 토픽이 있는가 (002 뉴스 마커·006 검색의 원천)
    topics = {row[0]: (row[1], row[2]) for row in _rows(cur, Q_TOPICS, {"days": days})}
    with_topics = [d for d in days if topics.get(d, (0, 0))[0] > 0]
    untitled = {str(d): t[1] for d, t in topics.items() if t[1] > 0}
    checks.append(Check(8, "창 안 날짜의 토픽", len(with_topics) == len(days),
                        f"라벨 토픽이 있는 날 {len(with_topics)}/{len(days)} · "
                        f"제목이 안 붙은 날 {len(untitled)}",
                        {"without_topics": [str(d) for d in days if d not in with_topics],
                         "untitled": untitled}))

    # 9 — 창 **밖** 날짜. 시세는 나오고 뉴스만 없어야 한다. 결손이 아니라 설계다
    out_cal = {row[1] for row in _rows(cur, Q_CALENDAR, {"days": outside})}
    out_status = {row[0] for row in _rows(cur, Q_DAY_STATUS, {"days": outside})}
    checks.append(Check(9, "창 밖 날짜의 구분", len(out_cal) == len(outside) and not out_status,
                        f"달력 행 {len(out_cal)}/{len(outside)} · "
                        f"완료 기록 {len(out_status)}(0이어야 한다)",
                        {"dates": [str(d) for d in outside]}))

    # 10 — 무결성. 중복·잘못된 값
    integrity = _rows(cur, Q_INTEGRITY)
    bad = [(what, n) for what, n in integrity if n]
    checks.append(Check(10, "중복·잘못된 값", not bad,
                        "모두 0" if not bad else f"{bad}", {"counts": dict(integrity)}))

    return checks


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="009 US1 Independent Test — 읽기 전용")
    ap.add_argument("--reference", default=None, help="W3의 기준일 (기본 오늘)")
    ap.add_argument("--json", dest="json_path", default=None, help="결과를 JSON으로 저장할 경로")
    args = ap.parse_args(argv)
    reference = date.fromisoformat(args.reference) if args.reference else date.today()

    if not config.PG_DSN:
        print("PG_DSN 없음", file=sys.stderr)
        return 2

    with pg.connect(config.PG_DSN) as conn, conn.cursor() as cur:
        checks = run_checks(cur, reference)

    days = sample_dates(reference)
    print(f"009 T016 — 기준일 {reference}")
    for window in W.windows(reference):
        print(f"  {window}")
    print(f"  표본 {len(days)}일 (시드 {SAMPLE_SEED}): {', '.join(str(d) for d in days)}")
    print()
    for check in checks:
        print(check.line())
    failed = [c for c in checks if not c.ok]
    print(f"\n통과 {len(checks) - len(failed)}/{len(checks)}")

    if args.json_path:
        payload = {
            "reference": str(reference),
            "seed": SAMPLE_SEED,
            "sample": [str(d) for d in days],
            "windows": [str(w) for w in W.windows(reference)],
            "checks": [{"number": c.number, "name": c.name, "ok": c.ok,
                        "detail": c.detail, "data": c.data} for c in checks],
        }
        with open(args.json_path, "w", encoding="utf-8") as f:
            json.dump(payload, f, ensure_ascii=False, indent=1)
        print(f"JSON: {args.json_path}")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
