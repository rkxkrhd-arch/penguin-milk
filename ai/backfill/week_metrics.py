"""프리셋의 주차별 재무 스냅샷을 미리 계산해 `replay_week_metric`에 넣는다 — 009 FR-038 · S4 · S52.

<p><b>왜 여기서 하는가.</b> 기준 시점(as-of) 인자를 받는 재무 팩트 선택기는 **파이프라인에만**
있다(`collector.financial.compute_snapshot`). 백엔드에는 재무 팩트를 읽는 코드가 아예 없고,
산식을 Java에 다시 쓰면 두 산식이 어긋나도 아무도 모른다(FR-038 "산식을 Java에 다시 쓰지
않는다"). 그래서 Python이 주차마다 `compute_snapshot(..., as_of=주차_종료일)`을 **그대로 불러**
결과만 표에 넣고, Java는 그 표를 (프리셋, 주차)로 읽는다. 이 모듈도 산식을 새로 쓰지 않는다 —
팩트를 고르는 것도, 7종을 계산하는 것도 전부 `collector.financial`의 함수다.

<p><b>키는 세션이 아니라 프리셋이다.</b> 같은 문제를 여러 사람이 여러 회차 풀어도 주차별 재무는
같다. 세션을 키로 두면 회차마다 복제된다. 프리셋 셋 × 최대 12주 × 48종목이면 최대 1,728행이고
확정 뒤에는 바뀌지 않는다.

<p><b>언제 돌리는가.</b> 프리셋을 `reviewed`로 확정할 때 **한 번**이다. 재실행은 같은 키를
덮어쓰므로(upsert) 팩트가 더 들어온 뒤 다시 돌려도 행은 늘지 않는다.

<p><b>주차 경계 규칙 — 백엔드와 같아야 한다.</b> k번째 주차(1부터)는 달력일
`[start_on + 7·(k-1), start_on + 7·k - 1]`이고, 마지막 주차의 끝은 `end_on`에서 잘린다.
`as_of_on = week_end_on(k) = min(start_on + 7·k - 1, end_on)`. 주차 수는 `scenario_preset.weeks`에
저장된 값을 쓰고 날짜에서 유도하지 않는다.

<p><b>as-of는 공시일이다(SC-013).</b> 회계기간이 3월 이전이라도 5월에 공시된 팩트는 3월 주차에
보이면 안 된다. 이 필터는 `compute_snapshot`이 `disclosed_on <= as_of`로 걸고, 여기서는 팩트를
프리셋 종료일까지만 한 번 읽어 모든 주차에 같은 목록을 넘긴다.

<p><b>결손은 None이다.</b> 팩트가 하나도 없는 종목도 7종이 전부 NULL인 행을 남긴다 — 화면이
"계산했는데 자료가 없다"와 "아직 계산하지 않았다"를 구별해야 하고, Java가 (프리셋, 주차)로 읽기
때문이다. 어떤 경로로도 0을 채우지 않는다(헌법 II · 007 FR-021).

<pre>
  # 무엇을 적을지만 보여 준다 (아무것도 쓰지 않는다)
  python -m backfill.week_metrics --preset-id 3

  # 실제로 적는다
  python -m backfill.week_metrics --preset-id 3 --apply
</pre>

<p><b>선행.</b> 007 T081(재무 수집을 새벽 체인에 넣는 일)이 닫혀야 채울 팩트가 있다. 그 전에는
이 표가 비고 주차 화면의 재무 칸이 비어 보인다 — 예행 출력의 "전부 NULL" 수가 그 신호다.
"""

import argparse
import sys
from datetime import date, timedelta
from pathlib import Path

from collector.financial import (
    SNAPSHOT_COLUMNS,
    compute_snapshot,
    load_financial_tags,
    load_stock_splits,
    resolve_facts,
)
from common import config, pg

# company.market → financial_tags.csv의 source. 태그 사전이 이 두 이름으로 갈려 있다.
SOURCE_BY_MARKET = {"KR": "dart", "US": "edgar"}

# 첫 주차의 종가를 찾으려면 시작일 앞의 거래일이 필요하다. 2주면 연휴가 겹쳐도 넉넉하다.
PRICE_LOOKBACK_DAYS = 14

SELECT_PRESET = """
SELECT id, title, start_on, end_on, weeks, reviewed
  FROM scenario_preset
 WHERE id = %(preset_id)s
"""

SELECT_COMPANIES = "SELECT id, market, code FROM company ORDER BY market, code"

# 프리셋 종료일까지의 팩트 전부. 주차별 상한은 compute_snapshot의 as_of가 건다(SC-013).
SELECT_FACTS = """
SELECT company_id, metric, fiscal_period, value, disclosed_on
  FROM financial_fact
 WHERE disclosed_on <= %(end_on)s
"""

SELECT_CLOSES = """
SELECT company_id, trade_date, close_local
  FROM daily_price
 WHERE trade_date BETWEEN %(start)s AND %(end)s
 ORDER BY trade_date
"""

UPSERT_WEEK_METRIC = """
INSERT INTO replay_week_metric
    (preset_id, week_no, company_id, as_of_on,
     per, pbr, revenue_yoy, op_yoy, op_margin, debt_ratio, ocf_sign)
VALUES (%(preset_id)s, %(week_no)s, %(company_id)s, %(as_of_on)s,
        %(per)s, %(pbr)s, %(revenue_yoy)s, %(op_yoy)s, %(op_margin)s, %(debt_ratio)s, %(ocf_sign)s)
ON CONFLICT (preset_id, week_no, company_id) DO UPDATE SET
    as_of_on    = EXCLUDED.as_of_on,
    per         = EXCLUDED.per,
    pbr         = EXCLUDED.pbr,
    revenue_yoy = EXCLUDED.revenue_yoy,
    op_yoy      = EXCLUDED.op_yoy,
    op_margin   = EXCLUDED.op_margin,
    debt_ratio  = EXCLUDED.debt_ratio,
    ocf_sign    = EXCLUDED.ocf_sign
"""


def week_end_on(start_on: date, end_on: date, week_no: int) -> date:
    """k번째 주차(1부터)의 종료일 — `min(start_on + 7k - 1, end_on)`.

    백엔드의 주차 전진과 같은 규칙이어야 한다. 이 값이 그 주차의 as-of 상한이다.
    """
    if week_no < 1:
        raise ValueError(f"week_no는 1 이상이다 — {week_no}")
    return min(start_on + timedelta(days=7 * week_no - 1), end_on)


def last_close_on_or_before(closes: list[tuple[date, float]], as_of: date) -> float | None:
    """`trade_date <= as_of`인 마지막 종가. 없으면 None — 그러면 PER·PBR만 None이 된다."""
    cands = [(d, c) for d, c in closes if d <= as_of and c is not None]
    if not cands:
        return None
    return float(max(cands)[1])


def build_week_rows(
    preset: dict,
    companies: list[tuple[int, str, str]],
    facts_by_company: dict[int, list[dict]],
    closes_by_company: dict[int, list[tuple[date, float]]],
    tags: dict[tuple[str, str], list[str]],
    splits: dict[tuple[str, str], list[tuple[date, float]]] | None = None,
) -> list[dict]:
    """프리셋의 (주차 × 종목) 행을 만든다. 순수 함수 — DB를 만지지 않는다.

    preset: {"id", "start_on", "end_on", "weeks"}. companies: [(company_id, market, code)].
    facts_by_company: 종목별 원천 태그 팩트(`financial_fact` 행 그대로).
    closes_by_company: 종목별 [(trade_date, close_local)].

    팩트가 없는 종목도 행을 만든다 — 7종이 전부 None인 행이다. 화면이 "계산했는데 자료가 없다"와
    "아직 계산하지 않았다"를 구별해야 하고, Java가 (프리셋, 주차)로 읽기 때문이다.
    """
    rows: list[dict] = []
    for week_no in range(1, int(preset["weeks"]) + 1):
        as_of = week_end_on(preset["start_on"], preset["end_on"], week_no)
        for company_id, market, code in companies:
            source = SOURCE_BY_MARKET.get(market)
            if source is None:
                raise ValueError(f"company {company_id}: 미지의 market '{market}'")
            resolved = resolve_facts(facts_by_company.get(company_id, []), tags, source)
            price = last_close_on_or_before(closes_by_company.get(company_id, []), as_of)
            snap = compute_snapshot(
                resolved,
                price=price,
                as_of=as_of,
                splits=(splits or {}).get((market, code)),
            )
            rows.append(
                {
                    "preset_id": preset["id"],
                    "week_no": week_no,
                    "company_id": company_id,
                    "as_of_on": as_of,
                    **{col: snap[col] for col in SNAPSHOT_COLUMNS},
                }
            )
    return rows


def summarize(rows: list[dict]) -> list[tuple[int, date, int, int]]:
    """주차별 (week_no, as_of_on, 지표가 하나라도 있는 종목 수, 전부 NULL인 종목 수)."""
    by_week: dict[int, tuple[date, int, int]] = {}
    for row in rows:
        as_of, filled, empty = by_week.get(row["week_no"], (row["as_of_on"], 0, 0))
        if any(row[col] is not None for col in SNAPSHOT_COLUMNS):
            filled += 1
        else:
            empty += 1
        by_week[row["week_no"]] = (as_of, filled, empty)
    return [(w, a, f, e) for w, (a, f, e) in sorted(by_week.items())]


# ─────────────────────────── DB 읽기·쓰기 (main 전용) ───────────────────────────


def load_preset(cur, preset_id: int) -> dict | None:
    cur.execute(SELECT_PRESET, {"preset_id": preset_id})
    row = cur.fetchone()
    if row is None:
        return None
    cols = ("id", "title", "start_on", "end_on", "weeks", "reviewed")
    return dict(zip(cols, row, strict=True))


def load_facts(cur, end_on: date) -> dict[int, list[dict]]:
    cur.execute(SELECT_FACTS, {"end_on": end_on})
    out: dict[int, list[dict]] = {}
    for company_id, metric, fiscal_period, value, disclosed_on in cur.fetchall():
        out.setdefault(company_id, []).append(
            {
                "metric": metric,
                "fiscal_period": fiscal_period,
                "value": value,
                "disclosed_on": disclosed_on,
            }
        )
    return out


def load_closes(cur, start_on: date, end_on: date) -> dict[int, list[tuple[date, float]]]:
    cur.execute(
        SELECT_CLOSES,
        {"start": start_on - timedelta(days=PRICE_LOOKBACK_DAYS), "end": end_on},
    )
    out: dict[int, list[tuple[date, float]]] = {}
    for company_id, trade_date, close_local in cur.fetchall():
        out.setdefault(company_id, []).append((trade_date, close_local))
    return out


def upsert_week_metrics(cur, rows: list[dict]) -> None:
    for row in rows:
        cur.execute(UPSERT_WEEK_METRIC, row)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(
        description="프리셋의 주차별 재무 스냅샷 → replay_week_metric (009 S52)"
    )
    ap.add_argument("--preset-id", type=int, required=True, help="scenario_preset.id")
    ap.add_argument("--dictionaries", default="dictionaries", help="financial_tags.csv가 있는 곳")
    ap.add_argument("--apply", action="store_true", help="실제로 쓴다. 없으면 예행이다")
    args = ap.parse_args(argv)

    if not config.PG_DSN:
        print("PG_DSN 없음", file=sys.stderr)
        return 2
    tags = load_financial_tags(Path(args.dictionaries) / "financial_tags.csv")
    splits = load_stock_splits(Path(args.dictionaries) / "stock_splits.csv")

    with pg.connect(config.PG_DSN) as conn, conn.cursor() as cur:
        preset = load_preset(cur, args.preset_id)
        if preset is None:
            raise SystemExit(f"scenario_preset {args.preset_id} 없음")
        if not preset["reviewed"]:
            # 확정 전 프리셋은 날짜가 바뀔 수 있다 — 적어 두면 옛 주차 경계가 남는다. 예행은 허용.
            print(f"프리셋 {preset['id']}는 아직 reviewed가 아니다 — 확정 뒤에 적는다")
        companies = cur.execute(SELECT_COMPANIES).fetchall()
        facts = load_facts(cur, preset["end_on"])
        closes = load_closes(cur, preset["start_on"], preset["end_on"])
        rows = build_week_rows(preset, companies, facts, closes, tags, splits)

        print(
            f"프리셋 {preset['id']} '{preset['title']}' {preset['start_on']} ~ {preset['end_on']} "
            f"{preset['weeks']}주 × 종목 {len(companies)} — 적을 행 {len(rows)}"
        )
        for week_no, as_of, filled, empty in summarize(rows):
            print(f"  {week_no:2d}주차 as-of {as_of} — 지표 있음 {filled} · 전부 NULL {empty}")
        if rows and all(all(row[col] is None for col in SNAPSHOT_COLUMNS) for row in rows):
            print("  모든 행이 NULL이다 — financial_fact가 비었는지 확인한다(007 T081 선행)")

        if not args.apply:
            print("예행이다. 실제로 쓰려면 --apply를 준다")
            return 0
        if not preset["reviewed"]:
            raise SystemExit("reviewed가 아닌 프리셋에는 적지 않는다")
        upsert_week_metrics(cur, rows)
        conn.commit()
        print(f"replay_week_metric {len(rows)}행을 넣었다")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
